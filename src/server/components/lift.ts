import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import type { Browser } from 'playwright-core'

import { openFrame, pageSize } from '@/server/capture/render'
import { frameFrom } from '@/server/checks/frame-source'
import { frameKit, tokenSheets } from '@/server/checks/tokens'
import { contentHash, parseFrame } from '@/server/edit/address'
import { applyEdit, type EditRefused } from '@/server/edit/apply'
import { escapeAttribute } from '@/server/edit/attribute'
import { spanText } from '@/server/edit/element-span'
import { elementPlaceFacts } from '@/server/edit/elements'
import { type Remap, swapFrameFile } from '@/server/edit/frame-file'
import { type ExtractedElement, extractElement } from '@/server/edit/insert'
import { placeElement, type PlaceFacts, standInFlow } from '@/server/edit/place'
import { ASSETS_FOLDER } from '@/shared/board-files'
import { COMPONENTS_FOLDER, isComponentName } from '@/shared/components'
import { FrameboardError } from '@/shared/errors'
import type { ComponentAddResult } from '@/shared/records/components'
import type { FrameRecord } from '@/shared/records/list'
import type { Theme } from '@/shared/theme'

import { componentsDir, mainPath } from './mains'

/** The frame's own rules reaching an element, rewritten to stand in a main. */
export interface LiftedRules {
  css: string
  /** Selectors that reached the element only from outside it, or under an outside theme or state, in sheet order. */
  dropped: string[]
  /** The kit sheets reaching the element, relative to `assets/components/`, which the main links. */
  sheets: string[]
  /** Where the element stands when it is out of the flow, absent for one in it. */
  place?: LiftedPlace
}

/** A placed element's corner, which its copy takes, and the sizes its main needs to draw it as it was. */
export interface LiftedPlace {
  left: number
  top: number
  /** The copy's width, where the element fills whatever holds it. */
  width?: number
  /** The element's own sizes in the main, on an axis it drew from its place alone, such as both sides of an inset. */
  size?: { width?: number; height?: number }
}

/** Reads the rules reaching element `index` of a frame, rendered in its page. */
export type LiftRules = (
  frame: FrameRecord,
  index: number,
) => Promise<LiftedRules>

/**
 * A lift through `browser` on the frames `baseUrl` serves, keeping the light read's rules
 * and dropping what either theme drops, so a rule only dark reaches is still reported.
 * `lifeMs` limits each page as `openFrame` takes it.
 */
export function liftThrough(
  browser: Browser,
  baseUrl: string,
  lifeMs?: number,
): LiftRules {
  const read = async (frame: FrameRecord, index: number, theme: Theme) => {
    const opened = await openFrame(browser, {
      baseUrl,
      ref: frame.ref,
      box: pageSize(frame.box, frame.device, frame.turn),
      theme,
      lifeMs,
    })
    try {
      const rules = await opened.page.evaluate(liftRules, index)
      // The theme moves nothing, so one read of the place holds for both.
      const place =
        theme === 'light' ? await opened.page.evaluate(placeOf, index) : null
      return { ...rules, ...(place ? { place } : {}) }
    } finally {
      await opened.close()
    }
  }
  return async (frame, index) => {
    const light = await read(frame, index, 'light')
    const dark = await read(frame, index, 'dark')
    return {
      ...light,
      dropped: [...new Set([...light.dropped, ...dark.dropped])],
    }
  }
}

export interface ComponentAdd {
  index: number
  hash: string
  name: string
}

/**
 * Writes a main from one element of a frame and its own rules, then swaps the
 * element for a copy standing where it stood, taking the main back if the swap is refused.
 * Refuses `invalid-component-name`, `component-exists`, and every refusal of the edit writer.
 */
