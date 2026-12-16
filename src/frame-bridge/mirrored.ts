import {
  type Mirrored,
  mirroredThrough,
  mirrorsOf,
} from '@/shared/frame-bridge/live-element'
import type { FramePoint } from '@/shared/frame-bridge/messages'

const UPRIGHT: Mirrored = { x: false, y: false }

/** The axes what `container` holds draws mirrored on, counting every flip from it up to the page. */
export function mirrorsIn(container: Element | null): Mirrored {
  let mirrored = UPRIGHT
  for (let node = container; node; node = node.parentElement) {
    const { scale, transform } = getComputedStyle(node)
    mirrored = mirroredThrough(mirrorsOf(scale, transform), mirrored)
  }
  return mirrored
}

/** The same axes as a record carries them, left out where `container` mirrors neither. */
export function mirrorsHeld(container: Element | null): {
  mirrored?: Mirrored
} {
  const mirrored = mirrorsIn(container)
  return mirrored.x || mirrored.y ? { mirrored } : {}
}

/** The corner of a drawn box that offsets count to under `mirrored`, its far side on an axis turned around. */
export function cornerUnder(
  { left, top, right, bottom }: DOMRectReadOnly,
  mirrored: Mirrored,
): FramePoint {
  return { x: mirrored.x ? right : left, y: mirrored.y ? bottom : top }
}

/** A distance across the page as offsets under `mirrored` count it, and one of theirs as the page draws it. */
export function turnedUnder(
  { x, y }: FramePoint,
  mirrored: Mirrored,
): FramePoint {
  return { x: mirrored.x ? -x : x, y: mirrored.y ? -y : y }
}

/** The offsets that stand a box's corner at `point`, counted from `origin` under `mirrored`. */
export function offsetsTo(
  point: FramePoint,
  origin: FramePoint,
  mirrored: Mirrored,
): FramePoint {
  return turnedUnder({ x: point.x - origin.x, y: point.y - origin.y }, mirrored)
}

/** Where the offsets inside an anchoring box count from, the corner of its padding box as it draws. */
export function paddingCorner(anchor: Element, mirrored: Mirrored): FramePoint {
  const corner = cornerUnder(anchor.getBoundingClientRect(), mirrored)
  const inside = turnedUnder(
    {
      x: anchor.clientLeft - anchor.scrollLeft,
      y: anchor.clientTop - anchor.scrollTop,
    },
    mirrored,
  )
  return { x: corner.x + inside.x, y: corner.y + inside.y }
}
