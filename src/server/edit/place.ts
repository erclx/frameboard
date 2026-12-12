import { splitTopLevel } from '@/server/checks/cascade'

import { type Element, hasTag, parseFrame } from './address'
import {
  applyEdit,
  type EditRefused,
  refuse,
  type StyleDeclaration,
} from './apply'
import { rawAttribute } from './attribute'
import type { ElementSpan } from './element-span'
import { isPlaced, ownText } from './elements'
import { declaredValues } from './style'

/** Where a placed element sits, in CSS pixels against its containing block. */
export interface Spot {
  readonly left: number
  readonly top: number
  /** Its rendered size, written only on an axis no rule sizes, and on text alone only as `line` says. */
  readonly width?: number
  readonly height?: number
  /** For text alone, `nowrap` keeps one line on its line and `wrap` keeps wrapped lines at the rendered width. */
  readonly line?: SpotLine
}

/** How text alone keeps its lines once placed. */
export type SpotLine = 'nowrap' | 'wrap'

/** What the static cascade says about one element, by the edit index. */
export interface PlaceFacts {
  /** Its `position` as written, null when no author rule sets one. */
  readonly position: string | null
  readonly width: boolean
  readonly height: boolean
  /** Its `transform` and `translate` as written, absent when no author rule sets one. */
  readonly transform?: string
  readonly translate?: string
}

/** A size a placement writes where no rule sets one, and back in flow may drop. */
export type PlacedSize = 'width' | 'height'

/**
 * Back in flow, what a placement froze on the parent and set on text, each
 * dropped only while the file still states it. Deprecated for `Hug` and the
 * file's own `nowrap`, and removed once the board stops sending it.
 */
export interface Release {
  /** The parent sizes the placement wrote, as written, such as `274.77px`. */
  readonly parent?: { readonly width?: string; readonly height?: string }
  /** The text's `white-space` the placement wrote. */
  readonly line?: 'nowrap'
}

/**
 * Back in flow, the parent's size on each axis with its own size on that axis
 * dropped and the element in the flow, measured in the frame.
 */
export interface Hug {
  readonly width?: number
  readonly height?: number
}

/** Whether `element`'s own style states `value` as the last `property`. */
function states(
  source: string,
  element: Element,
  property: string,
  value: string,
): boolean {
  const style = rawAttribute(source, element, 'style') ?? ''
  return declaredValues(style, property).at(-1)?.trim() === value
}

export type Placed =
  | {
      readonly ok: true
      readonly html: string
      /** The parent's start tag first when it was written, then the element's. */
      readonly spans: readonly ElementSpan[]
      /** The sizes a placement wrote, so back in flow can name them to drop. */
      readonly sized: readonly PlacedSize[]
    }
  | EditRefused

/** Whether `element`'s own style sizes `axis` at a px length within half a pixel of `size`. */
function statesAbout(
  source: string,
  element: Element,
  axis: PlacedSize,
  size: number,
): boolean {
  const style = rawAttribute(source, element, 'style') ?? ''
  const stated = /^(-?[\d.]+)px$/i.exec(
    declaredValues(style, axis).at(-1)?.trim() ?? '',
  )
  return stated !== null && Math.abs(Number(stated[1]) - size) <= 0.5
}

/** The wrappers whose static position anchors a child to the frame itself. */
const FRAME_ROOTS = new Set(['html', 'body'])

function isStatic(facts: PlaceFacts | undefined): boolean {
  const position = facts?.position?.trim().toLowerCase()
  return position === undefined || position === 'static'
}

