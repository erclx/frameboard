import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { readFrame } from '@/server/board/frames'
import { resolveFrameRef, resolveProject } from '@/server/board/refs'
import { refuseClaimed } from '@/server/claims/gate'
import { addComponent, type LiftRules } from '@/server/components/lift'
import { mainPath } from '@/server/components/mains'
import { componentUsage } from '@/server/components/usage'
import {
  mainParts,
  mainSlots,
  mainVariants,
} from '@/server/components/variants'
import { contentHash, type Element, parseFrame } from '@/server/edit/address'
import type { EditChange, EditRefused } from '@/server/edit/apply'
import { editFrameFile, writePartFrameFile } from '@/server/edit/frame-file'
import { partStyles } from '@/server/edit/part-rule'
import { declaredValues } from '@/server/edit/style'
import type { History } from '@/server/history/stack'
import { followEdit, notesPath } from '@/server/notes/store'
import { ASSETS_FOLDER } from '@/shared/board-files'
import {
  COMPONENTS_FOLDER,
  isComponentName,
  isPartName,
} from '@/shared/components'
import { FrameboardError } from '@/shared/errors'
import type {
  BoardComponentList,
  ComponentAddResult,
  CopyFacts,
  CopySlot,
  MainEditResult,
  MainElement,
  MainFacts,
} from '@/shared/records/components'
import type { EditResult } from '@/shared/records/edit'

import { type Access, requireWriter } from '../access/guard'
import { answerRefusal, parseBody } from './envelope'

const ref = z.string().min(1).max(1024)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const tag = z.string().min(1).max(64)
// Bounds the body alone. The writer refuses a value past its own limit as `invalid-edit`.
const value = z.string().max(10_000)
const property = z.string().min(1).max(256)

const createSchema = z.object({
  ref,
  index: z.int().min(0),
  hash,
  name: tag,
})

const editSchema = z.object({
  project: z.string().min(1).max(256),
  name: tag,
  index: z.int().min(0),
  hash,
  change: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('style'), property, value }),
    z.object({ kind: z.literal('text'), value }),
    z.object({ kind: z.literal('part'), value }),
  ]),
})

const partSchema = z.object({
  ref,
  index: z.int().min(0),
  hash,
  part: z.string().min(1).max(256),
  change: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('style'), property, value }),
    z.object({ kind: z.literal('clear') }),
  ]),
})

/** The inline declarations the main view reads back, the ones it writes. */
export const MAIN_STYLE_PROPERTIES = [
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'padding',
  'border-radius',
] as const

export interface ComponentRoutesOptions {
  /** Reads the rules reaching an element in its rendered frame, absent where no browser runs, which refuses a create. */
  lift?: LiftRules
}

/**
 * The board's hand side of components: listing a project's mains with their
 * variants, reading one copy or one main, making a main from an element, and
 * writing one element of a main or one part of a copy. Reads are open, and
 * writes need the key.
 */
