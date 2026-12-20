import { SHOWN_DISPLAY_ATTRIBUTE } from '@/shared/element-marks'
import {
  elementAt,
  elementIndex,
  renderedHash,
} from '@/shared/frame-bridge/elements'
import {
  degreesOf,
  flowOf,
  type LiveElement,
  type LiveLayout,
  type Mirrored,
  mirrorsOf,
  type Placement,
  type Rotation,
  scaleOf,
  translates,
} from '@/shared/frame-bridge/live-element'
import type { FramePoint } from '@/shared/frame-bridge/messages'
import { stepAttributes } from '@/shared/present-steps'

import { drawnRect, isCopy, isGivenBox, standCopy } from './drawn-box'
import type { Handlers } from './handler'
import { cornerUnder, mirrorsIn, offsetsTo, paddingCorner } from './mirrored'

/** The `class` each element a script of the frame's has restyled held before, null for none. */
const statedClass = new WeakMap<Node, string | null>()

function holdStated(changes: MutationRecord[]): void {
  for (const { target, oldValue } of changes) {
    if (!statedClass.has(target)) statedClass.set(target, oldValue)
  }
}

const classChanges = new MutationObserver(holdStated)

/**
 * Holds each element's `class` as the file states it from the first change a
 * script makes to it, since the live attribute no longer says which is which.
 */
export function watchClasses(): void {
  classChanges.observe(document, {
    subtree: true,
    attributeFilter: ['class'],
    attributeOldValue: true,
  })
}

/** The classes the file gives an element, less any a script turned since. */
function statedClasses(element: Element): string[] {
  holdStated(classChanges.takeRecords())
  const stated = statedClass.has(element)
    ? statedClass.get(element)
    : element.getAttribute('class')
  return stated?.match(/[^\t\n\f\r ]+/g) ?? []
}

/** A computed px length to two places. */
export function hundredths(length: string): number {
  return Math.round(parseFloat(length) * 100) / 100
}

/** The flow `element` lays out and its parent lays it in, as the page computes them. */
export function readLayout(
  element: Element,
  style: CSSStyleDeclaration,
): LiveLayout {
  const parent = element.parentElement
  const above = parent ? getComputedStyle(parent) : null
  const node = element instanceof HTMLElement ? element : null
  const px = (length: string) => hundredths(length) || 0
  return {
    flow: flowOf(style.display, style.flexDirection),
    inline: style.display.startsWith('inline-'),
    direction: style.flexDirection,
    wrap: style.flexWrap,
    justify: style.justifyContent,
    alignItems: style.alignItems,
    ownJustify: !!node?.style.getPropertyValue('justify-content'),
    rowGap: style.rowGap === 'normal' ? 0 : px(style.rowGap),
    columnGap: style.columnGap === 'normal' ? 0 : px(style.columnGap),
    padding: {
      top: px(style.paddingTop),
      right: px(style.paddingRight),
      bottom: px(style.paddingBottom),
      left: px(style.paddingLeft),
    },
    parent: above ? flowOf(above.display, above.flexDirection) : 'block',
    parentAlignItems: above?.alignItems ?? 'normal',
    ...drawnSize(element, node, style),
  }
}

/** An element's laid out size, read off what it draws where its tag has no box of its own, as a copy's has none. */
function drawnSize(
  element: Element,
  node: HTMLElement | null,
  style: CSSStyleDeclaration,
): { width: number; height: number } {
  if (style.display !== 'contents' && !isGivenBox(element)) {
    return {
      width: Math.round(node?.offsetWidth ?? 0),
      height: Math.round(node?.offsetHeight ?? 0),
    }
  }
  const rect = drawnRect(element)
  return { width: Math.round(rect.width), height: Math.round(rect.height) }
}

function isUndrawn(element: Element): boolean {
  return getComputedStyle(element).display === 'none'
}

/** Whether the element or anything holding it has no box to read a place from. */
function sitsHidden(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (isUndrawn(node)) return true
  }
  return false
}

