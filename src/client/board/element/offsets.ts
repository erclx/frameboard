import type { Offsets } from '@/shared/frame-bridge/live-element'

import type { Box } from '../geometry/box'

/**
 * The offsets of a placed element drawn `dx` and `dy` from where it stands,
 * turned around on an axis its parent mirrors, where `left` or `top` counts
 * from the other side.
 */
export function carriedBy(placed: Offsets, dx: number, dy: number): Offsets {
  const { left, top, mirrored } = placed
  return {
    ...placed,
    left: mirrored?.x ? left - dx : left + dx,
    top: mirrored?.y ? top - dy : top + dy,
  }
}

/** How far across the page a placed element drew between two offsets, the travel `carriedBy` took it by. */
export function travelled(
  from: Offsets,
  to: Offsets,
): { dx: number; dy: number } {
  const { mirrored } = to
  return {
    dx: mirrored?.x ? from.left - to.left : to.left - from.left,
    dy: mirrored?.y ? from.top - to.top : to.top - from.top,
  }
}

/**
 * The offsets of a placed element that drew at `from` and is to draw at `to`.
 * On a mirrored axis they count to its far side, which a new size moves too.
 */
export function redrawnAt(placed: Offsets, from: Box, to: Box): Offsets {
  const { mirrored } = placed
  const dx = to.x - from.x + (mirrored?.x ? to.width - from.width : 0)
  const dy = to.y - from.y + (mirrored?.y ? to.height - from.height : 0)
  return carriedBy(placed, dx, dy)
}

/** The offsets as the two declarations a hand edit writes. */
export function offsetDeclarations({ left, top }: Offsets): {
  property: 'left' | 'top'
  value: string
}[] {
  return [
    { property: 'left', value: `${left}px` },
    { property: 'top', value: `${top}px` },
  ]
}
