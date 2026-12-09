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

/**
 * Where a box of `size` sits once a drag of `handle` made it: pinned at the
 * side opposite the handle, or at the center for `fromCenter`, in whole
 * pixels.
 */
export function anchorBox(
  start: Box,
  handle: Handle,
  size: { width: number; height: number },
  fromCenter = false,
): Box {
  const { west, north } = sidesOf(handle)
  const left = Math.round(start.x)
  const top = Math.round(start.y)
  const right = Math.round(start.x + start.width)
  const bottom = Math.round(start.y + start.height)
  const x = fromCenter
    ? Math.round((left + right - size.width) / 2)
    : west
      ? right - size.width
      : left
  const y = fromCenter
    ? Math.round((top + bottom - size.height) / 2)
    : north
      ? bottom - size.height
      : top
  return { x, y, ...size }
}