export function componentRoutes(
  root: string,
  access: Access,
  history: History,
  { lift }: ComponentRoutesOptions = {},
): Hono {
  const app = new Hono()

  app.get('/api/components', async (c) => {
    const project = await resolveProject(root, c.req.query('project'))
    const usage = await componentUsage(root, project.name)
    const data: BoardComponentList = {
      project: project.name,
      components: usage.map((entry) => {
        const html = entry.orphaned ? null : readMain(project.path, entry.name)
        return {
          ...entry,
          path: relativeMain(entry.name),
          variants: html === null ? [] : mainVariants(html),
          slots: html === null ? [] : mainSlots(html),
        }
      }),
    }
    return c.json({ ok: true, data })
  })

  app.get('/api/components/copy', async (c) => {
    const index = Number(c.req.query('index'))
    if (!Number.isInteger(index) || index < 0) {
      throw new FrameboardError('usage', 'index is a whole number from 0.')
    }
    const frame = await resolveFrameRef(root, c.req.query('ref') ?? '', {
      cwd: root,
    })
    const frameRef = `${frame.project}/${frame.page}/${frame.name}`
    const bytes = await readFile(frame.path)
    const source = bytes.toString('utf8')
    const { elements } = parseFrame(source)
    const copy = elements[index]
    if (!copy || !isComponentName(copy.tagName)) {
      throw new FrameboardError(
        'component-not-found',
        `Element ${index} of ${frameRef} is no component copy.`,
        { ref: frameRef, index },
      )
    }
    const html = readMain(join(root, frame.project), copy.tagName)
    const variants = html === null ? [] : mainVariants(html)
    const values = Object.fromEntries(
      variants.flatMap(({ name }) => {
        const held = copy.attrs.find((attr) => attr.name === name)
        return held ? [[name, held.value]] : []
      }),
    )
    const styles = partStyles(source, index)
    const data: CopyFacts = {
      ref: frameRef,
      hash: contentHash(bytes),
      index,
      name: copy.tagName,
      main: html !== null,
      variants,
      values,
      slots:
        html === null
          ? []
          : mainSlots(html).map((slot) => copySlot(elements, index, slot)),
      parts:
        html === null
          ? []
          : mainParts(html).map((part) => ({
              name: part,
              style: styles.get(part) ?? {},
            })),
    }
    return c.json({ ok: true, data })
  })

  app.get('/api/components/main', async (c) => {
    const project = await resolveProject(root, c.req.query('project'))
    const name = c.req.query('name') ?? ''
    const bytes = readMainBytes(project.path, name)
    if (bytes === null) throw notFound(project.name, name)
    const html = bytes.toString('utf8')
    const { elements } = parseFrame(html)
    const body = elements.findIndex((element) => element.tagName === 'body')
    const data: MainFacts = {
      project: project.name,
      name,
      path: relativeMain(name),
      hash: contentHash(bytes),
      variants: mainVariants(html),
      slots: mainSlots(html),
      elements:
        body === -1
          ? []
          : elements
              .map((element, index) => ({ element, index }))
              .filter(({ element }) => within(element, elements[body]))
              .map(({ element, index }) => mainElement(element, index)),
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/components/create', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, createSchema)
    const frame = await readFrame(root, body.ref, { cwd: root })
    await refuseClaimed(root, [frame.ref], new Date())
    if (!lift) {
      throw new FrameboardError(
        'browser-not-found',
        'This board runs no browser to read the element’s styles, so nothing was written.',
      )
    }
    const before = readFileSync(frame.path, 'utf8')
    const { remap, ...result } = await addComponent(
      root,
      frame,
      { index: body.index, hash: body.hash, name: body.name },
      lift,
    )
    const journal = history.journal()
    journal.rewritten(
      frame.path,
      frame.ref,
      before,
      readFileSync(frame.path, 'utf8'),
    )
    await journal.created(mainPath(join(root, frame.project), body.name))
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [frame.ref],
    })
    // Notes on the lifted element stay on its copy, and ones inside it fall back to the frame.
    await followEdit(
      notesPath(root, frame.project, frame.page),
      frame.name,
      body.hash,
      result.hash,
      remap,
    )
    const data: ComponentAddResult = result
    return c.json({ ok: true, data })
  })

  app.post('/api/components/edit', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, editSchema)
    const project = await resolveProject(root, body.project)
    if (!isComponentName(body.name)) throw notFound(project.name, body.name)
    const path = mainPath(project.path, body.name)
    if (readMainBytes(project.path, body.name) === null) {
      throw notFound(project.name, body.name)
    }
    const result = editFrameFile(
      path,
      { index: body.index, hash: body.hash },
      body.change.kind === 'part'
        ? partAttribute(body.change.value)
        : body.change,
    )
    if (!result.ok) {
      return answerRefused(c, result, {
        project: project.name,
        name: body.name,
      })
    }
    if (result.span.before !== result.span.after) {
      const journal = history.journal()
      journal.element(
        path,
        `${project.name}/${relativeMain(body.name).replace(/\.html$/, '')}`,
        result.span,
      )
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [],
      })
    }
    const data: MainEditResult = {
      project: project.name,
      name: body.name,
      index: result.index,
      hash: result.hash,
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/components/part', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, partSchema)
    const frame = await readFrame(root, body.ref, { cwd: root })
    await refuseClaimed(root, [frame.ref], new Date())
    const result = writePartFrameFile(
      frame.path,
      body.hash,
      body.index,
      body.part,
      body.change,
    )
    if (!result.ok) return answerRefused(c, result, { ref: frame.ref })
    if (result.before !== result.after) {
      const journal = history.journal()
      journal.rewritten(frame.path, frame.ref, result.before, result.after)
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [frame.ref],
      })
      await followEdit(
        notesPath(root, frame.project, frame.page),
        frame.name,
        body.hash,
        result.hash,
        result.remap,
      )
    }
    const data: EditResult = {
      ref: frame.ref,
      index: result.index,
      hash: result.hash,
    }
    return c.json({ ok: true, data })
  })

  app.onError(answerRefusal)
  return app
}

