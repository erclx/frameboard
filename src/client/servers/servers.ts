import { LayoutDashboard, Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { refreshActions, registerActions } from '@/client/actions/registry'
import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { writeBoard } from '@/client/live/write'
import { openOverlay } from '@/client/palette/overlay'

/** Another board running on this machine, as `POST /api/servers/list` answers it. */
export interface RunningBoard {
  url: string
  root: string
  /** The folder the board belongs to, such as `compass` for `compass/.frameboard`. */
  name: string
  /** Where that folder sits, with the home folder as `~`. */
  folder: string
  port: number
  startedAt: string
  version: string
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
        if (newTab) go.newTab(url)
        else go.here(url)
      } catch (error) {
        refused(`Couldn't open ${board.name}`, error)
      }
    },

    async stop(board: RunningBoard): Promise<void> {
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
