import type { LiveStore } from '@/client/live/store'

/** Where this origin remembers that its last access answer wrote. */
const WROTE_KEY = 'frameboard.home.wrote'

/** Whether this tab arrived by a rail switch, noted once at boot. */
let switched = false

/** Notes whether the address the tab booted on is a switch landing, before `main.tsx` drops the flag. */
export function noteArrival(search: string): void {
  switched = new URLSearchParams(search).get('landing') === 'home'
}

/**
 * Whether home draws the rail before access answers: after a switch, which
 * lands a writer, or where this origin last wrote. Access decides once it answers.
 */
export function expectsRail(): boolean {
  if (switched) return true
  try {
    return localStorage.getItem(WROTE_KEY) === 'true'
  } catch {
    return false
  }
}

/** Remembers each access answer for the next load's guess, until the returned stop. */
export function watchAccess(store: LiveStore): () => void {
  return store.subscribe((state, previous) => {
    if (!state.accessKnown) return
    if (previous.accessKnown && state.canWrite === previous.canWrite) return
    try {
      if (state.canWrite) localStorage.setItem(WROTE_KEY, 'true')
      else localStorage.removeItem(WROTE_KEY)
    } catch {
      // A browser refusing storage guesses from the switch alone.
    }
  })
}
