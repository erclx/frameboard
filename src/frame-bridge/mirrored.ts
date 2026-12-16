import {
  type Mirrored,
  mirroredThrough,
  mirrorsOf,
} from '@/shared/frame-bridge/live-element'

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