/**
 * Reads an element that draws nothing as it would once shown, its own hiding
 * taken off the way a show does and its marks put back as they were, so
 * nothing paints between.
 */
function readShown(element: Element): LiveElement {
  if (!isUndrawn(element)) return readLive(element)
  const marks = ['hidden', 'style'].map(
    (name) => [name, element.getAttribute(name)] as const,
  )
  takeHidingOff(element)
  const live = readLive(element)
  for (const [name, value] of marks) {
    if (value === null) element.removeAttribute(name)
    else element.setAttribute(name, value)
  }
  return live
}

/** Takes off `hidden`, then an inline none for the display a hide kept, then whatever rule still hides it. */
function takeHidingOff(element: Element): void {
  element.removeAttribute('hidden')
  if (!isUndrawn(element)) return
  if (!(element instanceof HTMLElement || element instanceof SVGElement)) return
  const { style } = element
  if (style.getPropertyValue('display') === 'none') {
    const kept = element.getAttribute(SHOWN_DISPLAY_ATTRIBUTE) ?? ''
    const value = kept.replace(/\s*!\s*important\s*$/i, '')
    style.removeProperty('display')
    style.setProperty('display', value, value === kept ? '' : 'important')
  }
  if (isUndrawn(element)) style.setProperty('display', 'revert', 'important')
}

/** The element as the page computes it, every value the inspector's sections read. */
export function readLive(element: Element): LiveElement {
  const style = getComputedStyle(element)
  const text = element.textContent ?? ''
  const sides = [
    style.borderTopWidth,
    style.borderRightWidth,
    style.borderBottomWidth,
    style.borderLeftWidth,
  ]
  return {
    opacity: Number(style.opacity),
    radius: Math.round(parseFloat(style.borderTopLeftRadius) || 0),
    fontFamily: style.fontFamily,
    fontSize: hundredths(style.fontSize),
    fontWeight: Number(style.fontWeight),
    lineHeight:
      style.lineHeight === 'normal' ? null : hundredths(style.lineHeight),
    letterSpacing:
      style.letterSpacing === 'normal' ? 0 : hundredths(style.letterSpacing),
    textAlign: alignOf(style.textAlign, style.direction),
    textDecorationLine: style.textDecorationLine,
    textTransform: style.textTransform,
    textWrapStyle: style.getPropertyValue('text-wrap-style') || 'auto',
    truncated:
      style.textOverflow === 'ellipsis' &&
      style.overflowX !== 'visible' &&
      style.getPropertyValue('text-wrap-mode') === 'nowrap',
    display: style.display,
    color: style.color,
    bordered: sides.some((width) => parseFloat(width) > 0),
    borderWidth: sides.every((width) => width === sides[0])
      ? hundredths(style.borderTopWidth)
      : null,
    holdsText: ownText(element) || emptyParagraph(element, text),
    textOnly:
      element.childElementCount === 0 &&
      (text.trim() !== '' || emptyParagraph(element, text)),
    text,
    ownBox: ownBox(element, style),
    keepsBreaks: style.whiteSpace !== 'normal' && style.whiteSpace !== 'nowrap',
    rotation: {
      degrees: degreesOf(style.rotate),
      scale: scaleOf(style.scale),
      own: beneathOwn(element),
      translated: translates(style.transform),
      transform: transformOf(element, style),
    },
    placement: {
      ...placementOf(element, style),
      placeable: !sitsHidden(element),
    },
    layout: readLayout(element, style),
    inline: inlinePaints(element),
    step: stepAttributes((name) => element.getAttribute(name)),
    classes: statedClasses(element),
  }
}

/** The tags that draw or hold a place with no text in them, whatever their style, text inside media being its fallback. */
const BOX_TAGS: ReadonlySet<string> = new Set([
  'td',
  'th',
  'button',
  'textarea',
  'select',
  'progress',
  'meter',
  'audio',
  'video',
  'canvas',
  'iframe',
  'object',
])

