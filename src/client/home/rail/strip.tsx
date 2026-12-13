import { FolderOpen, Plus } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/client/components/ui/tooltip'
import { cn } from '@/client/lib/cn'
import type { RecentBoard } from '@/client/servers/servers'

import { Mark } from '../mark'
import { type BoardActs, BoardMenu } from './board-menu'
import { initialsOf } from './initials'
import {
  type BoardPicks,
  opensNewTab,
  pickOnNewTabKey,
  statusOf,
} from './recent'

interface BoardStripProps {
  boards: readonly RecentBoard[]
  picks: BoardPicks
  acts: BoardActs
  onOpenFolder: () => void
  onNewBoard: () => void
  className?: string
}

/**
 * The collapsed rail: a 60px strip of board
 * initials, each with its running mark, and a hover naming the board and
 * its folder, so switching stays one click while collapsed.
 */
export function BoardStrip({
  boards,
  picks,
  acts,
  onOpenFolder,
  onNewBoard,
  className,
}: BoardStripProps) {
  return (
    <nav
      aria-label="Boards"
      className={cn(
        'sticky top-0 h-dvh w-[60px] shrink-0 flex-col items-center gap-2.5 border-r border-border bg-sidebar py-3',
        className,
      )}
    >
      <span className="mb-2.5 grid h-8 place-items-center">
        <Mark />
      </span>
      <ul className="grid min-h-0 content-start justify-items-center gap-2.5 overflow-y-auto p-1">
        {boards.map((board) =>
          board.self ? (
            <li key={board.root}>
              <Initial board={board} picks={picks} />
            </li>
          ) : (
            <BoardMenu
              key={board.root}
              board={board}
              acts={acts}
              trigger={
                <li>
                  <Initial board={board} picks={picks} />
                </li>
              }
            />
          ),
        )}
      </ul>
      <div className="mt-auto grid justify-items-center gap-1">
        <StripButton label="Open folder…" onClick={onOpenFolder}>
          <FolderOpen aria-hidden className="size-4" />
        </StripButton>
        <StripButton label="New board…" onClick={onNewBoard}>
          <Plus aria-hidden className="size-4" />
        </StripButton>
      </div>
    </nav>
  )
}

function Initial({ board, picks }: { board: RecentBoard; picks: BoardPicks }) {
  const starting = picks.starting === board.root
  return (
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
              'relative grid size-9 place-items-center rounded-lg bg-input text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
              board.self &&
                'cursor-default bg-accent text-foreground shadow-[inset_0_0_0_1.5px_var(--ring)]',
              board.missing &&
                'cursor-default bg-transparent font-medium shadow-[inset_0_0_0_1px_var(--border)] hover:text-muted-foreground',
            )}
          />
        }
      >
        {initialsOf(board.name)}
        <RunningDot
          running={board.running}
          starting={starting}
          className="absolute -right-0.5 -bottom-0.5"
        />
      </TooltipTrigger>
      <TooltipContent side="right" className="grid gap-0.5">
        <span className="font-medium">{board.name}</span>
        <span className="wrap-anywhere opacity-80">{board.root}</span>
      </TooltipContent>
    </Tooltip>
  )
}

function StripButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The running mark, a filled neutral dot for a running board and a hollow
 * one for a stopped board, both in the muted ink so each holds 3:1.
 */
export function RunningDot({
  running,
  starting = false,
  className,
}: {
  running: boolean
  starting?: boolean
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'box-border size-[7px] shrink-0 rounded-full border-[1.5px] border-muted-foreground',
        running ? 'bg-muted-foreground' : 'bg-sidebar',
        starting && 'motion-safe:animate-pulse',
        className,
      )}
    />
  )
}
