import type { KeyboardEvent, MouseEvent } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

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

/** Reads the list again, keeping the last one shown when the read is refused. */
export async function loadRecent(calls: Servers = servers): Promise<void> {
  try {
    recentStore.setState({ boards: await calls.recent() })
  } catch {
    // A server gone away answers nothing, and the last list stays shown.
  }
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
export function statusOf(board: RecentBoard, starting: boolean): string {
  if (starting) return 'starting'
  if (board.self) return 'open here'
  if (board.missing) return 'folder not found'
  return board.running ? 'running' : 'stopped'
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