export async function addComponent(
  root: string,
  frame: FrameRecord,
  { index, hash, name }: ComponentAdd,
  lift: LiftRules,
): Promise<ComponentAddResult & { remap: Remap }> {
  if (!isComponentName(name)) {
    throw new FrameboardError(
      'invalid-component-name',
      `${name} is not a component name. Use lowercase letters and digits with at least one hyphen, such as fb-button, and no name a built-in element or model-viewer holds.`,
      { name },
    )
  }
  const projectDir = join(root, frame.project)
  const path = mainPath(projectDir, name)
  const relative = `${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/${name}.html`
  const exists = (): FrameboardError =>
    new FrameboardError(
      'component-exists',
      `${frame.project} already holds ${relative}. Pick another name, or place copies of it with <${name}>.`,
      { project: frame.project, name },
    )
  if (existsSync(path)) throw exists()
  const source = readFileSync(frame.path)
  if (contentHash(source) !== hash) stale(frame, index)
  const taken = extractElement(source.toString('utf8'), index)
  if (!taken.ok) refused(frame, index, taken)
  const label =
    taken.name === null ? '' : ` data-name="${escapeAttribute(taken.name)}"`

  const lifted = await lift(frame, index)
  const stood = lifted.place
    ? standAlone(
        taken,
        lifted.place,
        placeFacts(root, frame, source.toString('utf8'), index),
      )
    : taken
  if (!stood.ok) refused(frame, index, stood)
  const { body, text } = liftedParts(stood)
  const copy = placedCopy(`<${name}${label}>${text}</${name}>`, lifted.place)
  if (!copy.ok) refused(frame, index, copy)
  mkdirSync(componentsDir(projectDir), { recursive: true })
  try {
    writeFileSync(path, mainFile(lifted, body), { flag: 'wx' })
  } catch (error) {
    if (isCode(error, 'EEXIST')) throw exists()
    throw error
  }
  const swapped = swapFrameFile(frame.path, hash, index, () => copy.markup)
  if (!swapped.ok) {
    rmSync(path, { force: true })
    refused(frame, index, swapped)
  }
  return {
    ref: frame.ref,
    name,
    path: relative,
    hash: swapped.hash,
    index,
    dropped: lifted.dropped,
    remap: swapped.remap,
  }
}

function stale(frame: FrameRecord, index: number): never {
  throw new FrameboardError(
    'stale-address',
    `${frame.ref} changed since its hash was read, so nothing was written. Inspect it again.`,
    { ref: frame.ref, index },
  )
}

function refused(
  frame: FrameRecord,
  index: number,
  { reason, detail }: EditRefused,
): never {
  throw new FrameboardError(reason, `${frame.ref}: ${detail}.`, {
    ref: frame.ref,
    index,
  })
}

/** What the frame's rules say of a placed element, whose place the page read even where no rule here shows it. */
function placeFacts(
  root: string,
  frame: FrameRecord,
  source: string,
  index: number,
): PlaceFacts {
  const target = {
    root,
    project: frame.project,
    page: frame.page,
    name: frame.name,
  }
  const facts = elementPlaceFacts(
    frameFrom(target, source),
    tokenSheets(root, frame.project, undefined, frameKit(target)),
  )[index]
  return { width: false, height: false, ...facts, position: 'absolute' }
}

/** The element standing in its main's flow with the size it drew, since its copy holds its place. */
function standAlone(
  taken: ExtractedElement,
  { size }: LiftedPlace,
  own: PlaceFacts,
): ExtractedElement | EditRefused {
  const facts: PlaceFacts[] = []
  facts[taken.index] = own
  const stood = standInFlow(taken.frame, taken.index, facts)
  if (!stood.ok) return stood
  const declarations = Object.entries(size ?? {}).map(([property, value]) => ({
    property,
    value: `${value}px`,
  }))
  const sized =
    declarations.length === 0
      ? stood
      : applyEdit(
          stood.html,
          { index: taken.index },
          { kind: 'styles', declarations },
        )
  if (!sized.ok) return sized
  const element = parseFrame(sized.html).elements[taken.index]
  const markup = element ? spanText(sized.html, element, 'element') : ''
  return { ...taken, frame: sized.html, span: { ...taken.span, markup } }
}

const BODY = ['<body>', '</body>'] as const

/** The copy's markup holding the element's place, or as it is for one in the flow. */
function placedCopy(
  markup: string,
  place: LiftedPlace | undefined,
): { ok: true; markup: string } | EditRefused {
  if (!place) return { ok: true, markup }
  const { left, top, width } = place
  // Alone in a body, so the one writer of a place writes this one too.
  const alone = `${BODY[0]}${markup}${BODY[1]}`
  const index = parseFrame(alone).elements.findIndex(({ tagName }) =>
    isComponentName(tagName),
  )
  const placed = placeElement(alone, index, { left, top, width }, [])
  return placed.ok
    ? {
        ok: true,
        markup: placed.html.slice(BODY[0].length, -BODY[1].length),
      }
    : placed
}

/**
 * The element as a main's body, and the text its copy carries: a text-only
 * element's text moves into a slot, so each copy sets its own.
 */
function liftedParts(taken: ExtractedElement): { body: string; text: string } {
  const element = parseFrame(taken.frame).elements[taken.index]
  const at = element?.sourceCodeLocation
  const markup = taken.span.markup
  const textOnly =
    element !== undefined &&
    element.childNodes.length > 0 &&
    element.childNodes.every((node) => node.nodeName === '#text')
  if (!at?.startTag || !at.endTag || !textOnly)
    return { body: markup, text: '' }
  const open = at.startTag.endOffset - at.startOffset
  const close = at.endTag.startOffset - at.startOffset
  const text = markup.slice(open, close)
  return {
    body: `${markup.slice(0, open)}<slot>${text}</slot>${markup.slice(close)}`,
    text,
  }
}

