import {
  elementAt,
  elementIndex,
  renderedHash,
} from '@/shared/frame-bridge/elements'
import type {
  CarriedAs,
  LiftedBox,
  Mirrored,
} from '@/shared/frame-bridge/live-element'
import type { FramePoint, UnwrapPlace } from '@/shared/frame-bridge/messages'

import { drawnRect, drawsBox, isCopy, standCopy } from './drawn-box'
import type { Handlers } from './handler'
import { linesOf, textAlone } from './live-element'
import {
  cornerUnder,
  mirrorsIn,
  offsetsTo,
  paddingCorner,
  turnedUnder,
} from './mirrored'
import { tellMoved } from './preview-move'

/** Parents whose inline children are the words of one run of text. */
const PHRASING = new Set([
  'a',
  'button',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'label',
  'p',
  'pre',
])

/** Inline elements drawing a picture of their own, which stand apart from words beside none. */
const PICTURES = new Set(['img', 'video', 'canvas', 'svg', 'model-viewer'])

/** An element the drag took out of the flow, with what puts it back. */
interface Lifted {
  element: HTMLElement | SVGElement
  attribute: string | null
  /** The `left` and `top` that hold it where it drew in the flow. */
  rest: FramePoint
  /** The axes its parent mirrors, where those offsets count the other way. */
  mirrored: Mirrored
  /** Where it drew, as the points of the frame its offsets count to in an upright parent and in a mirrored one. */
  near: FramePoint
  far: FramePoint
  size: Pick<LiftedBox, 'width' | 'height' | 'line'>
  /** The box its parent drew while it held the element, since one holding nothing else closes up. */
  home: DOMRect | null
}

let lifted: Lifted | null = null

/** Whether a node beside the element is words of the same run, a box laid out inline being a thing of its own. */
function isWords(node: Node): boolean {
  if ((node.textContent ?? '').trim() === '') return false
  if (node.nodeType === Node.TEXT_NODE) return true
  return node instanceof Element && getComputedStyle(node).display === 'inline'
}

/** How an element lays out beside its siblings, a copy whose tag draws no box as the first thing its main draws. */
function displayOf(element: Element): string {
  const { display } = getComputedStyle(element)
  if (display !== 'contents' || !isCopy(element)) return display
  const drawn = [...(element.shadowRoot?.children ?? [])].find(
    (child) => getComputedStyle(child).display !== 'none',
  )
  return drawn ? getComputedStyle(drawn).display : 'inline'
}

/** Whether the element is part of a run of words, as a link in a paragraph is and a button beside another is not. */
function inText(element: Element, parent: Element): boolean {
  const display = displayOf(element)
  if (!display.startsWith('inline')) return false
  if (PHRASING.has(parent.localName) && !PICTURES.has(element.localName)) {
    return true
  }
  const beside = [...parent.childNodes].filter(
    (node) => node !== element && isWords(node),
  )
  return display === 'inline'
    ? beside.length > 0
    : beside.some((node) => node.nodeType === Node.TEXT_NODE)
}

/**
 * How a drag carries the element: `free` out of the flow under the pointer,
 * `text` never, being words of its parent's run, and null among its siblings,
 * as a child of flex or grid is, or one already placed.
 */
export function carriedAs(element: Element): CarriedAs | null {
  if (lifted?.element === element) return inFlow(() => carriedAs(element))
  const parent = element.parentElement
  if (!parent || !document.body?.contains(parent)) return null
  const { display, position } = getComputedStyle(element)
  // A tag drawing no box sits in the flow whatever its position says.
  if (
    (position === 'absolute' || position === 'fixed') &&
    display !== 'contents'
  ) {
    return null
  }
  const around = getComputedStyle(parent).display
  if (around.endsWith('flex') || around.endsWith('grid')) return null
  if (inText(element, parent)) return 'text'
  return canStand(element) ? 'free' : null
}

/**
 * Whether an element can stand out of the flow on its own, which a table's
 * parts, a child of no box, and a tag drawing no box but a copy's cannot.
 */
