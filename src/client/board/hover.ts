import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { Point } from './geometry/box'
import type { ElementKey } from './selection'

/**
 * The element a click would select, marked on the canvas and in Layers
 * together. It sits apart from the selection, so no hover ever reaches
 * `/api/selection` or what an agent reads. `dragging` holds it off while a
 * canvas drag runs, since a mark under a moving pointer only flickers.
 */
export const hoverStore = createStore<{
  element: ElementKey | null
  dragging: boolean
}>()(() => ({
  element: null,
  dragging: false,
}))

/** Marks `key` as hovered, or nothing with null, and nothing while a drag runs. */
export function hoverElement(key: ElementKey | null): void {
  const { element, dragging } = hoverStore.getState()
  if (dragging && key !== null) return
  if (sameKey(element, key)) return
  hoverStore.setState({ element: key })
}

/** Lets the hover go only while `key` still holds it, so a late leave never clears the next row's. */
export function unhoverElement(key: ElementKey): void {
  if (sameKey(hoverStore.getState().element, key)) hoverElement(null)
}

/** Holds the hover off for a drag's length, letting the one shown go as it starts. */
export function holdHover(on: boolean): void {
  if (hoverStore.getState().dragging === on) return
  hoverStore.setState(
    on ? { dragging: true, element: null } : { dragging: false },
  )
}

export function useHovered(): ElementKey | null {
  return useStore(hoverStore, (state) => state.element)
}

/** What a click at a canvas point would select, `deep` past the held depth. */
type HoverPick = (at: Point, deep: boolean) => Promise<ElementKey | null>

/**
 * Hovers what `pick` answers under the pointer, with one pick in flight. A
 * move made while one flies waits, and only the last such point is asked once
 * it lands, so a fast pointer never floods the frame with requests.
 */
export function trackHover(pick: HoverPick): {
  move: (at: Point, deep: boolean) => void
  clear: () => void
} {
  let flying = false
  let waiting: { at: Point; deep: boolean } | null = null
  // A leave while a pick flies drops its answer.
  let left = false
  const ask = (at: Point, deep: boolean) => {
    flying = true
    const settle = (key: ElementKey | null) => {
      flying = false
      const next = waiting
      waiting = null
      if (next) ask(next.at, next.deep)
      else if (!left) hoverElement(key)
    }
    void pick(at, deep).then(settle, () => settle(null))
  }
  return {
    move: (at, deep) => {
      left = false
      if (flying) waiting = { at, deep }
      else ask(at, deep)
    },
    clear: () => {
      left = true
      waiting = null
      hoverElement(null)
    },
  }
}

function sameKey(a: ElementKey | null, b: ElementKey | null): boolean {
  if (a === null || b === null) return a === b
  return a.frame === b.frame && a.index === b.index && a.hash === b.hash
}
