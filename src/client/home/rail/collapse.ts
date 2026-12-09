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

export function readCollapsed(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === 'strip'
  } catch {
    return false
  }
}