export function canStand(
  element: Element,
): element is HTMLElement | SVGElement {
  const parent = element.parentElement
  if (!parent || !isLiftable(element)) return false
  const { display } = getComputedStyle(element)
  if (display.startsWith('table-')) return false
  if (display === 'contents' && !(isCopy(element) && drawsBox(element))) {
    return false
  }
  return (
    getComputedStyle(parent).display !== 'contents' &&
    !parent.closest('svg, math')
  )
}

/** Whether the element can stand out of the flow, which a `style` attribute of its own places. */
export function isLiftable(
  element: Element,
): element is HTMLElement | SVGElement {
  return element instanceof HTMLElement || element instanceof SVGElement
}

/** Where the element's words start for text on one line, which hugs them once placed, else its box. */
function startOf(element: Element, line: LiftedBox['line']): FramePoint {
  if (line !== 'nowrap') {
    const { left, top } = drawnRect(element)
    return { x: left, y: top }
  }
  const words = document.createRange()
  words.selectNodeContents(element)
  const { left, top } = words.getBoundingClientRect()
  return { x: left, y: top }
}

/** Whether the width written counts from the parent, which a placement pins on one line of text too. */
function countsFromParent(element: Element): boolean {
  const map = (element as { computedStyleMap?: () => StylePropertyMapReadOnly })
    .computedStyleMap
  return map?.call(element).get('width')?.toString().includes('%') ?? false
}

/** Whether an ancestor crops what hangs past it, which a lift out of it would vanish behind. */
function isCropped(element: Element): boolean {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(node)
    if (overflowX !== 'visible' || overflowY !== 'visible') return true
  }
  return false
}

/**
 * Where a child of `parent` at `position` counts its offsets from, read off a
 * probe, since a filter, a containment, or a hint of either anchors it too.
 */
function originUnder(parent: Element, position: string): FramePoint {
  const probe = document.createElement('div')
  probe.style.cssText = `all: initial; position: ${position}; left: 0; top: 0; width: 0; height: 0`
  // Added and taken out in one task, so the page never paints it.
  parent.append(probe)
  const { left, top } = probe.getBoundingClientRect()
  probe.remove()
  return { x: left, y: top }
}

/** Takes the element out of the flow at the corner its offsets count from, answering what of its size the drop writes. */
function stand(
  element: HTMLElement | SVGElement,
  position: 'absolute' | 'fixed',
  line: LiftedBox['line'],
): Lifted['size'] {
  const style = getComputedStyle(element)
  const px = (length: string) => {
    const value = Number.parseFloat(length)
    // A side drawing nothing states no size to keep.
    return value >= 0.5 ? Math.round(value) : undefined
  }
  const pinned = line === undefined || line === 'wrap'
  const width =
    pinned || countsFromParent(element) ? px(style.width) : undefined
  const height = line === undefined ? px(style.height) : undefined
  const set = (property: string, value: string) =>
    element.style.setProperty(property, value, 'important')
  set('position', position)
  set('left', '0px')
  set('top', '0px')
  if (width !== undefined) set('width', `${width}px`)
  if (height !== undefined) set('height', `${height}px`)
  if (line === 'nowrap') set('white-space', 'nowrap')
  return { width, height, line }
}

function begin(element: HTMLElement | SVGElement): Lifted {
  const attribute = element.getAttribute('style')
  const copy = isCopy(element)
  const lines = !copy && textAlone(element) ? linesOf(element) : 0
  const line = lines === 0 ? undefined : lines > 1 ? 'wrap' : 'nowrap'
  const at = startOf(element, line)
  const parent = element.parentElement
  const home = parent?.getBoundingClientRect() ?? null
  // Fixed passes a cropping ancestor, which still lists nothing past the frame's own edge.
  const position = isCropped(element) ? 'fixed' : 'absolute'
  const size = copy
    ? { width: standCopy(element, position) }
    : stand(element, position, line)
  const now = startOf(element, line)
  const mirrored = mirrorsIn(parent)
  const by = { x: at.x - now.x, y: at.y - now.y }
  const origin = parent ? originUnder(parent, position) : { x: 0, y: 0 }
  const stood = drawnRect(element)
  // What draws it past its offsets, as a margin does, falls on the far side of a mirrored one.
  const past = offsetsTo(cornerUnder(stood, mirrored), origin, mirrored)
  return {
    element,
    attribute,
    rest: turnedUnder(by, mirrored),
    mirrored,
    near: { x: stood.left + by.x - past.x, y: stood.top + by.y - past.y },
    far: { x: stood.right + by.x + past.x, y: stood.bottom + by.y + past.y },
    size,
    home,
  }
}

