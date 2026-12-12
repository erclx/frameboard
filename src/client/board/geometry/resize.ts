import type { Box } from './box'

/**
 * Fits several boxes to a resized selection, each keeping its place and size
 * as a share of the bounds it started in, in whole pixels and at least 1 px.
 */
export function scaleBoxes(
  boxes: Readonly<Record<string, Box>>,
  from: Box,
  to: Box,
): Record<string, Box> {
  const sx = to.width / from.width
  const sy = to.height / from.height
  return Object.fromEntries(
    Object.entries(boxes).map(([ref, box]) => {
      const left = Math.round(to.x + (box.x - from.x) * sx)
      const top = Math.round(to.y + (box.y - from.y) * sy)
      const right = Math.round(to.x + (box.x + box.width - from.x) * sx)
      const bottom = Math.round(to.y + (box.y + box.height - from.y) * sy)
      return [
        ref,
        {
          x: left,
          y: top,
          width: Math.max(1, right - left),
          height: Math.max(1, bottom - top),
        },
      ]
    }),
  )
}

/** A corner handle, named by the compass, which a resize drags while the opposite one stays put. */
export type Corner = 'nw' | 'ne' | 'sw' | 'se'

/** An edge of an element's box, which a resize drags along its own axis alone. */
export type Edge = 'n' | 's' | 'e' | 'w'

/** A corner or an edge a resize drags. */
export type Handle = Corner | Edge

/** Which sides of the box a handle drags. */
function sidesOf(handle: Handle) {
  return {
    west: handle.includes('w'),
    east: handle.includes('e'),
    north: handle.includes('n'),
    south: handle.includes('s'),
  }
}

/**
 * The box after dragging `handle` by a canvas offset, the opposite side or,
 * `fromCenter`, the center pinned, an edge moving its own axis alone, at
 * least 1 px a side, in whole pixels, since `layout.json` holds integers.
 */
export function resizeBox(
  start: Box,
  handle: Handle,
  dx: number,
  dy: number,
  fromCenter = false,
): Box {
  const { west, east, north, south } = sidesOf(handle)
  const left = Math.round(start.x)
  const top = Math.round(start.y)
  const right = Math.round(start.x + start.width)
  const bottom = Math.round(start.y + start.height)
  if (fromCenter) {
    const grow = (near: boolean, far: boolean, delta: number) =>
      near ? -2 * delta : far ? 2 * delta : 0
    return anchorBox(
      start,
      handle,
      {
        width: Math.max(1, Math.round(right - left + grow(west, east, dx))),
        height: Math.max(1, Math.round(bottom - top + grow(north, south, dy))),
      },
      true,
    )
  }
  const x = west ? Math.min(Math.round(left + dx), right - 1) : left
  const y = north ? Math.min(Math.round(top + dy), bottom - 1) : top
  const width = west
    ? right - x
    : east
      ? Math.max(1, Math.round(right + dx) - left)
      : right - left
  const height = north
    ? bottom - y
    : south
      ? Math.max(1, Math.round(bottom + dy) - top)
      : bottom - top
  return { x, y, width, height }
}

/** The axes a resize carried past the side it pins, or past the center, which flip the element. */
export interface Crossed {
  x: boolean
  y: boolean
}

const UNCROSSED: Crossed = { x: false, y: false }

/** One axis of a resize, from `lo` to `hi`, as a start, a size, and whether it crossed. */
function flipSpan(
  lo: number,
  hi: number,
  near: boolean,
  far: boolean,
  delta: number,
  fromCenter: boolean,
): { start: number; size: number; crossed: boolean } {
  if (!near && !far) return { start: lo, size: hi - lo, crossed: false }
  // The signed extent from the pinned side, or the center, to the dragged one.
  const signed = fromCenter
    ? Math.round(hi - lo + (near ? -2 : 2) * delta)
    : near
      ? hi - Math.round(lo + delta)
      : Math.round(hi + delta) - lo
  const crossed = signed < 0
  const size = Math.max(1, Math.abs(signed))
  const start = fromCenter
    ? Math.round((lo + hi - size) / 2)
    : near
      ? crossed
        ? hi
        : hi - size
      : crossed
        ? lo - size
        : lo
  return { start, size, crossed }
}

/**
 * The box after dragging `handle` as `resizeBox` makes it, except that a drag
 * past the pinned side, or the center, sets the box on the far side and names
 * the axis it crossed, where an element flips. A frame keeps `resizeBox`.
 */
export function flipResizeBox(
  start: Box,
  handle: Handle,
  dx: number,
  dy: number,
  fromCenter = false,
): { box: Box; crossed: Crossed } {
  const { west, east, north, south } = sidesOf(handle)
  const across = flipSpan(
    Math.round(start.x),
    Math.round(start.x + start.width),
    west,
    east,
    dx,
    fromCenter,
  )
  const down = flipSpan(
    Math.round(start.y),
    Math.round(start.y + start.height),
    north,
    south,
    dy,
    fromCenter,
  )
  return {
    box: {
      x: across.start,
      y: down.start,
      width: across.size,
      height: down.size,
    },
    crossed: { x: across.crossed, y: down.crossed },
  }
}

/**
 * Where a box of `size` sits once a drag of `handle` made it: pinned at the
 * side opposite the handle, or at the center for `fromCenter`, in whole
 * pixels, and past the pinned side on an axis `crossed` names.
 */
export function anchorBox(
  start: Box,
  handle: Handle,
  size: { width: number; height: number },
  fromCenter = false,
  crossed: Crossed = UNCROSSED,
): Box {
  const { west, north } = sidesOf(handle)
  const left = Math.round(start.x)
  const top = Math.round(start.y)
  const right = Math.round(start.x + start.width)
  const bottom = Math.round(start.y + start.height)
  const x = fromCenter
    ? Math.round((left + right - size.width) / 2)
    : west
      ? crossed.x
        ? right
        : right - size.width
      : crossed.x
        ? left - size.width
        : left
  const y = fromCenter
    ? Math.round((top + bottom - size.height) / 2)
    : north
      ? crossed.y
        ? bottom
        : bottom - size.height
      : crossed.y
        ? top - size.height
        : top
  return { x, y, ...size }
}