function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`
}

/**
 * The `position` back in flow writes: none where the style attribute states
 * one, so a rule's own value shows again, and `static` where only a rule
 * places the element.
 */
function inFlow(
  source: string,
  element: Element,
  facts: PlaceFacts | undefined,
): string {
  const style = rawAttribute(source, element, 'style') ?? ''
  if (declaredValues(style, 'position').length > 0) return ''
  return isPlaced(facts) ? 'static' : ''
}

/** Whether `element` is anchored above `parent`, with nothing positioned between. */
function anchorsAbove(
  element: Element,
  parent: Element,
  facts: (element: Element) => PlaceFacts | undefined,
): boolean {
  const position = facts(element)?.position?.trim().toLowerCase()
  if (position !== 'absolute') return false
  for (
    let node = element.parentNode;
    node && hasTag(node) && node !== parent;
    node = node.parentNode
  ) {
    if (!isStatic(facts(node))) return false
  }
  return true
}

/** The first element under `parent`, outside `skip`'s subtree, a relative parent would re-anchor. */
function reanchored(
  parent: Element,
  skip: Element,
  facts: (element: Element) => PlaceFacts | undefined,
): Element | undefined {
  const walk = (node: Element): Element | undefined => {
    for (const child of node.childNodes) {
      if (!hasTag(child) || child === skip) continue
      if (anchorsAbove(child, parent, facts)) return child
      const found = walk(child)
      if (found) return found
    }
    return undefined
  }
  return walk(parent)
}

/**
 * Places an element absolutely, or back in the flow, where a parent axis sized
 * at what `hug` measured hugs again. A static parent becomes relative, refused
 * when that would reanchor another absolute descendant.
 */
export function placeElement(
  source: string,
  index: number,
  spot: Spot | null,
  facts: readonly PlaceFacts[],
  drop: readonly PlacedSize[] = [],
  release: Release = {},
  hug: Hug = {},
): Placed {
  const tree = parseFrame(source)
  const at = new Map(tree.elements.map((element, i) => [element, i]))
  const factsOf = (element: Element) => {
    const i = at.get(element)
    return i === undefined ? undefined : facts[i]
  }
  const element = Number.isInteger(index) ? tree.elements[index] : undefined
  const parent = element?.parentNode
  if (!element || !parent || !hasTag(parent)) {
    return refuse(
      'invalid-address',
      `the frame holds no element ${index} with a parent to place in`,
    )
  }

  const spans: ElementSpan[] = []
  let html = source
  const parentDeclarations: StyleDeclaration[] = []
  if (spot && !FRAME_ROOTS.has(parent.tagName)) {
    if (isStatic(factsOf(parent))) {
      const anchored = reanchored(parent, element, factsOf)
      if (anchored) {
        return refuse(
          'reanchors-descendant',
          `a positioned <${parent.tagName}> would move the <${anchored.tagName}> anchored above it, so nothing was written`,
        )
      }
      parentDeclarations.push({ property: 'position', value: 'relative' })
    }
  }
  if (!spot && !FRAME_ROOTS.has(parent.tagName)) {
    // A size the hug lays out at changes nothing once dropped, which is what an older placement froze.
    for (const axis of ['width', 'height'] as const) {
      const frozen = release.parent?.[axis]
      const size = hug[axis]
      if (
        (frozen !== undefined && states(source, parent, axis, frozen)) ||
        (size !== undefined && statesAbout(source, parent, axis, size))
      ) {
        parentDeclarations.push({ property: axis, value: '' })
      }
    }
  }
  if (parentDeclarations.length > 0) {
    const written = applyEdit(
      html,
      { index: at.get(parent) ?? -1 },
      { kind: 'styles', declarations: parentDeclarations },
    )
    if (!written.ok) return written
    html = written.html
    spans.push(written.span)
  }

  const own = facts[index]
  const text = ownText(element) !== null
  // Text alone sizes itself, and a frozen flow width runs it past its frame, so only wrapped lines keep a width.
  const axes: readonly PlacedSize[] = !text
    ? ['width', 'height']
    : spot?.line === 'wrap'
      ? ['width']
      : []
  const sized: PlacedSize[] = spot
    ? axes.filter((axis) => spot[axis] !== undefined && !own?.[axis])
    : []
  const declarations: StyleDeclaration[] = spot
    ? [
        { property: 'position', value: 'absolute' },
        { property: 'left', value: px(spot.left) },
        { property: 'top', value: px(spot.top) },
        ...sized.map((axis) => ({
          property: axis,
          value: px(spot[axis] ?? 0),
        })),
        ...(text && spot.line === 'nowrap'
          ? [{ property: 'white-space', value: 'nowrap' }]
          : []),
      ]
    : [
        { property: 'position', value: inFlow(source, element, own) },
        { property: 'left', value: '' },
        { property: 'top', value: '' },
        ...drop.map((axis) => ({ property: axis, value: '' })),
        // Read off the file rather than a tab's memory, so the nowrap a placement wrote goes after a reload too.
        ...(text && states(source, element, 'white-space', 'nowrap')
          ? [{ property: 'white-space', value: '' }]
          : []),
      ]
  const written = applyEdit(html, { index }, { kind: 'styles', declarations })
  if (!written.ok) return written
  spans.push(written.span)
  return { ok: true, html: written.html, spans, sized }
}

export type Stood = { readonly ok: true; readonly html: string } | EditRefused

/** A transform with the translations taken out, `none` when they were all it held. */
function withoutShift(transform: string): string {
  // One space after each function, since two may sit on lines or with none between.
  const spaced = transform.replace(/\s+/g, ' ').replace(/\)(?=[a-z])/gi, ') ')
  const kept = splitTopLevel(spaced, ' ')
    .filter((part) => !/^translate/i.test(part))
    .join(' ')
    .trim()
  return kept === '' ? 'none' : kept
}

/**
 * Stands a placed element in the flow of a frame it has to itself, where its
 * offsets, and the shift that centers it on them, would draw it outside a
 * hugging box. It stays positioned, so its own placed children stay put.
 */
export function standInFlow(
  source: string,
  index: number,
  facts: readonly PlaceFacts[],
): Stood {
  const own = facts[index]
  if (!isPlaced(own)) return { ok: true, html: source }
  const transform = own?.transform ?? 'none'
  return applyEdit(
    source,
    { index },
    {
      kind: 'styles',
      declarations: [
        { property: 'position', value: 'relative' },
        ...['left', 'top', 'right', 'bottom'].map((property) => ({
          property,
          value: '',
        })),
        // Beats the offsets a rule may place it at.
        { property: 'inset', value: 'auto' },
        ...(/translate/i.test(transform)
          ? [{ property: 'transform', value: withoutShift(transform) }]
          : []),
        ...(own?.translate && own.translate !== 'none'
          ? [{ property: 'translate', value: 'none' }]
          : []),
      ],
    },
  )
}
