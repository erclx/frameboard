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
import { type Placed, placeElement, standInFlow } from './place'

/** An element a move takes to another frame, and where it lands there out of the flow. */
export interface CrossingItem {
  readonly index: number
  readonly at?: {
    readonly left: number
    readonly top: number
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

export type Crossed =
  | {
      readonly ok: true
      readonly source: {
        readonly html: string
        /** The elements taken out, in the order taken out, last in the file first. */
        readonly spans: readonly InsertedSpan[]
        readonly remap: (index: number) => number | null
      }
      readonly target: {
        readonly html: string
        /** The elements written in, in the order taken out again. */
        readonly spans: readonly InsertedSpan[]
        /** The start tags a placement wrote on elements already there. */
        readonly tags: readonly ElementSpan[]
        /** Each element's index in `html`, in file order. */
        readonly indexes: readonly number[]
        /** Whether a moved model brought the viewer's script with it. */
        readonly scripted: boolean
        readonly remap: (index: number) => number
      }
    }
  | EditRefused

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
  const { elements } = parseFrame(source)
  const before = plainLook(frames.source)
  const landings: Landing[] = []
  for (const index of indexes) {
    const read = unlockedMarkup(source, index)
    if (!read.ok) return read
    const spot = named.get(index)?.at
    const pin = (html: string, landed: number) =>
      pinned(html, landed, before, index, frames.target(html))
    const inFlow: Landing = {
      markup: read.markup,
      placement: gap,
      finish: (html, landed) => {
        const kept = pin(html, landed)
        if (!kept.ok) return kept
        const stood = standInFlow(
          kept.html,
          landed,
          elementPlaceFacts(frames.target(kept.html), frames.sheets),
        )
        return stood.ok ? { ...stood, spans: [], sized: [] } : stood
      },
    }
    landings.push(
      spot
        ? {
            markup: read.markup,
            // Last in its parent, so it stacks over what is already there.
            placement: { parent: gap.parent, before: null },
            finish: (html, landed) => {
              const kept = pin(html, landed)
              if (!kept.ok) return kept
              return placeElement(
                kept.html,
                landed,
                { left: spot.left, top: spot.top },
                elementPlaceFacts(frames.target(kept.html), frames.sheets),
              )
            },
            ...(spot.orFlow ? { otherwise: inFlow } : {}),
          }
        : inFlow,
    )
  }

  let left = source
  const spans: InsertedSpan[] = []
  for (const index of indexes.toReversed()) {
    const taken = takeElement(left, index)
    if (!taken.ok) return taken
    left = taken.html
    spans.push(taken.span)
  }

  const models = indexes.some((index) => {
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
    source: { html: left, spans, remap: withoutThem(source, indexes) },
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

/** A value the element draws by rule or from an ancestor, and the property that states it, null for one its own style states. */
function drawn(
  { cascade }: PlainLook,
  element: StyledElement,
  property: string,
  inherits: boolean,
): StyleDeclaration | null {
  const own = cascade.specified(element, FILED_UNDER[property] ?? property)
  const stated = (found: NonNullable<typeof own>): StyleDeclaration | null => {
    const name = found.shorthand
      ? Object.keys(FILED_UNDER).find(
          (shorthand) => FILED_UNDER[shorthand] === FILED_UNDER[property],
        )
      : property
    // A shorthand's value belongs to it alone, never to a longhand it set.
    return name === property
      ? { property, value: found.value.replace(/\s+/g, ' ').trim() }
      : null
  }
  if (own && own.element === element) return own.rule ? stated(own) : null
  if (!inherits) return null
  for (
    let above = element.parent;
    above && 'attribs' in above;
    above = above.parent
  ) {
    const found = cascade.specified(above, property)
    if (found && found.element === above && !found.userAgent) {
      return RELATIVE.test(found.value) ? null : stated(found)
    }
  }
  return null
}

const VAR_NAME = /var\(\s*(--[\w-]+)/g

/**
 * The element landed at `index` of `html` with what its old frame's own sheets
 * gave it and everything inside it written as its own style, wherever the new
 * frame's sheets would draw it otherwise.
 */
function pinned(
  html: string,
  index: number,
  before: PlainLook,
  from: number,
  target: FrameSource,
): Placed {
  const after = plainLook(target, before.properties)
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
    const declarations: StyleDeclaration[] = []
    for (const property of before.properties) {
      if (property.startsWith('--') || clashes(property, own)) continue
      // An empty box's border still draws in the color it inherits.
      const inherits =
        offset === 0 &&
        INHERITED.has(property) &&
        (worded || property === 'color')
      const value = drawn(before, was, property, inherits)
      if (!value || checkDeclaration(value)) continue
      if (drawn(after, is, property, inherits)?.value === value.value) continue
      declarations.push(value)
      for (const [, name] of value.value.matchAll(VAR_NAME)) {
        if (name) named.add(name)
      }
    }
    // A shorthand goes ahead of the longhands it would reset.
    pins.push(
      declarations.toSorted(
        (a, b) =>
          Number(b.property in FILED_UNDER) - Number(a.property in FILED_UNDER),
      ),
    )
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
    const value = drawn(before, was, name, true)
    if (!value || checkDeclaration(value)) continue
    if (drawn(after, is, name, true)?.value === value.value) continue
    found.push(value)
    for (const [, inner] of value.value.matchAll(VAR_NAME)) {
      if (inner) named.add(inner)
    }
  }
  return found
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
      (property.startsWith(`${name}-`) && !property.endsWith('radius')),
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