/** Answers a writer's refusal, naming what it would have written in `details`. */
function answerRefused(
  c: Context,
  { reason, detail }: EditRefused,
  details: Readonly<Record<string, string>>,
): Response {
  return c.json(
    { ok: false, error: { code: reason, message: detail, details } },
    409,
  )
}

/** The edit naming an element's parts, each separated by spaces, and dropping the attribute where none is named. */
function partAttribute(value: string): EditChange {
  const names = value.split(/\s+/).filter((name) => name !== '')
  const broken = names.find((name) => !isPartName(name))
  if (broken !== undefined) {
    throw new FrameboardError(
      'invalid-edit',
      `${broken} is not a part name. Use letters, digits, hyphens, and underscores, opening on a letter.`,
    )
  }
  return names.length === 0
    ? { kind: 'attribute', name: 'part', remove: true }
    : { kind: 'attribute', name: 'part', value: names.join(' ') }
}

function relativeMain(name: string): string {
  return `${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/${name}.html`
}

function notFound(project: string, name: string): FrameboardError {
  return new FrameboardError(
    'component-not-found',
    `${project} has no component ${name}.`,
    { project, name },
  )
}

function readMainBytes(projectDir: string, name: string): Buffer | null {
  if (!isComponentName(name)) return null
  try {
    return readFileSync(mainPath(projectDir, name))
  } catch {
    return null
  }
}

function readMain(projectDir: string, name: string): string | null {
  return readMainBytes(projectDir, name)?.toString('utf8') ?? null
}

/** Whether `element` sits under `ancestor`, read off their source spans. */
function within(element: Element, ancestor: Element | undefined): boolean {
  const at = element.sourceCodeLocation
  const around = ancestor?.sourceCodeLocation
  if (!at || !around || element === ancestor) return false
  return (
    at.startOffset >= around.startOffset && at.endOffset <= around.endOffset
  )
}

/** The element's own text where every child is text, else null. */
function ownText(element: Element): string | null {
  if (!element.childNodes.every((node) => node.nodeName === '#text')) {
    return null
  }
  return element.childNodes
    .map((node) => ('value' in node ? node.value : ''))
    .join('')
}

function mainElement(element: Element, index: number): MainElement {
  const style = element.attrs.find((attr) => attr.name === 'style')?.value ?? ''
  return {
    index,
    tag: element.tagName,
    name:
      element.attrs.find((attr) => attr.name === 'data-name')?.value ??
      element.tagName,
    text: ownText(element),
    style: Object.fromEntries(
      MAIN_STYLE_PROPERTIES.flatMap((property) => {
        const written = declaredValues(style, property).at(-1)
        return written === undefined ? [] : [[property, written]]
      }),
    ),
    part: element.attrs.find((attr) => attr.name === 'part')?.value ?? null,
  }
}

/**
 * The element holding a copy's text for one slot: the copy itself for the
 * default slot, and its child carrying `slot="<name>"` for a named one, each
 * only while it holds text alone.
 */
function copySlot(
  elements: readonly Element[],
  index: number,
  slot: string,
): CopySlot {
  const copy = elements[index]
  if (!copy) return { name: slot, index: null, text: '' }
  if (slot === '') {
    const text = ownText(copy)
    return { name: slot, index: text === null ? null : index, text: text ?? '' }
  }
  const at = elements.findIndex(
    (element) =>
      element.parentNode === copy &&
      element.attrs.some((attr) => attr.name === 'slot' && attr.value === slot),
  )
  const holder = elements[at]
  const text = holder ? ownText(holder) : null
  return {
    name: slot,
    index: text === null ? null : at,
    text: text ?? '',
  }
}