/** A computed color with no opacity, in the comma or the slash form. */
const CLEAR = /^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/

/** Whether `element` would still show with its text gone, by its tag, its fill, its border, its shadow, its outline, or a box it generates. */
function ownBox(element: Element, style: CSSStyleDeclaration): boolean {
  // A background clipped to the words goes with them.
  const isFilled =
    !style.backgroundClip.includes('text') &&
    (style.backgroundImage !== 'none' || !CLEAR.test(style.backgroundColor))
  const hasLine = [
    style.borderTopWidth,
    style.borderRightWidth,
    style.borderBottomWidth,
    style.borderLeftWidth,
    style.outlineStyle === 'none' ? '0px' : style.outlineWidth,
  ].some((width) => parseFloat(width) > 0)
  const isGenerating = ['::before', '::after'].some(
    (part) =>
      !['none', 'normal'].includes(getComputedStyle(element, part).content),
  )
  return (
    BOX_TAGS.has(element.localName) ||
    isCopy(element) ||
    isFilled ||
    hasLine ||
    isGenerating ||
    style.boxShadow !== 'none'
  )
}

/**
 * Whether a text node of `element`'s own holds a word, so a container whose
 * text sits in a child reads as holding none, as its type never shows.
 */
function ownText(element: Element): boolean {
  return Array.from(element.childNodes).some(
    (node) =>
      node.nodeType === Node.TEXT_NODE &&
      (node.textContent ?? '').trim() !== '',
  )
}

/**
 * Whether `element` is a paragraph holding nothing yet, which a placed Text
 * opens as, so it reads as text before its first word rather than as a box.
 */
function emptyParagraph(element: Element, text: string): boolean {
  return (
    element.localName === 'p' &&
    element.childElementCount === 0 &&
    text.trim() === ''
  )
}

/** What a copy's place writes beside its offsets, and how far past them its main draws, its style put back after. */
function copyStand(
  copy: HTMLElement,
  mirrored: Mirrored,
): FramePoint & { width: number | undefined } {
  const attribute = copy.getAttribute('style')
  const width = standCopy(copy, 'absolute')
  const tag = cornerUnder(copy.getBoundingClientRect(), mirrored)
  const drawn = cornerUnder(drawnRect(copy), mirrored)
  if (attribute === null) copy.removeAttribute('style')
  else copy.setAttribute('style', attribute)
  return { width, ...offsetsTo(drawn, tag, mirrored) }
}

function placementOf(element: Element, style: CSSStyleDeclaration): Placement {
  // A tag drawing no box sits in the flow whatever its position says.
  const free =
    (style.position === 'absolute' || style.position === 'fixed') &&
    style.display !== 'contents'
  const size = (length: string) => {
    const value = parseFloat(length)
    return Number.isNaN(value) ? null : Math.round(value)
  }
  const width = size(style.width)
  const height = size(style.height)
  const own = element instanceof HTMLElement ? element.style : null
  const inline = {
    width: own?.getPropertyValue('width') ?? '',
    height: own?.getPropertyValue('height') ?? '',
  }
  // A placed element's computed offsets are the ones it holds, unswung by a rotation.
  if (free && style.left.endsWith('px') && style.top.endsWith('px')) {
    return {
      free,
      left: Math.round(parseFloat(style.left)),
      top: Math.round(parseFloat(style.top)),
      width,
      height,
      inline,
      wordsLeft: null,
      lines: null,
      parentHeld: HELD_NONE,
    }
  }
  const parent = element.parentElement
  const anchors = (node: Element) => {
    const computed = getComputedStyle(node)
    return computed.position !== 'static' || computed.transform !== 'none'
  }
  let anchor: Element | null = null
  if (style.position !== 'fixed') {
    if (
      !free &&
      parent &&
      parent !== document.body &&
      parent !== document.documentElement
    ) {
      anchor = parent
    } else {
      for (let node = parent; node && !anchor; node = node.parentElement) {
        if (anchors(node)) anchor = node
      }
    }
  }
  const mirrored = mirrorsIn(parent)
  // The padding box an anchor's offsets count from, or the frame's own origin.
  const origin = anchor
    ? paddingCorner(anchor, mirrored)
    : style.position === 'fixed'
      ? { x: 0, y: 0 }
      : { x: -scrollX, y: -scrollY }
  const offset = offsetsTo(
    cornerUnder(drawnRect(element), mirrored),
    origin,
    mirrored,
  )
  const stand = isCopy(element) && !free ? copyStand(element, mirrored) : null
  if (stand) {
    return {
      free,
      left: Math.round(offset.x - stand.x),
      top: Math.round(offset.y - stand.y),
      width: stand.width ?? null,
      height: null,
      inline,
      wordsLeft: null,
      lines: null,
      parentHeld: HELD_NONE,
    }
  }
  const marginLeft = parseFloat(style.marginLeft) || 0
  const words = wordsSide(element, style, mirrored)
  return {
    free,
    left: Math.round(offset.x - marginLeft),
    top: Math.round(offset.y - (parseFloat(style.marginTop) || 0)),
    width,
    height,
    inline,
    wordsLeft:
      words === null
        ? null
        : Math.round(
            offsetsTo({ x: words, y: 0 }, origin, mirrored).x - marginLeft,
          ),
    lines: textAlone(element) ? linesOf(element) : null,
    parentHeld: free ? HELD_NONE : parentHeld(element),
  }
}

