import type { Rotation } from '@/shared/frame-bridge/live-element'

import { isTilted, parseTilt } from './tilt-value'

/** An angle in degrees as the field shows it, in (-180, 180]. */
export function normalized(degrees: number): number {
  const turn = ((degrees % 360) + 360) % 360
  return Math.round((turn > 180 ? turn - 360 : turn) * 100) / 100
}

/**
 * The `rotate` value writing `degrees`, empty to drop the element's own
 * declaration where the angle a rule gives under it is the one asked for.
 */
export function rotateValue(
  degrees: number,
  { rotate }: Rotation['own'],
): string {
  return rotate === degrees ? '' : `${degrees}deg`
}

/**
 * The `scale` flipping each axis `flip` names, as an x and y pair keeping a
 * rule's uniform scale, or empty where the rule beneath gives the flip.
 */
export function flippedScale(
  scale: { x: number; y: number },
  flip: { x: boolean; y: boolean },
  { scale: beneath }: Rotation['own'],
): string {
  const x = flip.x ? -scale.x : scale.x
  const y = flip.y ? -scale.y : scale.y
  return beneath?.x === x && beneath.y === y ? '' : `${x} ${y}`
}

/**
 * Why the row is off for an element the tab may otherwise write, or null when
 * it is on, which a canvas flip or turn reads too.
 */
export function rotationLock({
  degrees,
  scale,
  translated,
  transform,
}: Rotation): string | null {
  const tilt = parseTilt(transform.own)
  if (tilt && isTilted(tilt)) {
    return 'Tilted in 3D, so Rotate Z in the 3D section turns it'
  }
  if (translated) {
    return 'Its transform moves it, so a rotation would swing it away'
  }
  if (degrees === null || scale === null) {
    return 'A 3D rotate or scale has no rotation here'
  }
  return null
}