function mainFile({ css, sheets }: LiftedRules, body: string): string {
  const links = sheets.map(
    (sheet) => `<link rel="stylesheet" href="${escapeAttribute(sheet)}">\n`,
  )
  // canon-allow-embedded: the main is built around the lifted rules and element, never read as a fixed page
  return [
    '<!doctype html>',
    '<html lang="en">',
    `<head>\n${links.join('')}<style>\n${css}\n</style>\n</head>`,
    `<body>\n${body}\n</body>`,
    '</html>\n',
  ].join('\n')
}

function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}

// Runs in the page, so it carries everything it reads. It counts elements the
// way `inspect` does, skipping the ones the look routes inject.
function liftRules(index: number): LiftedRules {
  const own = [...document.querySelectorAll('*')].filter(
    (element) => !element.closest('[data-frameboard]'),
  )
  const root = own[index]
  if (!root) return { css: '', dropped: [], sheets: [] }
  const subtree = [root, ...root.querySelectorAll('*')]
  // A fragment has no element above the clone, and the host stands for every ancestor.
  const alone = document.createDocumentFragment()
  alone.append(root.cloneNode(true))
  const host = document.createElement('lift-host')
  host.append(root.cloneNode(true))

  const STATES =
    /::?(?:hover|focus-visible|focus-within|focus|active|visited|before|after|placeholder|marker|selection|first-line|first-letter|backdrop)(?![\w-])/gi
  const settled = (selector: string): string => selector.replace(STATES, '')
  const finds = (scope: ParentNode, selector: string): boolean => {
    try {
      return scope.querySelector(selector) !== null
    } catch {
      return false
    }
  }
  const reaches = (selector: string): boolean =>
    subtree.some((element) => {
      try {
        return element.matches(selector)
      } catch {
        return false
      }
    })
  /** Splits at each top-level character `at` accepts, outside brackets and quotes. */
  const split = (text: string, at: (char: string) => boolean): string[] => {
    const pieces: string[] = []
    let depth = 0
    let quote = ''
    let start = 0
    for (let i = 0; i < text.length; i++) {
      const char = text[i] ?? ''
      if (quote !== '') {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") quote = char
      else if (char === '(' || char === '[') depth++
      else if (char === ')' || char === ']') depth--
      else if (depth === 0 && at(char)) {
        pieces.push(text.slice(start, i))
        start = i + 1
      }
    }
    pieces.push(text.slice(start))
    return pieces
  }
  /** The selector as compounds and the combinator before each after the first. */
  const steps = (selector: string): { compound: string; before: string }[] => {
    const marked = split(selector.replace(/\s*([>+~])\s*/g, ' $1 '), (char) =>
      /\s/.test(char),
    ).filter((piece) => piece !== '')
    const out: { compound: string; before: string }[] = []
    let combinator = ' '
    for (const piece of marked) {
      if (piece === '>' || piece === '+' || piece === '~') combinator = piece
      else {
        out.push({
          compound: piece,
          before: out.length === 0 ? '' : combinator,
        })
        combinator = ' '
      }
    }
    return out
  }
  const joined = (parts: { compound: string; before: string }[]): string =>
    parts
      .map(({ compound, before }, at) =>
        at === 0
          ? compound
          : before === ' '
            ? ` ${compound}`
            : ` ${before} ${compound}`,
      )
      .join('')
  // A theme or a state on an outside element gates the rule, which :host would drop.
  const THEMES = /\[data-theme\b|\.(?:dark|light)(?![\w-])/i
  const gated = (outside: string): boolean =>
    settled(outside) !== outside || THEMES.test(outside)
  /** The selector as it stands in a main, or null where only an outside element reaches it or gates it. */
  const rewrite = (selector: string): string | null => {
    if (finds(alone, settled(selector))) return selector
    const parts = steps(selector)
    for (let cut = 1; cut < parts.length; cut++) {
      if (gated(joined(parts.slice(0, cut)))) return null
      const rest = parts.slice(cut)
      const before = rest[0]?.before ?? ' '
      const tail = joined([
        { compound: rest[0]?.compound ?? '', before: '' },
        ...rest.slice(1),
      ])
      const link = before === ' ' ? ' ' : ` ${before} `
      if (finds(host, `lift-host${link}${settled(tail)}`))
        return `:host${link}${tail}`
    }
    return null
  }

  const rules: string[] = []
  const dropped: string[] = []
  const keyframes = new Map<string, string>()
  const read = (list: CSSRuleList): string[] => {
    const kept: string[] = []
    for (const rule of list) {
      if (rule instanceof CSSStyleRule) {
        const selectors = split(rule.selectorText, (char) => char === ',')
          .map((selector) => selector.trim())
          .filter((selector) => reaches(settled(selector)))
        const lifted: string[] = []
        for (const selector of selectors) {
          const written = rewrite(selector)
          if (written === null) dropped.push(selector)
          else lifted.push(written)
        }
        if (lifted.length > 0) {
          kept.push(`${lifted.join(', ')} { ${rule.style.cssText} }`)
        }
      } else if (
        rule instanceof CSSMediaRule ||
        rule instanceof CSSSupportsRule
      ) {
        const inner = read(rule.cssRules)
        const at = rule instanceof CSSMediaRule ? '@media' : '@supports'
        if (inner.length > 0) {
          kept.push(`${at} ${rule.conditionText} {\n${inner.join('\n')}\n}`)
        }
      } else if (rule instanceof CSSImportRule && rule.styleSheet) {
        kept.push(...readSheet(rule.styleSheet))
      } else if (rule instanceof CSSKeyframesRule) {
        keyframes.set(rule.name, rule.cssText)
      }
    }
    return kept
  }
  const readSheet = (sheet: CSSStyleSheet): string[] => {
    try {
      return read(sheet.cssRules)
    } catch {
      return []
    }
  }
  /** Whether any style rule in a list reaches the element, at any depth. */
  const touches = (list: CSSRuleList): boolean =>
    [...list].some((rule) =>
      rule instanceof CSSStyleRule
        ? split(rule.selectorText, (char) => char === ',').some((selector) =>
            reaches(settled(selector.trim())),
          )
        : 'cssRules' in rule && touches(rule.cssRules as CSSRuleList),
    )
  // The look's own imports under the project's assets/ are its kit sheets, linked from the main.
  const sheets: string[] = []
  for (const sheet of document.styleSheets) {
    const owner = sheet.ownerNode
    if (!(owner instanceof Element) || !owner.closest('[data-frameboard]')) {
      rules.push(...readSheet(sheet))
      continue
    }
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSImportRule) || !rule.styleSheet) continue
      const path = decodeURIComponent(
        new URL(rule.href, location.href).pathname,
      )
      const at = path.indexOf('/assets/')
      if (at === -1 || !touches(rule.styleSheet.cssRules)) continue
      sheets.push(`../${path.slice(at + '/assets/'.length)}`)
    }
  }
  const named = [...keyframes].filter(([name]) =>
    rules.some((rule) => rule.includes(name)),
  )
  return {
    css: [
      ':host { display: contents; }',
      ...rules,
      ...named.map(([, text]) => text),
    ].join('\n'),
    dropped,
    sheets,
  }
}

