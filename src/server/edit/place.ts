import { splitTopLevel } from '@/server/checks/cascade'
import { isComponentName } from '@/shared/components'
import { SHOWN_DISPLAY_ATTRIBUTE } from '@/shared/element-marks'
import type { Mirrored } from '@/shared/frame-bridge/live-element'
import type { Centered } from '@/shared/records/edit'

import { type Element, hasTag, parseFrame } from './address'
import {
  type AppliedEdit,
  applyEdit,
  type EditChange,
  type EditRefused,
  refuse,
  type StyleDeclaration,
} from './apply'
import { rawAttribute } from './attribute'
import type { ElementSpan } from './element-span'
import { isPlaced, ownText } from './elements'
import { declaredProperties, declaredValues } from './style'

/** Where a placed element sits, in CSS pixels against its containing block. */
export interface Spot {
  readonly left: number
  readonly top: number
  /** Its rendered size, written only on an axis no rule sizes, and on text alone only as `line` says. */
  readonly width?: number
  readonly height?: number
  /** For text alone, `nowrap` keeps one line on its line and `wrap` keeps wrapped lines at the rendered width. */
  readonly line?: SpotLine
  /** Writes the rendered size over a rule stating `auto` or a percentage too, which would count from its new containing block. */
  readonly pin?: boolean
}

/** How text alone keeps its lines once placed. */
export type SpotLine = 'nowrap' | 'wrap'

/** What the static cascade says about one element, by the edit index. */
export interface PlaceFacts {
  /** Its `position` as written, null when no author rule sets one. */
  readonly position: string | null
  readonly width: boolean
  readonly height: boolean
  /** The size of a rule on each axis that counts from the parent, as `auto` or a percentage written, absent for a length. */
  readonly counted?: { readonly width?: string; readonly height?: string }
  /** The percentage limit on each axis, which a removal alone reads, since a drag writing over a length would lose it back in flow. */
  readonly limited?: { readonly width?: string; readonly height?: string }
  /** Its `transform` and `translate` as written, absent when no author rule sets one. */
  readonly transform?: string
  readonly translate?: string
  /** Its `scale` as written, absent when no author rule sets one. */
  readonly scale?: string
  /** The axes its own flip mirrors what it holds on, absent for none. */
  readonly mirrors?: Mirrored
  /** True when its `display` as written is `none`. */
  readonly undrawn?: true
  /** True for a component copy whose tag draws a box with no placement, so it takes none from one. */
  readonly boxed?: true
}

/** A size a placement writes where no rule sets one, and back in flow may drop. */
export type PlacedSize = 'width' | 'height'

/**
 * Back in flow, what a placement froze on the parent and set on text, each
 * dropped only while the file still states it. Deprecated now that nothing
 * freezes, and removed once the board stops sending it.
 */
export interface Release {
  /** The parent sizes the placement wrote, as written, such as `274.77px`. */
  readonly parent?: { readonly width?: string; readonly height?: string }
  /** The text's `white-space` the placement wrote. */
  readonly line?: 'nowrap'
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
      /** What it wrote on the parent for the element's own sake, which a Text taken out unused takes back. */
      readonly centered?: Centered
    }
  | EditRefused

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

/** What a copy takes with a place, or loses with it, in its style and in the `display` a hide keeps aside. */
interface CopyBox {
  readonly declarations: readonly StyleDeclaration[]
  /** True when the tag's own `display` moves past `position`, where taking the box back reads a placement's. */
  readonly moved?: true
  /** A hidden copy's change, whose own `display` waits in an attribute for the show. */
  readonly kept?: EditChange
}

const UNTOUCHED: CopyBox = { declarations: [] }

const GIVEN_BOX = 'block'

/**
 * The `display: block` a copy's place needs, since `position` does nothing on
 * a tag drawing no box. A display someone wrote stays, and a hidden copy takes
 * the box where the show reads it.
 */
function boxGiven(
  source: string,
  element: Element,
  facts: PlaceFacts | undefined,
): CopyBox {
  if (!isComponentName(element.tagName) || facts?.boxed) return UNTOUCHED
  const kept = rawAttribute(source, element, SHOWN_DISPLAY_ATTRIBUTE)
  if (kept !== undefined) return UNTOUCHED
  const style = rawAttribute(source, element, 'style') ?? ''
  const stated = declaredValues(style, 'display').at(-1)?.toLowerCase()
  // A rule alone can hide it, which the box would beat, so its own none goes beside.
  const none = stated?.startsWith('none') ? stated : undefined
  if (none !== undefined || facts?.undrawn) {
    return {
      declarations: [{ property: 'display', value: none ?? 'none' }],
      moved: true,
      kept: {
        kind: 'attribute',
        name: SHOWN_DISPLAY_ATTRIBUTE,
        value: GIVEN_BOX,
      },
    }
  }
  if (stated !== undefined && stated !== 'contents') return UNTOUCHED
  return {
    declarations: [{ property: 'display', value: GIVEN_BOX }],
    moved: true,
  }
}

/**
 * The box a placement gave a copy, taken back with the width pinned on it,
 * which its tag ignores without one. A placement declares it after `position`,
 * so a block someone wrote ahead of it stays.
 */
