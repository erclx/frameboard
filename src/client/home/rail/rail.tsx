import { Ellipsis } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'

import { ChromeMenuContent, MENU_ROW } from '@/client/board/chrome/menu'
import { Button } from '@/client/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/client/components/ui/tooltip'
import { cn } from '@/client/lib/cn'
import {
  type RecentBoard,
  type Servers,
  servers,
} from '@/client/servers/servers'
import { DESKTOP_AGENT_TOKEN } from '@/shared/desktop-pick'

import { Mark } from '../mark'
import { useRailCollapsed } from './collapse'
import { type FolderDialogMode, OpenFolderDialog } from './open-folder-dialog'
import {
  type BoardPicks,
  loadRecent,
  opensNewTab,
  pickOnNewTabKey,
  recentStore,
  statusOf,
} from './recent'
import { BoardStrip, RunningDot } from './strip'

/**
 * The home view's left rail: every board served on
 * the machine as a 260px list, or as the 60px strip of initials once
 * collapsed or below `md`, with Open folder and New board at its foot.
 */
export function BoardRail({ calls = servers }: { calls?: Servers }) {
  const collapsed = useRailCollapsed()
  const boards = useStore(recentStore, (state) => state.boards)
  const [starting, setStarting] = useState<string | null>(null)
  const [dialog, setDialog] = useState<FolderDialogMode | null>(null)

  useEffect(() => {
    void loadRecent(calls)
    // Another tab may have started or stopped a board since the last read.
    const reread = () => {
      if (document.visibilityState === 'visible') void loadRecent(calls)
    }
    document.addEventListener('visibilitychange', reread)
    window.addEventListener('focus', reread)
    return () => {
      document.removeEventListener('visibilitychange', reread)
      window.removeEventListener('focus', reread)
    }
  }, [calls])

  const picks: BoardPicks = {
    starting,
    pick: (board, newTab) => {
      if (board.self || starting !== null) return
      setStarting(board.root)
      void calls.start(board, { newTab }).then((opened) => {
        setStarting(null)
        // A refused pick or a new tab leaves this one here, on a list that may have moved.
        if (!opened || newTab) void loadRecent(calls)
      })
    },
  }
  const forget = async (board: RecentBoard) => {
    if (await calls.forget(board)) await loadRecent(calls)
  }
  // The app picks with its own system picker, which a web page cannot open.
  const inApp = navigator.userAgent.includes(DESKTOP_AGENT_TOKEN)
  const pickFolder = (mode: FolderDialogMode) =>
    inApp ? calls.systemPicker(mode) : setDialog(mode)
  const shown = boards ?? []
  const starter = shown.find((board) => board.root === starting)

  return (
    <>
      <nav
        aria-label="Boards"
        className={cn(
          'sticky top-0 h-dvh w-[260px] shrink-0 flex-col border-r border-border bg-sidebar',
          collapsed ? 'hidden' : 'hidden md:flex',
        )}
      >
        <div className="flex h-14 shrink-0 cursor-default items-center gap-2 px-4 text-base font-semibold select-none">
          <Mark />
          Frameboard
        </div>
        <p className="px-4 pt-1 pb-1.5 text-label font-medium text-muted-foreground">
          Boards
        </p>
        <ul className="grid min-h-0 content-start gap-0.5 overflow-y-auto px-2 py-0.5">
          {shown.map((board) => (
            <BoardRow
              key={board.root}
              board={board}
              picks={picks}
              onForget={forget}
            />
          ))}
        </ul>
        {boards !== null && shown.length <= 1 ? (
          <p className="mx-[18px] my-2 text-body leading-normal text-muted-foreground">
            Boards you open show here, so you can switch between them in one
            click.
          </p>
        ) : null}
        <div className="mt-auto grid shrink-0 gap-2 border-t border-border p-3">
          <Button variant="outline" onClick={() => pickFolder('open')}>
            Open folder…
          </Button>
          <Button
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => pickFolder('new')}
          >
            New board…
          </Button>
        </div>
      </nav>
      <BoardStrip
        boards={shown}
        picks={picks}
        onOpenFolder={() => pickFolder('open')}
        onNewBoard={() => pickFolder('new')}
        className={collapsed ? 'flex' : 'flex md:hidden'}
      />
      <p role="status" className="sr-only">
        {starter ? `Starting ${starter.name}` : ''}
      </p>
      <OpenFolderDialog
        mode={dialog}
        onClose={() => setDialog(null)}
        calls={calls}
      />
    </>
  )
}

// From a row's button to just past the rail's edge, over the More menu, its gap, and the list's inset.
const ROW_TIP_OFFSET = 44
const SELF_ROW_TIP_OFFSET = 12

interface BoardRowProps {
  board: RecentBoard
  picks: BoardPicks
  onForget: (board: RecentBoard) => void
}

/** One board in the full rail, opening on a press and leaving the list from its menu. */
function BoardRow({ board, picks, onForget }: BoardRowProps) {
  const starting = picks.starting === board.root
  return (
    <li
      className={cn(
        'group/row flex items-center gap-1 rounded-md hover:bg-accent has-[button:focus-visible]:bg-accent',
        board.self && 'bg-accent',
      )}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-current={board.self ? 'true' : undefined}
              aria-busy={starting || undefined}
              aria-label={`${board.name}, ${board.folder}, ${statusOf(board, starting)}`}
              onClick={(event) => picks.pick(board, opensNewTab(event))}
              onKeyDown={(event) =>
                pickOnNewTabKey(event, () => picks.pick(board, true))
              }
              onAuxClick={(event) => {
                if (event.button === 1) picks.pick(board, true)
              }}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-[7px] pr-1 pl-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                board.self && 'cursor-default',
              )}
            />
          }
        >
          <RunningDot running={board.running} starting={starting} />
          <span className="grid min-w-0 flex-1">
            <span className="truncate font-medium">{board.name}</span>
            {/* The muted ink falls under 4.5:1 on the selected fill, so a marked or hovered row deepens it. */}
            <span
              className={cn(
                'truncate text-label font-normal text-muted-foreground group-hover/row:text-foreground/70 group-has-[button:focus-visible]/row:text-foreground/70',
                board.self && 'text-foreground/70',
              )}
            >
              {starting ? 'Starting…' : board.folder}
            </span>
          </span>
        </TooltipTrigger>
        {/* The full root, which the row shortens to ~ and truncates. */}
        <TooltipContent
          side="right"
          sideOffset={board.self ? SELF_ROW_TIP_OFFSET : ROW_TIP_OFFSET}
          className="wrap-anywhere"
        >
          {board.root}
        </TooltipContent>
      </Tooltip>
      {board.self ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`More for ${board.name}`}
            className="mr-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Ellipsis aria-hidden className="size-3.5" />
          </DropdownMenuTrigger>
          <ChromeMenuContent align="start" className="w-[190px]">
            <DropdownMenuItem
              className={MENU_ROW}
              onClick={() => onForget(board)}
            >
              Remove from list
            </DropdownMenuItem>
          </ChromeMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}
