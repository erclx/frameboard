import type { Element as StyledElement } from 'domhandler'
import postcss from 'postcss'

import { buildCascade, type Cascade } from '@/server/checks/cascade'
import type { FrameSource, Sheet } from '@/server/checks/frame-source'
import { isComponentName } from '@/shared/components'

import { parseFrame } from './address'
import {
  applyEdit,
  checkDeclaration,
  type EditRefused,
  refuse,
  type StyleDeclaration,
} from './apply'
import type { ElementSpan } from './element-span'
import { elementPlaceFacts } from './elements'
import {
  ensureViewerScript,
  holdsModel,
  insertAll,
  type InsertedSpan,
  type Landing,
  outermost,
  type Placement,
  takeElement,
  unlockedMarkup,
} from './insert'
import { keptReading, mirrorsAbove } from './mirror'
import { type Placed, placeElement, type Spot, standInFlow } from './place'

/** An element a move takes to another frame, and where it lands there out of the flow. */
export interface CrossingItem {
  readonly index: number
  readonly at?: Spot & {
    /** Joins the flow at the gap instead when placing would move another element anchored above the parent. */
    readonly orFlow?: boolean
  }
}

/** How the two frames render, which the look an element keeps is read from. */
export interface CrossingFrames {
  readonly source: FrameSource
  /** The target as it renders holding `html`. */
  readonly target: (html: string) => FrameSource
  /** The sheets the target renders ahead of its own. */
  readonly sheets: Sheet[]
}

/** Where elements landed in the frame they were written into. */
export interface LandedAcross {
  readonly html: string
  /** The elements written in, in the order taken out again. */
  readonly spans: readonly InsertedSpan[]
  /** The start tags a placement wrote on elements already there. */
  readonly tags: readonly ElementSpan[]
  /** Each element's index in `html`, in file order. */
  readonly indexes: readonly number[]
  /** Whether a model brought the viewer's script with it. */
  readonly scripted: boolean
  readonly remap: (index: number) => number
}

export type Crossed =
  | {
      readonly ok: true
      readonly source: {
        readonly html: string
        /** The elements taken out, in the order taken out, last in the file first. */
        readonly spans: readonly InsertedSpan[]
        readonly remap: (index: number) => number | null
      }
      readonly target: LandedAcross
    }
  | EditRefused

/** An element of another frame written into this one, read as its own frame drew it. */
export interface CarriedElement extends CrossingItem {
  readonly markup: string
  /** Lands last in the gap's parent at the offsets it already holds, where no `at` names others. */
  readonly keepsPlace?: boolean
}

/**
 * Moves elements out of one frame's source into a gap of another's, a placed
 * one at its offsets. Each keeps the look its own frame's sheets gave it, and
 * the whole move is refused for a locked element or a part of a component copy.
 */
export function moveAcross(
  source: string,
  target: string,
  items: readonly CrossingItem[],
  gap: Placement,
  frames: CrossingFrames,
): Crossed {
  const named = new Map(items.map((item) => [item.index, item]))
  const indexes = outermost(source, [...named.keys()])
  const carried: CarriedElement[] = []
  for (const index of indexes) {
    const read = unlockedMarkup(source, index)
    if (!read.ok) return read
    const at = named.get(index)?.at
    carried.push({ index, markup: read.markup, ...(at ? { at } : {}) })
  }

  let left = source
  const spans: InsertedSpan[] = []
  for (const index of indexes.toReversed()) {
    const taken = takeElement(left, index)
    if (!taken.ok) return taken
    left = taken.html
    spans.push(taken.span)
  }

  const landed = landAcross(target, carried, gap, frames)
  if (!landed.ok) return landed
  return {
    ok: true,
    source: { html: left, spans, remap: withoutThem(source, indexes) },
    target: landed.target,
  }
}

/**
 * Writes elements `frames.source` drew into a gap of `target`, a placed one at
 * its offsets, each pinned to the look its own frame's sheets gave it.
 */