function boxTaken(source: string, element: Element): CopyBox {
  if (!isComponentName(element.tagName)) return UNTOUCHED
  const width = { property: 'width', value: '' }
  if (
    rawAttribute(source, element, SHOWN_DISPLAY_ATTRIBUTE)?.toLowerCase() ===
    GIVEN_BOX
  ) {
    return {
      declarations: [width],
      kept: { kind: 'attribute', name: SHOWN_DISPLAY_ATTRIBUTE, remove: true },
    }
  }
  const style = rawAttribute(source, element, 'style') ?? ''
  const order = declaredProperties(style)
  return states(source, element, 'display', GIVEN_BOX) &&
    order.lastIndexOf('display') > order.indexOf('position')
    ? { declarations: [width, { property: 'display', value: '' }] }
    : UNTOUCHED
}

/** Whether taking a copy's box back already drops this size. */
function dropsAlready({ declarations }: CopyBox, axis: PlacedSize): boolean {
  return declarations.some(({ property }) => property === axis)
}

/** Writes an element's declarations with what its copy's box changes beside them, as one span of its start tag. */
function writeTag(
  source: string,
  index: number,
  declarations: readonly StyleDeclaration[],
  { moved, kept }: CopyBox,
): AppliedEdit {
  const before = moved
    ? applyEdit(
        source,
        { index },
        { kind: 'style', property: 'display', value: '' },
      )
    : undefined
  if (before && !before.ok) return before
  const styled = applyEdit(
    before?.html ?? source,
    { index },
    { kind: 'styles', declarations },
  )
  if (!styled.ok) return styled
  const last = kept ? applyEdit(styled.html, { index }, kept) : styled
  if (!last.ok) return last
  const first = before ?? styled
  return { ...last, span: { ...last.span, before: first.span.before } }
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
 * Places an element absolutely, or back in the flow, writing `position: static`
 * where only a rule places it. A static parent becomes relative and keeps its
 * sizes, refused when that would reanchor another absolute descendant.
 */
export function placeElement(
  source: string,
  index: number,
  spot: Spot | null,
  facts: readonly PlaceFacts[],
  drop: readonly PlacedSize[] = [],
  release: Release = {},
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
  let centered: Centered | undefined
  if (spot && !FRAME_ROOTS.has(parent.tagName)) {
    if (isStatic(factsOf(parent))) {
      const anchored = reanchored(parent, element, factsOf)
      if (anchored) {
        return refuse(
          'reanchors-descendant',
          `a positioned <${parent.tagName}> would move the <${anchored.tagName}> anchored above it, so nothing was written`,
        )
      }
      const anchor = { property: 'position', value: 'relative' } as const
      parentDeclarations.push(anchor)
      const style = rawAttribute(source, parent, 'style') ?? ''
      const was = declaredValues(style, 'position').at(-1)
      centered = {
        index: at.get(parent) ?? 0,
        declarations: [{ ...anchor, ...(was === undefined ? {} : { was }) }],
      }
    }
  }
  if (!spot && !FRAME_ROOTS.has(parent.tagName)) {
    // Back in flow, the parent hugs again on each axis the placement froze and nothing changed since.
    for (const axis of ['width', 'height'] as const) {
      const frozen = release.parent?.[axis]
      if (frozen !== undefined && states(source, parent, axis, frozen)) {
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
  const copy = isComponentName(element.tagName)
  // A copy's text fills its main's slot, whose own lines and height the main lays out.
  const text = !copy && ownText(element) !== null
  const pinned = (axis: PlacedSize) =>
    spot?.pin === true && own?.counted?.[axis] !== undefined
  // Text alone sizes itself, so only wrapped lines and a pinned percentage keep a width, and a copy's main sizes it but for one a spot names.
  const axes: readonly PlacedSize[] = copy
    ? ['width']
    : !text
      ? ['width', 'height']
      : spot?.line === 'wrap' ||
          (pinned('width') && own?.counted?.width !== 'auto')
        ? ['width']
        : []
  // A height is named for text alone only where the box it leaves held it.
  const tall: readonly PlacedSize[] =
    text && spot?.pin && spot.height !== undefined ? ['height'] : []
  const sized: PlacedSize[] = spot
    ? [...axes, ...tall].filter(
        (axis) =>
          spot[axis] !== undefined && (copy || !own?.[axis] || pinned(axis)),
      )
    : []
  const box = spot ? boxGiven(source, element, own) : boxTaken(source, element)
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
        ...box.declarations,
      ]
    : [
        { property: 'position', value: inFlow(source, element, own) },
        { property: 'left', value: '' },
        { property: 'top', value: '' },
        ...drop
          .filter((axis) => !dropsAlready(box, axis))
          .map((axis) => ({ property: axis, value: '' })),
        ...box.declarations,
        // Read off the file rather than a tab's memory, so the nowrap a placement wrote goes after a reload too.
        ...(text && states(source, element, 'white-space', 'nowrap')
          ? [{ property: 'white-space', value: '' }]
          : []),
      ]
  const written = writeTag(html, index, declarations, box)
  if (!written.ok) return written
  spans.push(written.span)
  return {
    ok: true,
    html: written.html,
    spans,
    sized,
    ...(centered ? { centered } : {}),
  }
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
  const element = parseFrame(source).elements[index]
  const box = element ? boxTaken(source, element) : UNTOUCHED
  return writeTag(
    source,
    index,
    [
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
      ...box.declarations,
    ],
    box,
  )
}
