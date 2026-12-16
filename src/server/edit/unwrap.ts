import { isComponentName } from '@/shared/components'

import { type Element, hasTag, parseFrame } from './address'
import { type EditRefused, refuse } from './apply'
import { type ElementSpan, spanText } from './element-span'
import { isPlaced } from './elements'
import { keepReading, UPRIGHT } from './mirror'
import { placeElement, type PlaceFacts, type Spot } from './place'

/** Where one child of the container stands once it is gone, by its index in the source. */
export interface ChildPlace extends Spot {
  readonly index: number
}

/** The places a removal writes, with the facts of the file it left, whose rules may no longer reach a child. */
export interface Placing {
  readonly places: readonly ChildPlace[]
  readonly factsOf: (html: string) => readonly PlaceFacts[]
}

export type Unwrapped =
  | {
      readonly ok: true
      readonly html: string
      /** Each former child's index as written, in file order. */
      readonly children: readonly number[]
      /** The parent's whole element on both sides, which one undo puts back. */
      readonly span: ElementSpan
      /** Where each index of the source now sits, null for the container. */
      readonly remap: (index: number) => number | null
    }
  | EditRefused

/** The wrappers a container cannot be, since the document needs them. */
const ROOTS = new Set(['html', 'head', 'body'])

/** Elements whose content keeps its white space as written. */
const VERBATIM = new Set([
  'pre',
  'textarea',
  'listing',
  'plaintext',
  'script',
  'style',
])

type Node = Element['childNodes'][number]

/**
 * The offsets a dedent leaves alone under `element`: each text run holding
 * more than white space, and the whole content of an element keeping its own.
 */
function keptRanges(element: Element): [number, number][] {
  const ranges: [number, number][] = []
  const walk = (node: Node) => {
    if (hasTag(node)) {
      const at = node.sourceCodeLocation
      if (VERBATIM.has(node.tagName) && at?.startTag && at.endTag) {
        ranges.push([at.startTag.endOffset, at.endTag.startOffset])
        return
      }
      node.childNodes.forEach(walk)
    } else if (
      node.nodeName === '#text' &&
      'value' in node &&
      String(node.value).trim() !== '' &&
      node.sourceCodeLocation
    ) {
      ranges.push([
        node.sourceCodeLocation.startOffset,
        node.sourceCodeLocation.endOffset,
      ])
    }
  }
  element.childNodes.forEach(walk)
  return ranges
}

function children(element: Element): Element[] {
  return element.childNodes.filter(hasTag)
}

function insideCopy(element: Element): boolean {
  for (let at: Element | null = element; at;) {
    if (isComponentName(at.tagName)) return true
    const parent: Element['parentNode'] = at.parentNode
    at = parent && hasTag(parent) ? parent : null
  }
  return false
}

/** The whitespace a line opens on, before the bytes at `offset`. */
function indentBefore(source: string, offset: number): string | null {
  return /\n([ \t]*)$/.exec(source.slice(0, offset))?.[1] ?? null
}

/**
 * Writes each child's place over the source the removal left. A length the
 * container's limit cut takes the size it drew, as one it counted does.
 */
function withPlaces(
  source: string,
  parent: number,
  { places, factsOf }: Placing,
  remap: (index: number) => number,
): { readonly ok: true; readonly html: string } | EditRefused {
  // The places count from what the container's own did, so a parent anchoring nothing is left so.
  const facts = factsOf(source).map((each, at) =>
    at === parent && !isAnchor(each)
      ? { ...each, position: 'relative' }
      : { ...each, counted: { ...each.limited, ...each.counted } },
  )
  let html = source
  for (const { index, ...spot } of places) {
    const placed = placeElement(html, remap(index), spot, facts)
    if (!placed.ok) return placed
    html = placed.html
  }
  return { ok: true, html }
}

function isAnchor({ position }: PlaceFacts): boolean {
  return !['', 'static'].includes(position?.trim().toLowerCase() ?? '')
}

/**
 * Puts a container's children in its place in order and drops it with its own
 * styles, the inverse of a wrap, each one `placing` names standing where it
 * says and each text drawn as it was without a flip. Refuses `verify-failed` unless only the parent's contents changed.
 */
