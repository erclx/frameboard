import { useEffect, useRef, useState } from 'react'

import { RenameField } from '@/client/components/rename-field'
import { Button } from '@/client/components/ui/button'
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
import { type BoardActs, BoardMenu, BoardMore } from './board-menu'
import { useRailCollapsed } from './collapse'
import { type FolderDialogMode, OpenFolderDialog } from './open-folder-dialog'
import {
  type BoardPicks,
  clearRailSelection,
  extendRailSelection,
  loadRecent,
  loadRecentOnMount,
  opensNewTab,
  pickOnNewTabKey,
  renameBoard,
  renameOnKey,
  statusOf,
  stopBoardRename,
  useRailSelection,
  useRecentBoards,
  useRenamingBoard,
} from './recent'
import { BoardStrip, RunningDot } from './strip'

interface BoardRailProps {
  calls?: Servers
  /** The list to draw over the read one, null for none read yet, so the build draws it with no server. */
  boards?: RecentBoard[] | null
  /** The collapse to draw over the remembered one. */
  collapsed?: boolean
}

/**
 * The home view's left rail: every board served on
 * the machine as a 260px list, or as the 60px strip of initials once
 * collapsed or below `md`, with Open folder and New board at its foot.
 */
export function BoardRail({ calls = servers, ...handed }: BoardRailProps) {
  const remembered = useRailCollapsed()
  const read = useRecentBoards()
  const collapsed = handed.collapsed ?? remembered
  const boards = handed.boards === undefined ? read : handed.boards
  const selection = useRailSelection()
  const [starting, setStarting] = useState<string | null>(null)
  const [dialog, setDialog] = useState<FolderDialogMode | null>(null)

  useEffect(() => {
    void loadRecentOnMount(calls)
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

  // A field left open as the rail goes would open again on the way back.
  useEffect(() => stopBoardRename, [])

  const picks: BoardPicks = {
    starting,
    pick: (board, newTab) => {
      // A deleted folder would come back as an empty board, so its row starts nothing.
      if (board.missing || starting !== null) return
      // The open board is already here, and only a new tab opens it again.
      if (board.self && !newTab) return
      setStarting(board.root)
      void calls.start(board, { newTab }).then((opened) => {
        setStarting(null)
        // A refused pick or a new tab leaves this one here, on a list that may have moved.
        if (!opened || newTab) void loadRecent(calls)
      })
    },
  }
  const acts: BoardActs = {
    open: (board, newTab) => picks.pick(board, newTab),
    stop: async (board) => {
      await calls.stop(board)
      // A board another tab already stopped refuses, and the reread drops its dot either way.
      await loadRecent(calls)
    },
    forget: async (board) => {
      if (await calls.forget(board)) await loadRecent(calls)
    },
    forgetAll: async (group) => {
      for (const board of group) await calls.forget(board)
      clearRailSelection()
      await loadRecent(calls)
    },
  }

  useEffect(() => {
    if (selection.length === 0) return
    const clear = (event: KeyboardEvent) => {
      // An open menu takes its own Escape first.
      const inMenu =
        event.target instanceof Element && event.target.closest('[role="menu"]')
      if (event.key === 'Escape' && !inMenu) clearRailSelection()
    }
    document.addEventListener('keydown', clear)
    return () => document.removeEventListener('keydown', clear)
  }, [selection.length])
  // The app picks with its own system picker, which a web page cannot open.
  const inApp = navigator.userAgent.includes(DESKTOP_AGENT_TOKEN)
  const pickFolder = (mode: FolderDialogMode) =>
    inApp ? calls.systemPicker(mode) : setDialog(mode)
  const shown = boards ?? []
  const starter = shown.find((board) => board.root === starting)
  const group = shown.filter((board) => selection.includes(board.root))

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
        <p className="px-4 pt-1 pb-[5px] text-label font-medium text-muted-foreground">
          Boards
        </p>
        {/* The inset is the focus ring's 3px, which the scroll box would clip on the first and last rows. */}
        <ul className="grid min-h-0 content-start gap-0.5 overflow-y-auto px-2 py-[3px]">
          {shown.map((board) => (
            <BoardRow
              key={board.root}
              board={board}
              picks={picks}
              acts={acts}
              calls={calls}
              group={selection.includes(board.root) ? group : undefined}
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
        acts={acts}
        onOpenFolder={() => pickFolder('open')}
        onNewBoard={() => pickFolder('new')}
        className={collapsed ? 'flex' : 'flex md:hidden'}
      />
      <p role="status" className="sr-only">
        {starter
          ? `Starting ${starter.name}`
          : group.length > 1
            ? `${group.length} boards selected`
            : ''}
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

interface BoardRowProps {
  board: RecentBoard
  picks: BoardPicks
  acts: BoardActs
  calls: Servers
  /** The Shift selection this row is in, absent while it is out of it. */
  group?: readonly RecentBoard[]
}

/**
 * One board in the full rail, opening on a press, joining the selection on
 * Shift, and acting from its menu.
 */
function BoardRow({ board, picks, acts, calls, group }: BoardRowProps) {
  const starting = picks.starting === board.root
  const selected = group !== undefined
  const renaming = useRenamingBoard(board.root)
  const button = useRef<HTMLButtonElement>(null)
  // Set by the key that ends a rename, since a press elsewhere keeps its own focus.
  const endedByKey = useRef(false)
  useEffect(() => {
    if (renaming || !endedByKey.current) return
    endedByKey.current = false
    button.current?.focus()
  }, [renaming])
  if (renaming) {
    return (
      <li
        className="flex items-center gap-2.5 rounded-md bg-accent py-1 pr-2 pl-2.5"
        onKeyDownCapture={(event) => {
          endedByKey.current = event.key === 'Enter' || event.key === 'Escape'
        }}
      >
        <RunningDot running={board.running} />
        {/* The inset gives up what the field adds, so the row keeps its height with the folder line clear of the ring. */}
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex font-medium">
            <RenameField
              name={board.name}
              label={`Rename ${board.name}`}
              clearable
              onCommit={(title) => void renameBoard(board, title, calls)}
              onCancel={stopBoardRename}
            />
          </span>
          <span className="truncate text-label font-normal text-foreground/70">
            {board.folder}
          </span>
        </span>
      </li>
    )
  }
  const status = statusOf(board, starting)
  // A starting or missing row shows its state in place of its folder, so it reads aloud in that order too.
  const spoken =
    starting || board.missing
      ? [board.name, status, board.folder]
      : [board.name, board.folder, status]
  if (selected) spoken.push('selected')
  // The muted ink falls under 4.5:1 on the accent and selected fills, so a marked or hovered row deepens it.
  const ink = cn(
    'text-muted-foreground group-hover/row:text-foreground/70 group-has-[button:focus-visible]/row:text-foreground/70',
    (board.self || selected) && 'text-foreground/70',
  )
  const row = (
    <li
      className={cn(
        'group/row flex items-center gap-1 rounded-md hover:bg-accent has-[button:focus-visible]:bg-accent',
        board.self && 'bg-accent',
        selected &&
          'bg-primary/12 shadow-[inset_0_0_0_1px_var(--primary)] hover:bg-primary/16 has-[button:focus-visible]:bg-primary/16',
      )}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              ref={button}
              type="button"
              aria-current={board.self ? 'true' : undefined}
              aria-busy={starting || undefined}
              aria-label={spoken.join(', ')}
              onClick={(event) => {
                if (event.shiftKey) {
                  extendRailSelection(board)
                  return
                }
                const newTab = opensNewTab(event)
                if (!newTab) clearRailSelection()
                picks.pick(board, newTab)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.shiftKey) {
                  event.preventDefault()
                  extendRailSelection(board)
                  return
                }
                renameOnKey(event, board)
                pickOnNewTabKey(event, () => picks.pick(board, true))
              }}
              onAuxClick={(event) => {
                if (event.button === 1) picks.pick(board, true)
              }}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-[7px] pr-1 pl-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                (board.self || board.missing) && 'cursor-default',
              )}
            />
          }
        >
          <RunningDot running={board.running} starting={starting} />
          <span className="grid min-w-0 flex-1">
            <span
              className={cn(
                'truncate font-medium',
                board.missing && ['font-normal', ink],
              )}
            >
              {board.name}
            </span>{' '}
            <span className={cn('truncate text-label font-normal', ink)}>
              {starting
                ? 'Starting…'
                : board.missing
                  ? 'Folder not found'
                  : board.folder}
            </span>
          </span>
        </TooltipTrigger>
        {/* The full root, which the row shortens to ~ and truncates. */}
        <TooltipContent
          side="right"
          sideOffset={ROW_TIP_OFFSET}
          className="wrap-anywhere"
        >
          {board.root}
        </TooltipContent>
      </Tooltip>
      <BoardMore board={board} group={group} acts={acts} />
    </li>
  )
  return <BoardMenu board={board} group={group} acts={acts} trigger={row} />
}