/** Whether a point is over the box the element's parent drew with the element still in it. */
export function overHome(element: Element, { x, y }: FramePoint): boolean {
  const box =
    lifted?.element === element
      ? lifted.home
      : element.parentElement?.getBoundingClientRect()
  return (
    !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
  )
}

/**
 * Takes the element out of the flow and draws it `by` from where it stood,
 * writing nothing, so its siblings close up under the pointer as a write of
 * it there will have them.
 */
export function lift(element: HTMLElement | SVGElement, by: FramePoint): void {
  if (lifted?.element !== element) {
    endLift()
    lifted = begin(element)
  }
  const { rest, mirrored } = lifted
  const { x, y } = turnedUnder(by, mirrored)
  element.style.setProperty('left', `${rest.x + x}px`, 'important')
  element.style.setProperty('top', `${rest.y + y}px`, 'important')
  tellMoved()
}

/** Puts an element's `style` attribute back as it was read. */
function restyle(element: Element, attribute: string | null): void {
  if (attribute !== null) {
    element.setAttribute('style', attribute)
    return
  }
  // Read first, since Chromium leaves an empty attribute on one it never wrote out.
  element.getAttribute('style')
  element.removeAttribute('style')
}

function putBack({ element, attribute }: Lifted): void {
  restyle(element, attribute)
}

/** Puts a lifted element back in the flow, its style as it was. */
export function endLift(): void {
  if (!lifted) return
  putBack(lifted)
  lifted = null
  tellMoved()
}

/**
 * Runs `read` with the lifted element back in the flow, out again after it in
 * the same task, so nothing paints between. A gap among its own siblings
 * would otherwise move as it leaves.
 */
export function inFlow<T>(read: () => T): T {
  const held = lifted
  if (!held) return read()
  const out = held.element.getAttribute('style') ?? ''
  putBack(held)
  lifted = null
  try {
    return read()
  } finally {
    held.element.setAttribute('style', out)
    lifted = held
  }
}

/** Where a lifted element stands once drawn `by` from its place in the flow. */
function boxOf(
  { near, far, size }: Lifted,
  by: FramePoint,
): Omit<LiftedBox, 'hash' | 'parent'> {
  return {
    x: near.x + by.x,
    y: near.y + by.y,
    far: { x: far.x + by.x, y: far.y + by.y },
    ...size,
  }
}

/** Stands an element unturned and unflipped, at the shift its transform gives it. */
function unturn(element: HTMLElement | SVGElement): void {
  const { transform } = getComputedStyle(element)
  const set = (property: string, value: string) =>
    element.style.setProperty(property, value, 'important')
  set('rotate', 'none')
  set('scale', 'none')
  if (transform === 'none') return
  const { m41, m42 } = new DOMMatrix(transform)
  set('transform', `translate(${m41}px, ${m42}px)`)
}

/** A placed element's own offsets in pixels, null for one in the flow. */
function offsetsOf(element: Element): FramePoint | null {
  const { position, left, top, display } = getComputedStyle(element)
  // A tag drawing no box sits in the flow, its offsets moving nothing.
  if (position !== 'absolute' || display === 'contents') return null
  const at = { x: parseFloat(left), y: parseFloat(top) }
  return Number.isNaN(at.x) || Number.isNaN(at.y) ? null : at
}

/**
 * The sizes a placed child takes from the box its offsets count from, which
 * another box would change: a percentage, both sides of an inset, or a hug
 * that box cuts short. Empty for one that sizes itself.
 */
