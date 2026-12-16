import type { DefaultTreeAdapterTypes } from 'parse5'

import { buildCascade, type Cascade } from '@/server/checks/cascade'
import type { FrameSource, Sheet } from '@/server/checks/frame-source'
import { boxesTag, readMain } from '@/server/components/mains'
import { isComponentName } from '@/shared/components'
import { LOCKED_ATTRIBUTE, UNRENDERED_TAGS } from '@/shared/element-marks'
import { mirrorsOf } from '@/shared/frame-bridge/live-element'
import { stepAttributes, stepOf } from '@/shared/present-steps'
import type { Layout, TreeElement } from '@/shared/records/elements'

import { type Element, hasTag, parseFrame } from './address'
import { type EditRefused, refuse } from './apply'
import type { PlaceFacts } from './place'

/** How long a text-only element's text may run as its name. */
const NAME_LENGTH = 40

/** What the layout read takes from the cascade, with the shorthand that sets the direction. */
export const LAYOUT_PROPERTIES: ReadonlySet<string> = new Set([
  'display',
  'flex-direction',
  'flex-flow',
])

const ROUND_PROPERTIES: ReadonlySet<string> = new Set(['border-radius'])

/** What a placement reads: where an element is anchored, which axes a rule sizes, and whether one hides it or gives a copy a box. */
const PLACE_PROPERTIES: ReadonlySet<string> = new Set([
  'position',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'transform',
  'translate',
  'scale',
  'display',
])

/**
 * A frame's elements under `body` by `edit` index, leaving out what renders
 * nothing while counting it, refused where the browser builds an unstated
 * element, since every later index would name another.
 */
export function elementTree(
  source: string,
  layouts: readonly Layout[] = [],
  rounds: readonly boolean[] = [],
  facts: readonly PlaceFacts[] = [],
  hidden: readonly boolean[] = [],
): TreeElement[] | EditRefused {
  const tree = parseFrame(source)
  if (tree.unstated) {
    return refuse(
      'address-mismatch',
      `the browser builds a <${tree.unstated.tagName}> the file does not state, so indices after it disagree`,
    )
  }
  const index = new Map(tree.elements.map((element, at) => [element, at]))
  const body = tree.elements.find((element) => element.tagName === 'body')
  const listed: TreeElement[] = []
  // Elements arrive parents first, so one whose parent is not listed sits outside `body`.
  const inBody = new Set<Element>()
  for (const [at, element] of tree.elements.entries()) {
    const parent = element.parentNode
    if (!body || !parent || !hasTag(parent)) continue
    if (parent !== body && !inBody.has(parent)) continue
    if (UNRENDERED_TAGS.has(element.tagName)) continue
    inBody.add(element)
    const next = nextElement(element)
    const step = stepOf(
      element.tagName,
      stepAttributes((name) => attribute(element, name)),
    )
    const unlistedNext =
      next && UNRENDERED_TAGS.has(next.tagName) ? index.get(next) : undefined
    listed.push({
      index: at,
      parent: parent === body ? null : (index.get(parent) ?? null),
      tag: element.tagName,
      name: elementName(element),
      ...(statedName(element) ? { named: true as const } : {}),
      // A placed Text opens as an empty paragraph, which reads as text before its first word.
      textOnly:
        ownText(element) !== null ||
        (element.tagName === 'p' && isEmpty(element)),
      layout: layouts[at] ?? 'block',
      round: (rounds[at] ?? false) && isEmpty(element),
      placed: isPlaced(facts[at]),
      ...(hidden[at] ? { hidden: true } : {}),
      ...(attribute(element, LOCKED_ATTRIBUTE) === undefined
        ? {}
        : { locked: true }),
      ...(step ? { step } : {}),
      ...(unlistedNext === undefined ? {} : { unlistedNext }),
    })
  }
  return listed
}

/**
 * Every element's layout from the static cascade, so a culled frame answers,
 * every media query applying.
 */
export function elementLayouts(source: FrameSource, tokens: Sheet[]): Layout[] {
  const cascade = buildCascade(source, tokens, {
    properties: LAYOUT_PROPERTIES,
  })
  return source.elements.map((element) => layoutOf(cascade, element))
}

/**
 * Whether each element's corners round by half its size or more, read from
 * the same static cascade by the edit index, as a placed ellipse sets them.
 */
export function elementRounds(source: FrameSource, tokens: Sheet[]): boolean[] {
  const cascade = buildCascade(source, tokens, {
    properties: ROUND_PROPERTIES,
  })
  return source.elements.map((element) => {
    const radius = cascade.specified(element, 'border-radius')?.value.trim()
    const percent = radius?.match(/^(\d+(?:\.\d+)?)%$/)?.[1]
    return percent !== undefined && Number(percent) >= 50
  })
}

/**
 * Each element's `position` and rule sizing, for a placement, missing a sheet
 * a load cannot read, so a parent it positions reads static.
 */