export function landAcross(
  target: string,
  carried: readonly CarriedElement[],
  gap: Placement,
  frames: CrossingFrames,
): { readonly ok: true; readonly target: LandedAcross } | EditRefused {
  const { elements } = parseFrame(frames.source.html)
  const before = plainLook(frames.source)
  const shared = frames.sheets
  const was = elementPlaceFacts(frames.source, shared)
  /** The landing with a text it carries drawn as its own frame drew it, whichever way each frame turns it. */
  const reading =
    (index: number, land: NonNullable<Landing['finish']>) =>
    (html: string, landed: number): Placed => {
      const placed = land(html, landed)
      if (!placed.ok) return placed
      const read = keptReading(
        placed.html,
        landed,
        mirrorsAbove(frames.source.html, index, was),
        (written) => elementPlaceFacts(frames.target(written), shared),
      )
      return read.ok ? { ...placed, html: read.html } : read
    }
  const landings: Landing[] = []
  for (const { index, markup, at: spot, keepsPlace } of carried) {
    const pin = (html: string, landed: number) =>
      pinned(html, landed, before, index, frames.target(html), shared)
    const inFlow: Landing = {
      markup,
      placement: gap,
      finish: reading(index, (html, landed) => {
        const kept = pin(html, landed)
        if (!kept.ok) return kept
        const stood = standInFlow(
          kept.html,
          landed,
          elementPlaceFacts(frames.target(kept.html), frames.sheets),
        )
        return stood.ok ? { ...stood, spans: [], sized: [] } : stood
      }),
    }
    if (keepsPlace && !spot) {
      landings.push({
        markup,
        // Last in its parent, so it stacks over what is already there.
        placement: { parent: gap.parent, before: null },
        finish: reading(index, pin),
      })
      continue
    }
    landings.push(
      spot
        ? {
            markup,
            // Last in its parent, so it stacks over what is already there.
            placement: { parent: gap.parent, before: null },
            finish: reading(index, (html, landed) => {
              const kept = pin(html, landed)
              if (!kept.ok) return kept
              return placeElement(
                kept.html,
                landed,
                spot,
                elementPlaceFacts(frames.target(kept.html), frames.sheets),
              )
            }),
            ...(spot.orFlow ? { otherwise: inFlow } : {}),
          }
        : inFlow,
    )
  }

  const models = carried.some(({ index }) => {
    const element = elements[index]
    return element !== undefined && holdsModel(element)
  })
  const scripted = models
    ? ensureViewerScript(target)
    : { ok: true as const, html: target, index: null }
  if (!scripted.ok) return scripted
  const { index: script } = scripted
  // The gap was read against the target's own bytes, which the script now sits ahead of.
  const pastScript = (index: number) =>
    script !== null && index >= script ? index + 1 : index
  const landed = insertAll(
    scripted.html,
    landings.map((landing) => shifted(landing, pastScript)),
  )
  if (!landed.ok) return landed
  return {
    ok: true,
    target: {
      html: landed.html,
      spans: landed.spans,
      tags: landed.tags,
      indexes: landed.indexes,
      scripted: script !== null,
      remap: (index) => landed.remap(pastScript(index)),
    },
  }
}

function shifted(landing: Landing, by: (index: number) => number): Landing {
  const { parent, before } = landing.placement
  return {
    ...landing,
    placement: {
      parent: by(parent),
      before: before === null ? null : by(before),
    },
    ...(landing.otherwise ? { otherwise: shifted(landing.otherwise, by) } : {}),
  }
}

/** Where an element of `source` sits once the named ones and what they hold are out, null for one of those. */
function withoutThem(
  source: string,
  indexes: readonly number[],
): (index: number) => number | null {
  const { elements } = parseFrame(source)
  const out = new Set<unknown>(indexes.map((index) => elements[index]))
  const gone = elements.map((element) => {
    for (
      let node: unknown = element;
      node && typeof node === 'object';
      node = 'parentNode' in node ? node.parentNode : null
    ) {
      if (out.has(node)) return true
    }
    return false
  })
  return (index) =>
    gone[index] ? null : index - gone.slice(0, index).filter(Boolean).length
}

/** The properties an element takes from its parent, which a move would otherwise leave behind. */
const INHERITED: ReadonlySet<string> = new Set([
  'color',
  'direction',
  'font-family',
  'font-size',
  'font-style',
  'font-variant-numeric',
  'font-weight',
  'letter-spacing',
  'line-height',
  'list-style-type',
  'text-align',
  'text-transform',
  'white-space',
  'word-spacing',
])

/** The longhand the cascade files each shorthand it splits under. */
const FILED_UNDER: Readonly<Record<string, string>> = {
  background: 'background-color',
  border: 'border-color',
  flex: 'flex-grow',
  'flex-flow': 'flex-direction',
  font: 'font-family',
}

/** A value counted from the parent's own, which reads otherwise under another parent. */
const RELATIVE = /[\d.](?:em|%)|^(?:larger|smaller|bolder|lighter)$/

/** At-rules whose blocks style an element only in some views, so no one value of theirs is its look. */
const CONDITIONAL = /^(?:media|supports|container)$/i