function heldSizes(child: Element): Lifted['size'] {
  const map = (child as { computedStyleMap?: () => StylePropertyMapReadOnly })
    .computedStyleMap
  const stated = map?.call(child)
  if (!stated || !isLiftable(child)) return {}
  const says = (property: string) => stated.get(property)?.toString() ?? ''
  const held = (axis: 'width' | 'height', from: string, to: string) => {
    const size = says(axis)
    const counts = [size, says(`min-${axis}`), says(`max-${axis}`)]
    if (counts.some((each) => each.includes('%'))) return true
    if (size !== 'auto') return false
    if (says(from) !== 'auto' && says(to) !== 'auto') return true
    return axis === 'width' && hugsShort(child)
  }
  const { width, height } = getComputedStyle(child)
  const px = (length: string) => Math.round(parseFloat(length))
  const wide = held('width', 'left', 'right')
  return {
    ...(wide ? { width: px(width) } : {}),
    ...(held('height', 'top', 'bottom') ? { height: px(height) } : {}),
    // The server leaves text alone to hug unless it says it wraps.
    ...(wide && textAlone(child) ? { line: 'wrap' as const } : {}),
  }
}

/** Whether an element hugging its content would draw wider with more room. */
function hugsShort(element: HTMLElement | SVGElement): boolean {
  const attribute = element.getAttribute('style')
  const drawn = parseFloat(getComputedStyle(element).width)
  element.style.setProperty('width', 'max-content', 'important')
  const full = parseFloat(getComputedStyle(element).width)
  restyle(element, attribute)
  return full - drawn > 0.5
}

/**
 * Where each child of a placed `holder` stands with it gone, against the box
 * the holder's own offsets count from and as the holder draws unturned. Empty
 * where flex or grid takes the children, or one could not stand on its own.
 */
function unwrapPlaces(holder: HTMLElement | SVGElement): UnwrapPlace[] {
  const parent = holder.parentElement
  const { position, display } = getComputedStyle(holder)
  if (!parent || (position !== 'absolute' && position !== 'fixed')) return []
  if (display === 'none' || display === 'contents') return []
  const around = getComputedStyle(parent).display
  if (around.endsWith('flex') || around.endsWith('grid')) return []
  const attribute = holder.getAttribute('style')
  unturn(holder)
  try {
    const origin = originUnder(parent, 'absolute')
    const mirrored = mirrorsIn(parent)
    // Where a placed child's offsets count from, inside the border.
    const inner = offsetsTo(paddingCorner(holder, mirrored), origin, mirrored)
    const places: UnwrapPlace[] = []
    for (const child of holder.children) {
      const index = elementIndex(document, child)
      if (index === null) continue
      const at = ({ x, y }: FramePoint) => ({
        index,
        left: Math.round(x),
        top: Math.round(y),
      })
      const own = offsetsOf(child)
      if (own) {
        places.push({
          ...at({ x: inner.x + own.x, y: inner.y + own.y }),
          ...heldSizes(child),
        })
        continue
      }
      // One drawing nothing, as a hidden one does, holds no place to keep.
      if (!drawsBox(child)) continue
      if (!canStand(child)) return []
      const once = begin(child)
      putBack(once)
      const stands = {
        x: mirrored.x ? once.far.x : once.near.x,
        y: mirrored.y ? once.far.y : once.near.y,
      }
      places.push({ ...at(offsetsTo(stands, origin, mirrored)), ...once.size })
    }
    return places
  } finally {
    restyle(holder, attribute)
  }
}

export const carryHandlers: Handlers = {
  'unwrap-places': ({ index, hash }) => {
    const holder =
      renderedHash(document) === hash ? elementAt(document, index) : null
    return holder && isLiftable(holder) ? unwrapPlaces(holder) : null
  },
  'lift-at': ({ index, hash, by }) => {
    const element =
      renderedHash(document) === hash ? elementAt(document, index) : null
    const parent =
      element?.parentElement && elementIndex(document, element.parentElement)
    if (!element || typeof parent !== 'number' || !canStand(element)) {
      return null
    }
    if (lifted?.element === element) {
      return { hash, parent, ...boxOf(lifted, by) }
    }
    // An Alt drag holds its original in the flow, so it is lifted for this one read.
    const once = begin(element)
    const box = boxOf(once, by)
    putBack(once)
    return { hash, parent, ...box }
  },
}
