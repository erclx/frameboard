import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { ElementKey } from './selection'

/**
 * The element a click would select, marked on the canvas and in Layers
 * together. It sits apart from the selection, so no hover ever reaches
 * `/api/selection` or what an agent reads.
 */
export const hoverStore = createStore<{ element: ElementKey | null }>()(() => ({
  element: null,
}))

/** Marks `key` as hovered, or nothing with null. */
export function hoverElement(key: ElementKey | null): void {
  if (sameKey(hoverStore.getState().element, key)) return
  hoverStore.setState({ element: key })
}

/** Lets the hover go only while `key` still holds it, so a late leave never clears the next row's. */
export function unhoverElement(key: ElementKey): void {
  if (sameKey(hoverStore.getState().element, key)) hoverElement(null)
}

export function useHovered(): ElementKey | null {
  return useStore(hoverStore, (state) => state.element)
}

function sameKey(a: ElementKey | null, b: ElementKey | null): boolean {
  if (a === null || b === null) return a === b
  return a.frame === b.frame && a.index === b.index && a.hash === b.hash
}
