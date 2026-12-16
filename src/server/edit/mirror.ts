import { isComponentName } from '@/shared/components'
import {
  type Mirrored,
  mirroredThrough,
  scaleOf,
} from '@/shared/frame-bridge/live-element'

import { type Element, hasTag, parseFrame } from './address'
import { applyEdit, type EditRefused } from './apply'
import { rawAttribute } from './attribute'
import type { PlaceFacts } from './place'
import { declaredValues } from './style'

/** Mirrored on neither axis. */
export const UPRIGHT: Mirrored = { x: false, y: false }

/** Elements that lay out as part of a line of words, so a text holding them alone is still text. */
const PHRASING = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'br',
  'cite',
  'code',
  'data',
  'del',
  'dfn',
  'em',
  'i',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
  'wbr',
])

/** Whether the element is words alone, or the empty paragraph a new Text opens as. */
function isWords(element: Element): boolean {
  if (isComponentName(element.tagName)) return false
  let worded = element.tagName === 'p' && element.childNodes.length === 0
  const reads = (node: Element): boolean =>
    node.childNodes.every((child) => {
      if (hasTag(child)) return PHRASING.has(child.tagName) && reads(child)
      if ('value' in child && child.value.trim() !== '') worded = true
      return true
    })
  return reads(element) && worded
}

/** The axes the page draws an element mirrored on by what holds it, every flip above it counted. */
export function mirrorsAbove(
  source: string,
  index: number,
  facts: readonly PlaceFacts[],
): Mirrored {
  const { elements } = parseFrame(source)
  const at = new Map(elements.map((element, i) => [element, i]))
  let mirrored = UPRIGHT
  for (
    let node = elements[index]?.parentNode;
    node && hasTag(node);
    node = node.parentNode
  ) {
    const flip = facts[at.get(node) ?? -1]?.mirrors
    if (flip) mirrored = mirroredThrough(flip, mirrored)
  }
  return mirrored
}

/**
 * The text at `index` written to read as it did under `was`, wherever it now
 * sits, or the source as it is for anything else. `factsOf` reads the sheets
 * of the frame it sits in.
 */
export function keptReading(
  source: string,
  index: number,
  was: Mirrored,
  factsOf: (html: string) => readonly PlaceFacts[],
): { readonly ok: true; readonly html: string } | EditRefused {
  const element = parseFrame(source).elements[index]
  // Most writes carry no text, and the facts are a whole read of the frame's sheets.
  if (!element || !isWords(element)) return { ok: true, html: source }
  const facts = factsOf(source)
  const now = mirrorsAbove(source, index, facts)
  return keepReading(source, index, was, now, facts[index])
}

/**
 * Keeps a text drawn as it was once what holds it changed the axes it is
 * mirrored on, by writing its own flip on each or dropping one that is no
 * longer needed. Anything but words draws as its new place does.
 */
export function keepReading(
  source: string,
  index: number,
  was: Mirrored,
  now: Mirrored,
  own: PlaceFacts | undefined,
): { readonly ok: true; readonly html: string } | EditRefused {
  const turned = mirroredThrough(was, now)
  const element = parseFrame(source).elements[index]
  if (!element || (!turned.x && !turned.y) || !isWords(element)) {
    return { ok: true, html: source }
  }
  const style = rawAttribute(source, element, 'style') ?? ''
  const stated = declaredValues(style, 'scale').at(-1)
  const scale = scaleOf((stated ?? own?.scale ?? '').trim())
  // A 3D scale has no flip of one axis to write over it.
  if (!scale) return { ok: true, html: source }
  const x = turned.x ? -scale.x : scale.x
  const y = turned.y ? -scale.y : scale.y
  // Dropped where the style states the only scale, and stated where a rule gives one to undo.
  const plain = x === 1 && y === 1 && stated !== undefined
  return applyEdit(
    source,
    { index },
    { kind: 'style', property: 'scale', value: plain ? '' : `${x} ${y}` },
  )
}