const HELD_NONE: Placement['parentHeld'] = { width: null, height: null }

/** Text alone as the server's `ownText` reads it, so a comment child keeps its box. */
export function textAlone(element: Element): boolean {
  return (
    element.childNodes.length > 0 &&
    [...element.childNodes].every((node) => node.nodeType === Node.TEXT_NODE) &&
    !!element.textContent?.trim()
  )
}

/** The line boxes the element's text renders on, counted by their distinct tops. */
export function linesOf(element: Element): number {
  const words = document.createRange()
  words.selectNodeContents(element)
  const tops = new Set(
    [...words.getClientRects()]
      .filter((rect) => rect.width > 0)
      .map((rect) => Math.round(rect.top)),
  )
  return tops.size
}

/**
 * The parent's CSS sizes the element holds in the flow, read with the
 * element taken out for one layout and its attribute put back as it was, so
 * nothing paints between. The frame's own `body` and `html` are never held.
 */
function parentHeld(element: Element): Placement['parentHeld'] {
  const parent = element.parentElement
  if (
    !(element instanceof HTMLElement) ||
    !parent ||
    parent === document.body ||
    parent === document.documentElement
  ) {
    return HELD_NONE
  }
  const sizes = () => {
    const computed = getComputedStyle(parent)
    return {
      width: parseFloat(computed.width),
      height: parseFloat(computed.height),
    }
  }
  const before = sizes()
  const attribute = element.getAttribute('style')
  element.style.setProperty('position', 'absolute', 'important')
  const after = sizes()
  if (attribute === null) element.removeAttribute('style')
  else element.setAttribute('style', attribute)
  const held = (axis: 'width' | 'height') =>
    Number.isFinite(before[axis]) && Math.abs(before[axis] - after[axis]) > 0.5
      ? Math.round(before[axis] * 100) / 100
      : null
  return { width: held('width'), height: held('height') }
}

/**
 * The side of the page a text-only box shrunk to its words would count its
 * `left` to, its right one in a mirrored parent, or null for anything else,
 * since a placement writes no width there.
 */
function wordsSide(
  element: Element,
  style: CSSStyleDeclaration,
  mirrored: Mirrored,
): number | null {
  if (!textAlone(element)) return null
  const words = document.createRange()
  words.selectNodeContents(element)
  const { left, right } = words.getBoundingClientRect()
  const inset = (side: 'Left' | 'Right') =>
    (parseFloat(style[`border${side}Width`]) || 0) +
    (parseFloat(style[`padding${side}`]) || 0)
  // Its own flip puts the far inset at its near side.
  const near = mirrorsOf(style.scale, style.transform).x ? 'Right' : 'Left'
  return mirrored.x ? right + inset(near) : left - inset(near)
}

