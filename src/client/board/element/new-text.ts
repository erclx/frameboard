import { createStore } from 'zustand/vanilla'

import type { ElementKey } from '../selection'

/**
 * The placed Text not yet used, from its insert until its edit ends, which
 * takes no marks or chip. Its writes move its hash and never its index.
 */
export const newTextStore = createStore<{
  key: ElementKey | null
  /** Whether it takes the edit ring, from its first caret on, since its box is nothing until the hint draws. */
  ringed: boolean
}>()(() => ({ key: null, ringed: false }))

/** Whether `key` names the placed Text not yet used, whatever its writes left its hash at. */
export function isNewText(
  { key: placed }: { key: ElementKey | null },
  key: ElementKey | null,
): boolean {
  return (
    placed !== null &&
    key !== null &&
    placed.frame === key.frame &&
    placed.index === key.index
  )
}

/** Keeps the placed Text once words are written in it some other way than its caret, as the Text field does. */
export function keepNewText(key: ElementKey): void {
  if (isNewText(newTextStore.getState(), key)) {
    newTextStore.setState({ key: null, ringed: false })
  }
}