/**
 * Where a placed element's copy has to stand, found by standing the element
 * in a tag at the corner and reading how far it moved. Runs in the page, as
 * `liftRules` does, and leaves it changed, since it closes after.
 */
function placeOf(index: number): LiftedPlace | null {
  const root = [...document.querySelectorAll<HTMLElement>('*')].filter(
    (element) => !element.closest('[data-frameboard]'),
  )[index]
  if (!root?.parentElement) return null
  const computed = getComputedStyle(root)
  const { position, display, width, height, transform } = computed
  if (position !== 'absolute' && position !== 'fixed') return null
  if (display === 'none' || display === 'contents') return null
  const margins =
    (parseFloat(computed.marginLeft) || 0) +
    (parseFloat(computed.marginRight) || 0)
  const from = root.getBoundingClientRect()
  const { width: drawnWidth, height: drawnHeight } = from

  const tag = document.createElement('lift-host')
  tag.style.cssText = 'position: absolute; left: 0; top: 0; display: block'
  root.before(tag)
  tag.append(root)
  const set = (property: string, value: string) =>
    root.style.setProperty(property, value, 'important')
  set('position', 'relative')
  set('inset', 'auto')
  set('translate', 'none')
  if (transform !== 'none') {
    const unshifted = new DOMMatrix(transform)
    unshifted.m41 = 0
    unshifted.m42 = 0
    unshifted.m43 = 0
    set('transform', unshifted.toString())
  }
  const differs = (axis: 'width' | 'height', drawn: number) =>
    Math.abs(root.getBoundingClientRect()[axis] - drawn) > 0.5

  const place: LiftedPlace = { left: 0, top: 0 }
  const size: { width?: number; height?: number } = {}
  if (differs('width', drawnWidth)) {
    const filled = Math.round((parseFloat(width) + margins) * 100) / 100
    tag.style.width = `${filled}px`
    if (differs('width', drawnWidth)) {
      tag.style.width = ''
      set('width', width)
      size.width = parseFloat(width)
    } else place.width = filled
  }
  if (differs('height', drawnHeight)) {
    set('height', height)
    size.height = parseFloat(height)
  }
  const to = root.getBoundingClientRect()
  return {
    ...place,
    left: from.left - to.left,
    top: from.top - to.top,
    ...(Object.keys(size).length > 0 ? { size } : {}),
  }
}