/** What one frame's own sheets give its elements, the sheets both frames share left out. */
interface PlainLook {
  readonly frame: FrameSource
  readonly properties: ReadonlySet<string>
  readonly cascade: Cascade
}

function plainLook(
  frame: FrameSource,
  also: ReadonlySet<string> = new Set(),
): PlainLook {
  const properties = new Set([...INHERITED, ...also])
  const sheets = frame.sheets.flatMap((sheet) => {
    try {
      const root = postcss.parse(sheet.css)
      root.walkAtRules(CONDITIONAL, (rule) => {
        rule.remove()
      })
      root.walkDecls(({ prop }) => {
        properties.add(prop.startsWith('--') ? prop : prop.toLowerCase())
      })
      return [{ ...sheet, css: root.toString() }]
    } catch {
      return []
    }
  })
  const cascade = buildCascade({ ...frame, sheets }, [], { properties })
  return { frame, properties, cascade }
}

/** The type a browser's own sheet gives each tag, which beats anything the tag would inherit. */
const BROWSER_TYPE: Readonly<Record<string, RegExp>> = {
  color: /^(?:a|mark)$/,
  'font-size': /^(?:h[1-6]|small|big|sub|sup|code|kbd|pre|samp|tt)$/,
  'font-style': /^(?:i|em|cite|var|dfn|address)$/,
  'font-weight': /^(?:h[1-6]|b|strong|th)$/,
  'list-style-type': /^(?:ul|ol)$/,
  'text-align': /^(?:th|center)$/,
  'white-space': /^pre$/,
}

/** The form controls, which a browser gives a type of their own throughout. */
const CONTROLS = /^(?:button|input|select|textarea)$/

/**
 * What a frame's sheets give an element for one property: its own by a rule, or
 * one it inherits, `none` where nothing states it, and `unread` where
 * something does that no one value stands for.
 */
type Drawn =
  | { readonly from: 'own' | 'above'; readonly value: string }
  | { readonly from: 'none' | 'unread'; readonly value: null }

const NONE: Drawn = { from: 'none', value: null }
const UNREAD: Drawn = { from: 'unread', value: null }

function drawn(
  { cascade }: PlainLook,
  element: StyledElement,
  property: string,
  inherits: boolean,
): Drawn {
  const filed = FILED_UNDER[property] ?? property
  const read = (
    found: NonNullable<ReturnType<Cascade['specified']>>,
    from: 'own' | 'above',
  ): Drawn => {
    const name = found.shorthand
      ? Object.keys(FILED_UNDER).find((each) => FILED_UNDER[each] === filed)
      : filed
    // A value belongs to the name it was stated under, never to a longhand or a shorthand of it.
    return name === property
      ? { from, value: found.value.replace(/\s+/g, ' ').trim() }
      : UNREAD
  }
  const own = cascade.specified(element, filed)
  if (own?.element === element) return own.rule ? read(own, 'own') : UNREAD
  if (cascade.declares(element, filed)) return UNREAD
  const typed =
    CONTROLS.test(element.name) ||
    BROWSER_TYPE[property]?.test(element.name) === true
  if (!inherits || typed) return NONE
  for (
    let above = element.parent;
    above && 'attribs' in above;
    above = above.parent
  ) {
    const found = cascade.specified(above, property)
    if (found && found.element === above && !found.userAgent) {
      return RELATIVE.test(found.value) ? UNREAD : read(found, 'above')
    }
  }
  return NONE
}

/** Whether a `shorthand` sets `property`, read off their names. */
function isLonghandOf(property: string, shorthand: string): boolean {
  return (
    property.startsWith(`${shorthand}-`) &&
    !property.endsWith('radius') &&
    !/^(?:flex-(?:direction|flow|wrap)|overflow-(?:anchor|wrap))$/.test(
      property,
    )
  )
}