export function unwrapElement(
  source: string,
  index: number,
  facts: readonly PlaceFacts[] = [],
  placing?: Placing,
): Unwrapped {
  const tree = parseFrame(source)
  const container = Number.isInteger(index) ? tree.elements[index] : undefined
  const parent = container?.parentNode
  const location = container?.sourceCodeLocation
  if (
    !container ||
    !parent ||
    !hasTag(parent) ||
    ROOTS.has(container.tagName) ||
    !location?.startTag ||
    !location.endTag ||
    children(container).length === 0
  ) {
    return refuse(
      'invalid-address',
      'remove container takes a stated element holding other elements',
    )
  }
  if (insideCopy(container)) {
    return refuse(
      'invalid-container',
      'a component copy stays closed to hand edits, so nothing was written',
    )
  }
  if (
    container.childNodes.some(
      (node) =>
        node.nodeName === '#text' &&
        'value' in node &&
        String(node.value).trim() !== '',
    )
  ) {
    return refuse(
      'invalid-container',
      `the <${container.tagName}> holds text of its own, which would land loose, so nothing was written`,
    )
  }
  const places = placing?.places ?? []
  const held = children(container).map((child) => tree.elements.indexOf(child))
  if (places.some((place) => !held.includes(place.index))) {
    return refuse(
      'invalid-address',
      'a removal places children of the container alone',
    )
  }
  const own = facts[index]
  const positioned = own !== undefined && isAnchor(own)
  if (
    positioned &&
    held.some(
      (child) =>
        isPlaced(facts[child]) && !places.some(({ index }) => index === child),
    )
  ) {
    return refuse(
      'invalid-container',
      `the <${container.tagName}> holds a placed element whose place counts from it, so nothing was written`,
    )
  }
  const stated = parent.sourceCodeLocation
  if (parent.tagName === 'html' || !stated?.startTag) {
    return refuse(
      'invalid-container',
      `the <${parent.tagName}> holding it is not stated in the file, so nothing was written`,
    )
  }
  const parentIndex = tree.elements.indexOf(parent)

  const from = location.startTag.endOffset
  // A child drawn on its own line steps back to the container's indent.
  const outer = indentBefore(source, location.startOffset)
  const first = children(container)[0]?.sourceCodeLocation
  const nested = first ? indentBefore(source, first.startOffset) : null
  const step =
    outer !== null && nested !== null && nested.startsWith(outer)
      ? nested.length - outer.length
      : 0
  const kept = keptRanges(container)
  const lifted = source
    .slice(from, location.endTag.startOffset)
    .replace(new RegExp(`\\n[ \\t]{${step}}`, 'g'), (run, offset: number) =>
      step === 0 ||
      kept.some(([start, end]) => from + offset >= start && from + offset < end)
        ? run
        : '\n',
    )
    .trim()
  const html =
    source.slice(0, location.startOffset) +
    lifted +
    source.slice(location.endOffset)

  const remap = (old: number): number | null =>
    old < index ? old : old === index ? null : old - 1
  const written = parseFrame(html)
  const standing = written.elements[parentIndex]
  const end = stated.endOffset
  const unchanged =
    written.elements.length === tree.elements.length - 1 &&
    standing?.tagName === parent.tagName &&
    html.slice(0, stated.startTag.endOffset) ===
      source.slice(0, stated.startTag.endOffset) &&
    html.slice(html.length - (source.length - end)) === source.slice(end)
  if (!unchanged) {
    return refuse(
      'verify-failed',
      'removing the container would change more than its parent’s contents, so nothing was written',
    )
  }
  const placed = placing
    ? withPlaces(html, parentIndex, placing, (old) => remap(old) ?? index)
    : { ok: true as const, html }
  if (!placed.ok) return placed
  let settled = placed.html
  const mirrors = facts[index]?.mirrors
  for (const child of mirrors ? held : []) {
    const read = keepReading(
      settled,
      remap(child) ?? index,
      mirrors ?? UPRIGHT,
      UPRIGHT,
      facts[child],
    )
    if (!read.ok) return read
    settled = read.html
  }
  const after = parseFrame(settled).elements[parentIndex] ?? parent
  return {
    ok: true,
    html: settled,
    children: held.map((child) => remap(child) ?? index),
    span: {
      scope: 'element',
      index: parentIndex,
      count: written.elements.length,
      before: spanText(source, parent, 'element'),
      after: spanText(settled, after, 'element'),
    },
    remap,
  }
}