export function elementPlaceFacts(
  source: FrameSource,
  tokens: Sheet[],
): PlaceFacts[] {
  const cascade = buildCascade(source, tokens, {
    properties: PLACE_PROPERTIES,
  })
  const own = (element: FrameSource['elements'][number], property: string) => {
    const specified = cascade.specified(element, property)
    return specified && !specified.userAgent ? specified.value : null
  }
  const mains = new Map<string, FrameSource | null>()
  /** Whether a copy's tag draws a box with no placement, by the frame's own rule or its main's. */
  const boxed = (element: FrameSource['elements'][number]): boolean => {
    const { name } = element
    if (!isComponentName(name)) return false
    const ruled = own(element, 'display')?.trim().toLowerCase()
    if (ruled !== undefined && !/^(?:none|contents)\b/.test(ruled)) return true
    let main = mains.get(name)
    if (main === undefined) {
      main = readMain(source.root, source.project, name)
      mains.set(name, main)
    }
    return main === null || boxesTag(main, element)
  }
  return source.elements.map((element) => ({
    position: own(element, 'position'),
    width: own(element, 'width') !== null,
    height: own(element, 'height') !== null,
    ...countedOf(own(element, 'width'), own(element, 'height')),
    ...limitedOf((property) => own(element, property)),
    ...shiftOf(own(element, 'transform'), own(element, 'translate')),
    ...flipOf(own(element, 'scale'), own(element, 'transform')),
    ...(/^\s*none\b/i.test(own(element, 'display') ?? '')
      ? { undrawn: true as const }
      : {}),
    ...(boxed(element) ? { boxed: true as const } : {}),
  }))
}

/** The sizes an author rule counts from the parent, left out where neither axis does. */
function countedOf(
  width: string | null,
  height: string | null,
): Pick<PlaceFacts, 'counted'> {
  const counts = (value: string | null): value is string =>
    value !== null && (value.trim() === 'auto' || value.includes('%'))
  if (!counts(width) && !counts(height)) return {}
  return {
    counted: {
      ...(counts(width) ? { width: width.trim() } : {}),
      ...(counts(height) ? { height: height.trim() } : {}),
    },
  }
}

/** The axes a percentage limit can cut, left out where none does. */
function limitedOf(
  own: (property: string) => string | null,
): Pick<PlaceFacts, 'limited'> {
  const limit = (axis: 'width' | 'height') => {
    const held = [own(`max-${axis}`), own(`min-${axis}`)].find((value) =>
      value?.includes('%'),
    )
    return held ? { [axis]: held.trim() } : {}
  }
  const limited = { ...limit('width'), ...limit('height') }
  return Object.keys(limited).length > 0 ? { limited } : {}
}

/** The shifts an author rule sets, each left out where none does. */
function shiftOf(
  transform: string | null,
  translate: string | null,
): Pick<PlaceFacts, 'transform' | 'translate'> {
  return {
    ...(transform === null ? {} : { transform }),
    ...(translate === null ? {} : { translate }),
  }
}

/** The scale an author rule sets and the axes the element's flips mirror, each left out where there is none. */
function flipOf(
  scale: string | null,
  transform: string | null,
): Pick<PlaceFacts, 'scale' | 'mirrors'> {
  const mirrors = mirrorsOf(scale ?? '', transform ?? '')
  return {
    ...(scale === null ? {} : { scale }),
    ...(mirrors.x || mirrors.y ? { mirrors } : {}),
  }
}

export function isPlaced(facts: PlaceFacts | undefined): boolean {
  const position = facts?.position?.trim().toLowerCase()
  return position === 'absolute' || position === 'fixed'
}

/** One element's layout off a cascade that reads `LAYOUT_PROPERTIES`. */
export function layoutOf(
  cascade: Cascade,
  element: FrameSource['elements'][number],
): Layout {
  const display = words(cascade.specified(element, 'display')?.value)
  if (display.includes('grid') || display.includes('inline-grid')) {
    return 'grid'
  }
  if (!display.includes('flex') && !display.includes('inline-flex')) {
    return 'block'
  }
  // `flex-flow` resets the direction to `row` when it names none.
  const direction = words(cascade.specified(element, 'flex-direction')?.value)
  return direction.some((word) => word.startsWith('column')) ? 'column' : 'row'
}

function words(value: string | undefined): string[] {
  return value?.trim().toLowerCase().split(/\s+/) ?? []
}

/**
 * An element's name, never its `id` or `aria-label`, which already mean
 * something to the frame's CSS, scripts, and readers.
 */
export function elementName(element: Element): string {
  const named = statedName(element)
  if (named) return named
  const text = ownText(element)
  if (text !== null) return text.slice(0, NAME_LENGTH)
  const alt = element.tagName === 'img' ? attribute(element, 'alt')?.trim() : ''
  return alt || element.tagName
}

/** An element's `data-name`, null when it states none or a blank one. */
export function statedName(element: Element): string | null {
  return attribute(element, 'data-name')?.trim() || null
}

/** The whitespace-collapsed text of an element holding text alone, else null. */
export function ownText(element: Element): string | null {
  const texts = element.childNodes.filter(isText)
  if (texts.length === 0 || texts.length !== element.childNodes.length) {
    return null
  }
  const text = texts
    .map((node) => node.value)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return text === '' ? null : text
}

/** True when the element holds no element and no text past whitespace. */
function isEmpty(element: Element): boolean {
  return element.childNodes.every(
    (node) => isText(node) && node.value.trim() === '',
  )
}

function nextElement(element: Element): Element | undefined {
  const siblings = element.parentNode?.childNodes ?? []
  return siblings.slice(siblings.indexOf(element) + 1).find(hasTag)
}

function isText(
  node: DefaultTreeAdapterTypes.ChildNode,
): node is DefaultTreeAdapterTypes.TextNode {
  return node.nodeName === '#text'
}

function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value
}
