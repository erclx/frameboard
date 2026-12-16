import { LayoutDashboard, Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { refreshActions, registerActions } from '@/client/actions/registry'
import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { writeBoard } from '@/client/live/write'
import { openOverlay } from '@/client/palette/overlay'
import { themeStore } from '@/client/theme/store'
import { desktopPath, type DesktopPickKind } from '@/shared/desktop-pick'

import { carryFor } from './carry'

/** Another board running on this machine, as `POST /api/servers/list` answers it. */
export interface RunningBoard {
  url: string
  root: string
  /** The board's title, else the folder it belongs to, such as `compass` for `compass/.frameboard`. */
  name: string
  /** Where that folder sits, with the home folder as `~`. */
  folder: string
  port: number
  startedAt: string
  version: string
}

/** A board the home rail lists, as `POST /api/boards/list` answers it. */
export interface RecentBoard {
  root: string
  name: string
  folder: string
  running: boolean
  /** The board this tab shows. */
  self: boolean
  /** Stopped, and its folder holds no board any more, so it cannot start. */
  missing: boolean
}

/** One folder Open folder lists. */
export interface BrowsedFolder {
  name: string
  path: string
  /** Opens as a board, holding `board.json` or a `.frameboard/` board. */
  board: boolean
}

/** A folder as Open folder browses it, as `POST /api/boards/browse` answers it. */
export interface BrowsedPath {
  path: string
  parent: string | null
  home: string
  /** The board the folder opens as, absent for a plain folder. */
  board: string | null
  /** Holds files that are not a board, so opening it asks a board folder name. */
  populated: boolean
  folders: BrowsedFolder[]
  truncated: boolean
}

/** Where an opened board's link goes, this tab or a new one, which a test replaces. */
export interface BoardNavigation {
  here: (url: string) => void
  newTab: (url: string) => void
}

const browserNavigation: BoardNavigation = {
  here: (url) => window.location.assign(url),
  newTab: (url) => {
    window.open(url, '_blank', 'noopener')
  },
}

/**
 * The calls a writing tab makes on the other running boards, each through its
 * own server, which holds the token another board's routes ask for.
 */
export function createServers(
  // Read at each call, so a stubbed global reaches the shared instance.
  send: typeof fetch = (...args) => fetch(...args),
  go: BoardNavigation = browserNavigation,
) {
  return {
    async list(): Promise<RunningBoard[]> {
      const data = await writeBoard<{ servers: RunningBoard[] }>(
        '/api/servers/list',
        {},
        'POST',
        send,
      )
      return data.servers
    },

    /** Opens the board through its own single-use link, so the tab it lands in can edit. */
    async open(
      board: RunningBoard,
      { newTab = false }: { newTab?: boolean } = {},
    ): Promise<void> {
      try {
        const { url } = await writeBoard<{ url: string }>(
          '/api/servers/open',
          { root: board.root },
          'POST',
          send,
        )
        if (newTab) go.newTab(switchLink(url, board.root))
        else go.here(switchLink(url, board.root))
      } catch (error) {
        refused(`Couldn't open ${board.name}`, error)
      }
    },

    /** The boards served on this machine, newest first, this one among them. */
    async recent(): Promise<RecentBoard[]> {
      const data = await writeBoard<{ boards: RecentBoard[] }>(
        '/api/boards/list',
        {},
        'POST',
        send,
      )
      return data.boards
    },

    /** Opens a recorded board through its own link, starting it if stopped, false on a refusal. */
    async start(
      board: Pick<RecentBoard, 'root' | 'name'>,
      { newTab = false }: { newTab?: boolean } = {},
    ): Promise<boolean> {
      try {
        const { url } = await writeBoard<{ url: string }>(
          '/api/boards/start',
          { root: board.root },
          'POST',
          send,
        )
        if (newTab) go.newTab(switchLink(url, board.root))
        else go.here(switchLink(url, board.root))
        return true
      } catch (error) {
        refused(`Couldn't open ${board.name}`, error)
        return false
      }
    },

    /** Lists a folder's folders, the home folder when none is named. */
    browse(path?: string): Promise<BrowsedPath> {
      return writeBoard<BrowsedPath>(
        '/api/boards/browse',
        path === undefined ? {} : { path },
        'POST',
        send,
      )
    },

    /** Opens a picked folder, or the named board folder in it, here, throwing a refusal for the dialog. */
    async openFolder(folder: string, name?: string): Promise<void> {
      const { url } = await writeBoard<{ url: string }>(
        '/api/boards/open',
        name === undefined ? { folder } : { folder, name },
        'POST',
        send,
      )
      go.here(url)
    },

    /** Asks the desktop app for its picker through a path it catches, so no picked path reaches the page. */
    systemPicker(kind: DesktopPickKind): void {
      go.here(desktopPath(`pick/${kind}`))
    },

    /** Titles a listed board, a blank title taking back its folder's name, and answers the name it now shows, or null on a refusal. */
    async rename(
      board: Pick<RecentBoard, 'root' | 'name'>,
      title: string,
    ): Promise<string | null> {
      try {
        const { name } = await writeBoard<{ name: string }>(
          '/api/boards/rename',
          { root: board.root, title },
          'POST',
          send,
        )
        return name
      } catch (error) {
        refused(`Couldn't rename ${board.name}`, error)
        return null
      }
    },

    /** Drops a board from the recent list, leaving its folder. */
    async forget(board: Pick<RecentBoard, 'root' | 'name'>): Promise<boolean> {
      try {
        await writeBoard(
          '/api/boards/forget',
          { root: board.root },
          'POST',
          send,
        )
        return true
      } catch (error) {
        refused(`Couldn't remove ${board.name}`, error)
        return false
      }
    },

    async stop(board: Pick<RunningBoard, 'root' | 'name'>): Promise<void> {
      try {
        await writeBoard(
          '/api/servers/stop',
          { root: board.root },
          'POST',
          send,
        )
        toast.add({
          title: `Stopped ${board.name}`,
          description: 'Run frameboard serve in its folder to start it again.',
          type: 'success',
        })
      } catch (error) {
        refused(`Couldn't stop ${board.name}`, error)
      }
    },
  }
}

export type Servers = ReturnType<typeof createServers>

export const servers = createServers()

/**
 * A board's write link as a switch to `target` follows it, landing on its home
 * rather than its setup guide, under this tab's theme and carried choices. A
 * folder just opened sends no flag.
 */
function switchLink(url: string, target: string): string {
  const link = new URL(url)
  link.searchParams.set('landing', 'home')
  link.searchParams.set('theme', themeStore.getState().choice)
  for (const [name, value] of carryFor(target))
    link.searchParams.set(name, value)
  return link.toString()
}

function refused(title: string, error: unknown): void {
  toast.add({
    title,
    description: error instanceof Error ? error.message : String(error),
    type: 'error',
  })
}

/** The palette's nested list of running boards, open to open one or to stop one. */
export type BoardList = 'open' | 'stop'

export const boardListStore = createStore<{ list: BoardList | null }>()(() => ({
  list: null,
}))

export function useBoardList(): BoardList | null {
  return useStore(boardListStore, (state) => state.list)
}

/** Opens the palette on one of its running boards lists, as the project menu does. */
export function showBoardList(list: BoardList): void {
  boardListStore.setState({ list })
  openOverlay('commands')
}

/** Leaves the list for the palette's root, or clears it as the palette closes. */
export function leaveBoardList(): void {
  boardListStore.setState({ list: null })
}

/** How many other boards the last read found, null before one answers, which the actions' hints read. */
const runningCountStore = createStore<{ count: number | null }>()(() => ({
  count: null,
}))

/**
 * The other running boards, read once when `enabled` turns on, null until
 * they answer and empty when the read is refused.
 */
export function useRunningBoards(
  enabled: boolean,
  calls: Servers = servers,
): RunningBoard[] | null {
  const [boards, setBoards] = useState<RunningBoard[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let current = true
    const settle = (listed: RunningBoard[]) => {
      if (!current) return
      runningCountStore.setState({ count: listed.length })
      setBoards(listed)
    }
    calls.list().then(settle, () => settle([]))
    return () => {
      current = false
    }
  }, [enabled, calls])
  return enabled ? boards : null
}

function runningHint(): string {
  const { count } = runningCountStore.getState()
  if (count === null) return ''
  if (count === 0) return 'None running'
  return count === 1 ? '1 other running' : `${count} others running`
}

/**
 * Registers Open running board and Stop running board, each opening its list
 * in the palette, for a writing tab alone, since both reach another board.
 */
export function registerBoardListActions(): () => void {
  const keywords = ['board', 'server', 'running']
  const unregister = registerActions([
    {
      id: 'boards.open',
      label: 'Open running board',
      group: 'boards',
      enabled: () => liveStore.getState().canWrite,
      run: () => showBoardList('open'),
      command: {
        label: 'Open running board…',
        icon: LayoutDashboard,
        hint: runningHint,
        keywords,
      },
    },
    {
      id: 'boards.stop',
      label: 'Stop running board',
      group: 'boards',
      enabled: () => liveStore.getState().canWrite,
      run: () => showBoardList('stop'),
      command: {
        label: 'Stop running board…',
        icon: Power,
        hint: runningHint,
        keywords,
      },
    },
  ])
  const unsubscribe = liveStore.subscribe((state, previous) => {
    if (state.canWrite !== previous.canWrite) refreshActions()
  })
  return () => {
    unsubscribe()
    unregister()
  }
}
