import { isComponentName } from '@/shared/components'

import { type Element, hasTag, parseFrame } from './address'
import { type EditRefused, refuse } from './apply'
import { type ElementSpan, spanText } from './element-span'
import { isPlaced } from './elements'
import type { PlaceFacts } from './place'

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
 * Puts a container's children in its place in order and drops it with its own
 * styles, the inverse of a wrap, refusing `verify-failed` unless only the
 * parent's contents changed.
 */
export function unwrapElement(
  source: string,
  index: number,
  facts: readonly PlaceFacts[] = [],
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
  const positioned = !['', 'static'].includes(
    facts[index]?.position?.trim().toLowerCase() ?? '',
  )
  if (
    positioned &&
    children(container).some((child) =>
      isPlaced(facts[tree.elements.indexOf(child)]),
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
  const after = written.elements[parentIndex]
  const end = stated.endOffset
  const unchanged =
    written.elements.length === tree.elements.length - 1 &&
    after?.tagName === parent.tagName &&
    html.slice(0, stated.startTag.endOffset) ===
      source.slice(0, stated.startTag.endOffset) &&
    html.slice(html.length - (source.length - end)) === source.slice(end)
  if (!after || !unchanged) {
    return refuse(
      'verify-failed',
      'removing the container would change more than its parent’s contents, so nothing was written',
    )
  }
  return {
    ok: true,
    html,
    children: children(container).map(
      (child) => remap(tree.elements.indexOf(child)) ?? index,
    ),
    span: {
      scope: 'element',
      index: parentIndex,
      count: written.elements.length,
      before: spanText(source, parent, 'element'),
      after: spanText(html, after, 'element'),
    },
    remap,
  }
}