const VAR_NAME = /var\(\s*(--[\w-]+)/g

/**
 * The element landed at `index` of `html`, and everything inside it, with what
 * its old frame drew written as its own style wherever the new frame's sheets
 * would draw it otherwise, a rule of theirs the old one never had included.
 */
function pinned(
  html: string,
  index: number,
  before: PlainLook,
  from: number,
  target: FrameSource,
  shared: readonly Sheet[],
): Placed {
  const after = plainLook(target, before.properties)
  const whole = plainLook(
    { ...before.frame, sheets: [...shared, ...before.frame.sheets] },
    after.properties,
  )
  const root = before.frame.elements[from]
  const size = root ? 1 + countUnder(root) : 0
  const worded = root !== undefined && showsInherited(root)
  let written = html
  const named = new Set<string>()
  const pins: StyleDeclaration[][] = []
  for (let offset = 0; offset < size; offset += 1) {
    const was = before.frame.elements[from + offset]
    const is = target.elements[index + offset]
    if (!was || !is) return refuse('verify-failed', 'the element moved apart')
    const style = was.attribs.style ?? ''
    for (const [, name] of style.matchAll(VAR_NAME)) if (name) named.add(name)
    const own = inlineNames(style)
    const kept = new Map<string, string>()
    for (const property of after.properties) {
      if (property.startsWith('--') || clashes(property, own)) continue
      // An empty box's border still draws in the color it inherits.
      const inherits =
        offset === 0 &&
        INHERITED.has(property) &&
        (worded || property === 'color')
      const old = drawn(before, was, property, inherits)
      const now = drawn(after, is, property, inherits)
      if (old.value !== null) {
        if (now.value !== old.value) kept.set(property, old.value)
        continue
      }
      // Only the new frame's rule reaches it, so what it overrides comes back.
      if (old.from !== 'none' || now.value === null) continue
      const [shorthand] = [...before.properties].flatMap((each) => {
        const value = isLonghandOf(property, each)
          ? drawn(before, was, each, false).value
          : null
        return value === null ? [] : [[each, value] as const]
      })
      if (shorthand) {
        kept.set(...shorthand)
        continue
      }
      const under = drawn(whole, was, property, inherits)
      if (under.from === 'unread') continue
      kept.set(
        property,
        under.value ?? (now.from === 'own' ? 'revert' : 'initial'),
      )
    }
    const declarations = [...kept]
      .map(([property, value]) => ({ property, value }))
      .filter((each) => !checkDeclaration(each))
    for (const { value } of declarations) {
      for (const [, name] of value.matchAll(VAR_NAME)) if (name) named.add(name)
    }
    pins.push(shorthandsFirst(declarations))
  }
  const is = target.elements[index]
  if (root && is) pins[0]?.push(...variables(before, root, after, is, named))
  for (const [offset, declarations] of pins.entries()) {
    if (declarations.length === 0) continue
    const edit = applyEdit(
      written,
      { index: index + offset },
      { kind: 'styles', declarations },
    )
    if (!edit.ok) return edit
    written = edit.html
  }
  return { ok: true, html: written, spans: [], sized: [] }
}

/** The custom properties the look names that the old frame sets and the new one does not set alike. */
function variables(
  before: PlainLook,
  was: StyledElement,
  after: PlainLook,
  is: StyledElement,
  named: Set<string>,
): StyleDeclaration[] {
  const found: StyleDeclaration[] = []
  // Grows as it goes, since one value may name another.
  for (const name of named) {
    const { value } = drawn(before, was, name, true)
    if (value === null || drawn(after, is, name, true).value === value) continue
    if (checkDeclaration({ property: name, value })) continue
    found.push({ property: name, value })
    for (const [, inner] of value.matchAll(VAR_NAME)) {
      if (inner) named.add(inner)
    }
  }
  return found
}

/** The declarations with each shorthand ahead of the longhands it would reset, its name being the shorter. */
function shorthandsFirst(declarations: StyleDeclaration[]): StyleDeclaration[] {
  const rank = ({ property }: StyleDeclaration) =>
    property in FILED_UNDER || property === 'inset' ? 0 : property.length
  return declarations.toSorted((a, b) => rank(a) - rank(b))
}

/** The property names a style attribute states. */
function inlineNames(style: string): string[] {
  return style
    .split(';')
    .map((part) => part.split(':')[0]?.trim().toLowerCase() ?? '')
    .filter((name) => name !== '')
}

/** Whether writing `property` after the element's own style would undo part of it. */
function clashes(property: string, own: readonly string[]): boolean {
  return own.some(
    (name) =>
      name === property ||
      name.startsWith(`${property}-`) ||
      isLonghandOf(property, name),
  )
}

/** Whether what an element inherits shows, which an empty box or a picture gives no sign of. */
function showsInherited(element: StyledElement): boolean {
  return (
    element.name === 'svg' ||
    isComponentName(element.name) ||
    element.children.some((child) =>
      'attribs' in child
        ? showsInherited(child)
        : child.type === 'text' && child.data.trim() !== '',
    )
  )
}

function countUnder(element: StyledElement): number {
  return element.children.reduce(
    (count, child) =>
      'attribs' in child && child.name !== 'template'
        ? count + 1 + countUnder(child)
        : 'attribs' in child
          ? count + 1
          : count,
    0,
  )
}
