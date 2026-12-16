import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

/** Where the rail's collapsed state is remembered between visits. */
export const RAIL_KEY = 'frameboard.home.rail'

/** Whether the home rail shows as the strip of initials rather than the full list. */
export const railStore = createStore<{ collapsed: boolean }>()(() => ({
  collapsed: readCollapsed(),
}))

export function useRailCollapsed(): boolean {
  return useStore(railStore, (state) => state.collapsed)
}

/** Flips between the full rail and the strip, remembered for the next visit. */
export function toggleRail(): void {
  const collapsed = !railStore.getState().collapsed
  railStore.setState({ collapsed })
  try {
    localStorage.setItem(RAIL_KEY, collapsed ? 'strip' : 'rail')
  } catch {
    // A browser refusing storage keeps the choice for this visit alone.
  }
}

/** Whether the window is wide enough to draw the full list, which below `md` gives way to the strip. */
export function fitsFullRail(): boolean {
  return window.matchMedia('(min-width: 48rem)').matches
}

/** Widens the strip to the full rail, for an act only the list can show. */
export function expandRail(): void {
  if (railStore.getState().collapsed) toggleRail()
}

export function readCollapsed(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === 'strip'
  } catch {
    return false
  }
}
