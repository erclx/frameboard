import type { KeyboardEvent } from 'react'

import { characterKeysOn } from '@/client/actions/character-keys'
import { findAction, isEnabled } from '@/client/actions/registry'
import { liveStore } from '@/client/live/store'
import {
  focusFolder,
  folderCard,
  projectStore,
  toggleFolder,
} from '@/client/projects/actions'

import type { HomeLayout } from './layout'

/**
 * Runs the folder action a key names on a focused folder card or row, F2
 * renaming it, Delete deleting a selection it sits in, and Space adding it to
 * the selection in a tab that can write.
 */
export function runFolderKey(event: KeyboardEvent, key: string): void {
  if (isSelectSpace(event)) {
    // Held back, since Space on the button would open the folder.
    event.preventDefault()
    toggleFolder(key)
    return
  }
  const id = folderKeyAction(event.key, key)
  if (id === null) return
  focusFolder(key)
  const action = findAction(id)
  if (action && isEnabled(action)) action.run()
  event.preventDefault()
}

/** The action a key runs on the folder `key`, or null for a key it leaves alone. */
function folderKeyAction(pressed: string, key: string): string | null {
  if (pressed === 'F2') return 'folder.rename'
  // Delete takes a folder only inside a selection, where it stands for its projects.
  const inSet = projectStore.getState().selectedFolders.includes(key)
  if ((pressed === 'Delete' || pressed === 'Backspace') && inSet)
    return 'project.delete'
  return null
}

/**
 * Holds back the release of a Space that toggled a folder, since a button
 * clicks on Space's keyup.
 */
export function holdSelectSpace(event: KeyboardEvent): void {
  if (isSelectSpace(event)) event.preventDefault()
}

function isSelectSpace(event: KeyboardEvent): boolean {
  return (
    event.key === ' ' &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    liveStore.getState().canWrite
  )
}

/**
 * Moves focus across the cards by the arrows, Up and Down stepping to the
 * nearest card in the next row as laid out.
 */
export function roveFocus(
  event: KeyboardEvent<HTMLElement>,
  layout: HomeLayout,
) {
  const from = event.target
  if (!(from instanceof HTMLElement) || !from.matches(LINK)) return
  // A key from the open folder bubbles through its portal to home's own cards, which leave it.
  if (!event.currentTarget.contains(from)) return
  const links = [...event.currentTarget.querySelectorAll<HTMLElement>(LINK)]
  const at = links.indexOf(from)
  const grid = layout === 'grid'
  const key = pressedKey(event)
  const to = {
    ArrowLeft: grid ? at - 1 : at,
    ArrowRight: grid ? at + 1 : at,
    ArrowUp: grid ? rowStep(links, at, -1) : at - 1,
    ArrowDown: grid ? rowStep(links, at, 1) : at + 1,
    Home: 0,
    End: links.length - 1,
  }[key]
  if (to === undefined) return
  event.preventDefault()
  links[Math.min(Math.max(to, 0), links.length - 1)]?.focus()
}

/**
 * The arrow a bare h, j, k, or l stands for, or the key itself. These read
 * the Single-key shortcuts switch here, since the cards' own keys never pass
 * through the registry's `press`.
 */
function pressedKey(event: KeyboardEvent<HTMLElement>): string {
  const modified = event.ctrlKey || event.metaKey || event.altKey
  const arrow = VIM_KEYS[event.key]
  return arrow && !modified && characterKeysOn() ? arrow : event.key
}

const VIM_KEYS: Readonly<Record<string, string>> = {
  h: 'ArrowLeft',
  j: 'ArrowDown',
  k: 'ArrowUp',
  l: 'ArrowRight',
}

/**
 * The card in the next row up or down nearest the one at `at`, read off
 * where the grid laid them out rather than counted, since the pinned row
 * may end short of a full row. Stays put at the first or last row.
 */
function rowStep(
  links: readonly HTMLElement[],
  at: number,
  direction: 1 | -1,
): number {
  const boxes = links.map((link) => link.getBoundingClientRect())
  const from = boxes[at]
  if (!from) return at
  const tops = boxes
    .map((box) => box.top)
    .filter((top) => (top - from.top) * direction > 0)
  if (tops.length === 0) return at
  const row = direction > 0 ? Math.min(...tops) : Math.max(...tops)
  let nearest = at
  boxes.forEach((box, index) => {
    if (box.top !== row) return
    const near = boxes[nearest]
    if (
      nearest === at ||
      (near && Math.abs(box.left - from.left) < Math.abs(near.left - from.left))
    )
      nearest = index
  })
  return nearest
}

/** What every card and row the arrow keys move across carries, a folder's as well as a project's. */
export const LINK = '[data-project-link]'

/**
 * The cards shown in the list `link` sits in, in the order drawn, each named
 * as a range reads it: an open folder's panel, or else home's page, whose
 * folder cards and rows join their projects.
 */
export function shownCards(link: Element): string[] {
  const list = link.closest('[role="dialog"]') ?? link.closest('main')
  if (!list) return []
  return [...list.querySelectorAll<HTMLElement>(LINK)].flatMap((each) => {
    if (each.dataset.project) return [each.dataset.project]
    if (each.dataset.folder) return [folderCard(each.dataset.folder)]
    return []
  })
}
