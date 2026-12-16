import { createStore } from 'zustand/vanilla'

import type { ElementKey } from '../selection'

/**
 * The placed Text not yet used, from its insert until its edit ends, which
 * takes no marks or chip. Its writes move its hash and never its index.
 */
export const newTextStore = createStore<{
  key: ElementKey | null
  /** How many pages have drawn its hint, its box being nothing until the first, which the edit ring waits for. */
  drawn: number
  /**
   * Answers an undo asked while it stands, taking it out alone, or false to
   * have the undo go ahead once it holds words or a style to undo first.
   */
  takeOut: (() => Promise<boolean>) | null
}>()(() => ({ key: null, drawn: 0, takeOut: null }))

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

/** Lets the placed Text go, so it selects, undoes, and draws as any element does. */
export function endNewText(): void {
  newTextStore.setState({ key: null, drawn: 0, takeOut: null })
}

/** Keeps the placed Text once words are written in it some other way than its caret, as the Text field does. */
export function keepNewText(key: ElementKey): void {
  if (isNewText(newTextStore.getState(), key)) {
    endNewText()
  }
}
