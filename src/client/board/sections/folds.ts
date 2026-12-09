import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

type Held = Readonly<Record<string, readonly string[]>>

/**
 * The frames whose labels each toned section's ribbon carries, by section
 * name. The zoom handler publishes it every gesture frame, and it changes only
 * as a label crosses its section's edge, so a ribbon renders on that alone.
 */
const foldStore = createStore<{ held: Held }>()(() => ({ held: {} }))

const NONE: readonly string[] = []

export function publishFolds(next: Record<string, readonly string[]>): void {
  const { held } = foldStore.getState()
  const kept: Record<string, readonly string[]> = {}
  let changed = Object.keys(held).length !== Object.keys(next).length
  for (const [section, refs] of Object.entries(next)) {
    const before = held[section]
    const same =
      before !== undefined &&
      before.length === refs.length &&
      before.every((ref, index) => ref === refs[index])
    kept[section] = same ? before : refs
    if (!same) changed = true
  }
  if (changed) foldStore.setState({ held: kept })
}

/** The refs of the frames folded into `section`'s ribbon, in a stable array while they hold. */
export function useFolded(section: string): readonly string[] {
  return useStore(foldStore, (state) => state.held[section] ?? NONE)
}
