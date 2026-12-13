import type { KeyboardEvent, MouseEvent } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { spanTo } from '@/client/board/left-panel/row-pick'
import {
  type RecentBoard,
  type Servers,
  servers,
} from '@/client/servers/servers'

/** The boards the rail lists, null until the first read answers. */
export const recentStore = createStore<{ boards: RecentBoard[] | null }>()(
  () => ({ boards: null }),
)

/** The open board's name, which the header shows once the list answers. */
export function useOpenBoardName(): string | null {
  return useStore(
    recentStore,
    (state) => state.boards?.find((board) => board.self)?.name ?? null,
  )
}

/**
 * The rail rows Shift picked to act on together, in list order, and the row
 * a next Shift-click spans from.
 */
export const railSelection = createStore<{
  roots: string[]
  anchor: string | null
}>()(() => ({ roots: [], anchor: null }))

export function useRailSelection(): readonly string[] {
  return useStore(railSelection, (state) => state.roots)
}

export function clearRailSelection(): void {
  const { roots, anchor } = railSelection.getState()
  if (roots.length > 0 || anchor !== null) {
    railSelection.setState({ roots: [], anchor: null })
  }
}

/**
 * Spans the selection from its anchor to `board` over every row but the open
 * board, or starts it at `board` when the anchor left the list.
 */
export function extendRailSelection(board: RecentBoard): void {
  if (board.self) return
  const rows = (recentStore.getState().boards ?? [])
    .filter((each) => !each.self)
    .map((each) => each.root)
  const { anchor } = railSelection.getState()
  const span = spanTo(rows, anchor ?? undefined, board.root)
  if (span === null) {
    railSelection.setState({ roots: [board.root], anchor: board.root })
    return
  }
  const picked = new Set(span)
  railSelection.setState({ roots: rows.filter((root) => picked.has(root)) })
}

/** Reads the list again, keeping the last one shown when the read is refused. */
export async function loadRecent(calls: Servers = servers): Promise<void> {
  try {
    const boards = await calls.recent()
    recentStore.setState({ boards })
    // A selected row gone from the list would act on a board nobody sees.
    const listed = new Set(boards.map((board) => board.root))
    if (railSelection.getState().roots.some((root) => !listed.has(root))) {
      clearRailSelection()
    }
  } catch {
    // A server gone away answers nothing, and the last list stays shown.
  }
}

/** How long a mount reuses the last read, covering the swap from the loading rail to home's. */
const MOUNT_REUSE_MS = 2000

/** Each caller's read a rail mount reuses while it runs or for a moment after. */
const mountReads = new WeakMap<Servers, Promise<void>>()

/** Reads the list as a rail mounts, unless a read for `calls` is running or just answered. */
export function loadRecentOnMount(calls: Servers = servers): Promise<void> {
  const held = mountReads.get(calls)
  if (held) return held
  const read = loadRecent(calls).finally(() => {
    setTimeout(() => mountReads.delete(calls), MOUNT_REUSE_MS)
  })
  mountReads.set(calls, read)
  return read
}

/** What a rail row or strip initial does, shared by both views. */
export interface BoardPicks {
  /** The root whose server is starting, null while none is. */
  starting: string | null
  pick: (board: RecentBoard, newTab: boolean) => void
}

/** How a pick reads the press, so Cmd or Ctrl opens the board in a new tab as the palette's lists do. */
export function opensNewTab(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.button === 1
}

/**
 * Opens a board in a new tab on Cmd or Ctrl with Enter, which a browser
 * fires no click for, holding back the press the key would otherwise make.
 */
export function pickOnNewTabKey(event: KeyboardEvent, pick: () => void): void {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  pick()
}

/** What a board's state reads as to assistive tech, beside the dot that draws it. */
export function statusOf(
  board: RecentBoard,
  starting: boolean,
  selected = false,
): string {
  const state = starting
    ? 'starting'
    : board.self
      ? 'open here'
      : board.missing
        ? 'folder not found'
        : board.running
          ? 'running'
          : 'stopped'
  return selected ? `${state}, selected` : state
}

/** Two letters for a board: the first of its first two words, else its first two letters. */
export function initialsOf(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const letters =
    words.length >= 2
      ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`
      : (words[0] ?? name).slice(0, 2)
  return letters.toUpperCase()
}
