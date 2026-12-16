import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { type DefaultTreeAdapterMap, parse } from 'parse5'
import postcss, { Rule } from 'postcss'

import { compileSelector, specificityOf } from '@/server/checks/cascade'
import { frameFrom, type FrameSource } from '@/server/checks/frame-source'
import { ASSETS_FOLDER, FRAME_EXTENSION } from '@/shared/board-files'
import { COMPONENTS_FOLDER, isComponentName } from '@/shared/components'

type ParentNode = DefaultTreeAdapterMap['parentNode']
type Element = DefaultTreeAdapterMap['element']

/** A component by its tag, with the markup every copy draws in its shadow root. */
export interface Main {
  name: string
  definition: string
}

export function componentsDir(projectDir: string): string {
  return join(projectDir, ASSETS_FOLDER, COMPONENTS_FOLDER)
}

export function mainPath(projectDir: string, name: string): string {
  return join(componentsDir(projectDir), `${name}${FRAME_EXTENSION}`)
}

/** The tags of a project's mains, sorted, less a file whose name no custom element may take. */
export async function listMains(projectDir: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(componentsDir(projectDir), { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(FRAME_EXTENSION))
    .map((entry) => entry.name.slice(0, -FRAME_EXTENSION.length))
    .filter(isComponentName)
    .sort()
}

/** Every main of a project with its definition, less one gone since the listing. */
export async function readMains(projectDir: string): Promise<Main[]> {
  const mains = await Promise.all(
    (await listMains(projectDir)).map(async (name) => {
      try {
        const html = await readFile(mainPath(projectDir, name), 'utf8')
        return [{ name, definition: mainDefinition(html) }]
      } catch {
        return []
      }
    }),
  )
  return mains.flat()
}

/**
 * A main file's markup as a copy draws it, being each `<style>` and stylesheet `<link>` in its head, then its body's content, as written.
 * A main with no `head` or `body` gets both implied, as a browser builds them.
 */
export function mainDefinition(html: string): string {
  const text = html.replace(/^﻿/, '')
  const document = parse(text, { sourceCodeLocationInfo: true })
  const root = document.childNodes.find(isElement)
  const head = root?.childNodes.find(
    (node): node is Element => isElement(node) && node.tagName === 'head',
  )
  const body = root?.childNodes.find(
    (node): node is Element => isElement(node) && node.tagName === 'body',
  )
  const sheets = (head?.childNodes ?? [])
    .filter(isElement)
    .filter(
      (node) =>
        node.tagName === 'style' ||
        (node.tagName === 'link' &&
          node.attrs.some(
            ({ name, value }) =>
              name === 'rel' && value.toLowerCase().includes('stylesheet'),
          )),
    )
    .map((node) => sliceOf(text, node))
  return [...sheets, body ? contentOf(text, body) : '']
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '')
    .join('\n')
}

/** The bytes from a parent's first child to its last, which an implied tag has no location for. */
function contentOf(text: string, parent: ParentNode): string {
  const first = parent.childNodes.at(0)?.sourceCodeLocation
  const last = parent.childNodes.at(-1)?.sourceCodeLocation
  if (!first || !last) return ''
  return text.slice(first.startOffset, last.endOffset)
}

function sliceOf(text: string, node: Element): string {
  const location = node.sourceCodeLocation
  return location ? text.slice(location.startOffset, location.endOffset) : ''
}

function isElement(node: { nodeName: string }): node is Element {
  return 'tagName' in node
}

/**
 * The mains a frame draws, each once, being every tag in it whose main exists
 * and every tag those mains hold in turn, in the order first reached.
 */
export function usedMains(source: FrameSource): FrameSource[] {
  const reached = new Map<string, FrameSource>()
  const visit = (from: FrameSource): void => {
    for (const name of mainNamesIn(from)) {
      if (reached.has(name)) continue
      const main = mainSource(from, name)
      if (main === null) continue
      reached.set(name, main)
      visit(main)
    }
  }
  visit(source)
  return [...reached.values()]
}

/** A selector naming the host alone, with the one it has to match in brackets. */
const HOST = /^:host(?:\((.+)\))?$/s

/**
 * Whether a main gives this copy's tag a box, as any `:host` display but
 * `contents` does, a variant's rule counting where the copy's attributes
 * match it. A main stating none leaves the tag an inline box.
 */
export function boxesTag(
  main: FrameSource,
  copy: FrameSource['elements'][number],
): boolean {
  let won: { display: string; weight: number[] } | undefined
  for (const { css } of main.sheets) {
    let root
    try {
      root = postcss.parse(css)
    } catch {
      continue
    }
    for (const rule of root.nodes) {
      if (!(rule instanceof Rule)) continue
      for (const selector of rule.selectors) {
        const host = HOST.exec(selector.trim())
        if (!host) continue
        const [, inner] = host
        if (inner !== undefined && !compileSelector(inner)?.(copy)) continue
        const weight = inner === undefined ? [] : (specificityOf(inner) ?? [])
        rule.walkDecls(/^display$/i, ({ value, important }) => {
          const next = {
            display: value.trim().toLowerCase(),
            weight: [important ? 1 : 0, ...weight],
          }
          if (!won || !outweighs(won.weight, next.weight)) won = next
        })
      }
    }
  }
  return won?.display !== 'contents'
}

/** Whether one rule's weight beats another's, a tie going to the later. */
function outweighs(one: readonly number[], other: readonly number[]): boolean {
  for (let at = 0; at < Math.max(one.length, other.length); at++) {
    const difference = (one[at] ?? 0) - (other[at] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

/** The distinct tags a frame or main holds whose main exists, in document order. */
export function mainNamesIn(source: FrameSource): string[] {
  const names = new Set<string>()
  for (const { name } of source.elements) {
    if (names.has(name) || !isComponentName(name)) continue
    if (existsSync(mainPath(source.projectDir, name))) names.add(name)
  }
  return [...names]
}

/** A main reached from a frame, carrying that frame's ref, so a finding in it names the frame and the main's own path. */
function mainSource(from: FrameSource, name: string): FrameSource | null {
  const main = readMain(from.root, from.project, name)
  return main === null ? null : { ...main, ref: from.ref }
}

/** A main read the way a frame is, its relative links resolving against `assets/components/`, or null where none reads. */
export function readMain(
  root: string,
  project: string,
  name: string,
): FrameSource | null {
  const projectDir = join(root, project)
  let html
  try {
    html = readFileSync(mainPath(projectDir, name), 'utf8')
  } catch {
    return null
  }
  const target = {
    root,
    project,
    page: join(ASSETS_FOLDER, COMPONENTS_FOLDER),
    name,
  }
  return { ...frameFrom(target, html), projectDir }
}
