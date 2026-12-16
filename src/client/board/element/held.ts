import { createStore } from 'zustand/vanilla'

import type { ResizeRead } from '@/shared/frame-bridge/live-element'

import type { Box } from '../geometry/box'
import { landedKey } from '../inspector/element/write'
import { type ElementKey, selectionStore } from '../selection'
import { heldMeasures } from './measures'

/** A released drag's outline, held where the last preview drew the element. */
export interface HeldOutline {
  key: ElementKey
  /** The element's box in its frame's own pixels. */
  box: Box
  /** How the element took a corner resize at release, which keeps its marks through the reload. */
  read: ResizeRead | null
}

/**
 * The outline a drag released, drawn until the frame measures the element at
 * the bytes its write left, which it answers a moment after it shows them.
 */
export const heldStore = createStore<{ held: HeldOutline | null }>()(() => ({
  held: null,
}))

/** Holds the outline at a released drop, or lets it go with null. */
export function holdOutline(held: HeldOutline | null): void {
  heldStore.setState({ held })
}

export function heldOutline(): HeldOutline | null {
  return heldStore.getState().held
}

/**
 * Holds a released drag's outline once the frame answers its last step in
 * `drawn`, until the element is measured at the bytes `landing` wrote. A
 * refusal, or a write that left the same bytes, lets it go.
 */
export function holdThrough(
  pressed: ElementKey,
  drawn: Promise<unknown>,
  landing: Promise<boolean>,
): void {
  let over = false
  const key = landedKey(pressed)
  void drawn.then(() => {
    const member = over ? undefined : heldMeasures([key])?.[0]
    if (member) holdOutline({ key, box: member.box, read: member.read })
  })
  void landing.then((written) => {
    over = true
    if (heldOutline()?.key !== key) return
    const now = selectionStore.getState().element
    const kept = now?.frame === key.frame && now.hash === key.hash
    if (!written || kept) holdOutline(null)
  })
}
