import { request } from '../bridge/channel'
import { liveIframe } from '../frame-dom'
import {
  type ElementChange,
  writeElement,
  writeElements,
} from '../inspector/element/write'
import { type DeleteDeps, deleteElement } from '../place/write'
import type { ElementKey } from '../selection'
import { isNewText, newTextStore } from './new-text'

/** Whether the page showing the key's bytes says the element draws with no text in it, undefined where none answers. */
async function readOwnBox(key: ElementKey): Promise<boolean | undefined> {
  const iframe = liveIframe(key.frame)
  if (!iframe) return undefined
  const live = await request(iframe, 'live-element', {
    hash: key.hash,
    indexes: [key.index],
  })
  return live?.[0]?.ownBox
}

/**
 * Writes what a hand edit left in an element's text, with any change it
 * carries, as one undo step. An emptied text goes whole, since an empty tag
 * shows nowhere to pick it, while one drawing a box of its own stays.
 */
export async function writeText(
  page: string,
  key: ElementKey,
  changes: readonly ElementChange[],
  {
    ownBox,
    ...deps
  }: Omit<DeleteDeps, 'size' | 'unused'> & {
    /** The live reading's `ownBox`, asked of the frame when left out. */
    ownBox?: boolean
  } = {},
): Promise<boolean> {
  const [change, ...rest] = changes
  if (!change) return false
  const isEmptied =
    change.kind === 'text' &&
    change.run === undefined &&
    change.value.trim() === '' &&
    // A Text placed and left blank goes by its own removal, with no step.
    !isNewText(newTextStore.getState(), key)
  if (isEmptied && (ownBox ?? (await readOwnBox(key))) === false) {
    return deleteElement(page, key, deps)
  }
  return rest.length === 0
    ? writeElement(page, key, change, deps)
    : writeElements(
        page,
        changes.map((each) => ({ key, change: each })),
        deps,
      )
}