/**
 * The `rotate` and `scale` a rule gives the element under its own `style`,
 * read with those declarations lifted off the live node and the attribute
 * put back as it was, so nothing paints between.
 */
function beneathOwn(element: Element): Rotation['own'] {
  const node = element instanceof HTMLElement ? element : null
  const rotate = !!node?.style.getPropertyValue('rotate')
  const scale = !!node?.style.getPropertyValue('scale')
  if (!node || (!rotate && !scale)) return {}
  const attribute = node.getAttribute('style')
  node.style.removeProperty('rotate')
  node.style.removeProperty('scale')
  const style = getComputedStyle(node)
  const own: Rotation['own'] = {
    ...(rotate ? { rotate: degreesOf(style.rotate) } : {}),
    ...(scale ? { scale: scaleOf(style.scale) } : {}),
  }
  if (attribute === null) node.removeAttribute('style')
  else node.setAttribute('style', attribute)
  return own
}

function transformOf(
  element: Element,
  style: CSSStyleDeclaration,
): Rotation['transform'] {
  const own =
    element instanceof HTMLElement
      ? element.style.getPropertyValue('transform')
      : ''
  return {
    own,
    ruled: own === '' && style.transform !== 'none',
    reanchors: style.transform === 'none' && anchorsAbove(element, style),
  }
}

/**
 * Whether an absolute or fixed descendant takes its containing block from
 * above `element`, which a transform on `element` would capture. A positioned
 * `element` already anchors an absolute one, and only a transform a fixed one.
 */
function anchorsAbove(element: Element, style: CSSStyleDeclaration): boolean {
  const positioned = style.position !== 'static'
  for (const child of element.querySelectorAll('*')) {
    const position = getComputedStyle(child).position
    if (position !== 'fixed' && (position !== 'absolute' || positioned)) {
      continue
    }
    let anchored = false
    for (
      let node = child.parentElement;
      node && node !== element && !anchored;
      node = node.parentElement
    ) {
      const computed = getComputedStyle(node)
      anchored =
        computed.transform !== 'none' ||
        (position === 'absolute' && computed.position !== 'static')
    }
    if (!anchored) return true
  }
  return false
}

/** Which paints an element's `style` attribute sets, read off its parsed declarations, where a shorthand shows as its longhands. */
function inlinePaints(element: Element): LiveElement['inline'] {
  const own = element instanceof HTMLElement ? element.style : null
  const names = own
    ? Array.from({ length: own.length }, (_, at) => own.item(at))
    : []
  return {
    color: names.includes('color'),
    backgroundColor: names.includes('background-color'),
    // The parsed declarations show a shorthand only as its longhands, so the attribute is read for it.
    background: /(?:^|;)\s*background\s*:/i.test(
      element.getAttribute('style') ?? '',
    ),
    border: names.some(
      (name) => name.startsWith('border-') && !name.endsWith('-radius'),
    ),
  }
}

/** `start` and `end` as the side they fall on, so one of four buttons lights. */
function alignOf(align: string, direction: string): string {
  if (align === 'start') return direction === 'rtl' ? 'right' : 'left'
  if (align === 'end') return direction === 'rtl' ? 'left' : 'right'
  return align
}

export const liveElementHandlers: Handlers = {
  'live-element': ({ hash, indexes }) => {
    if (renderedHash(document) !== hash) return null
    const found = indexes.flatMap((index) => {
      const element = elementAt(document, index)
      return element ? [readShown(element)] : []
    })
    return found.length === indexes.length ? found : null
  },
  'live-body': () => {
    const hash = renderedHash(document)
    const index = document.body ? elementIndex(document, document.body) : null
    return hash !== null && index !== null ? { index, hash } : null
  },
}
