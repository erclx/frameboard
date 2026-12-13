import { Ellipsis } from 'lucide-react'
import { type ReactElement, useRef } from 'react'

import { useKeyboardOpen } from '@/client/components/menu-keyboard'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/client/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import { toast } from '@/client/components/ui/toast'
import type { RecentBoard } from '@/client/servers/servers'

/** What a board's menu runs, which the rail owns. */
export interface BoardActs {
  open: (board: RecentBoard, newTab: boolean) => void
  stop: (board: RecentBoard) => void
  forget: (board: RecentBoard) => void
  /** Removes several boards from the list in one go. */
  forgetAll: (boards: readonly RecentBoard[]) => void
}

interface BoardMenuProps {
  board: RecentBoard
  /** The Shift selection the board belongs to, which the menu acts on together when it holds two or more. */
  group?: readonly RecentBoard[]
  acts: BoardActs
  /** The row or initial the menu opens on, which keeps focus when it closes. */
  trigger: ReactElement
}

/** A board's right-click menu, opened on the row or initial and on Shift+F10 from it. */
export function BoardMenu({ board, group, acts, trigger }: BoardMenuProps) {
  const content = useRef<HTMLDivElement>(null)
  const keyboard = useKeyboardOpen(content)
  return (
    <ContextMenu onOpenChangeComplete={keyboard.onOpenChangeComplete}>
      <ContextMenuTrigger render={trigger} onKeyDown={keyboard.onKeyDown} />
      <ContextMenuContent ref={content}>
        <BoardItems board={board} group={group} acts={acts} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The ⋯ on a rail row, opening the same items under it. */
export function BoardMore({
  board,
  group,
  acts,
}: Omit<BoardMenuProps, 'trigger'>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`More for ${board.name}`}
        className="mr-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Ellipsis aria-hidden className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-50 rounded-[10px] text-xs shadow-[0_12px_40px_rgba(0,0,0,.3)] ring-border"
      >
        <BoardItems board={board} group={group} acts={acts} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The menu's items once for both triggers. A board whose folder is gone
 * offers only Remove from list, since it cannot open, stop, or be copied to,
 * and a selection of several offers only their removal together.
 */
function BoardItems({
  board,
  group = [],
  acts,
}: Omit<BoardMenuProps, 'trigger'>) {
  if (group.length > 1) {
    return (
      <ContextMenuGroup>
        <ContextMenuLabel>{group.length} boards</ContextMenuLabel>
        <ContextMenuItem onClick={() => acts.forgetAll(group)}>
          Remove {group.length} from list
        </ContextMenuItem>
      </ContextMenuGroup>
    )
  }
  const remove = (
    <ContextMenuItem onClick={() => acts.forget(board)}>
      Remove from list
    </ContextMenuItem>
  )
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuLabel className="truncate">{board.name}</ContextMenuLabel>
        {board.missing ? null : (
          <>
            <ContextMenuItem onClick={() => acts.open(board, false)}>
              Open
            </ContextMenuItem>
            <ContextMenuItem onClick={() => acts.open(board, true)}>
              Open in new tab
            </ContextMenuItem>
            {board.running ? (
              <ContextMenuItem onClick={() => acts.stop(board)}>
                Stop
              </ContextMenuItem>
            ) : null}
          </>
        )}
      </ContextMenuGroup>
      {board.missing ? (
        remove
      ) : (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => copyPath(board)}>
            Copy path
          </ContextMenuItem>
          <ContextMenuSeparator />
          {remove}
        </>
      )}
    </>
  )
}

function copyPath(board: RecentBoard): void {
  navigator.clipboard.writeText(board.root).then(
    () =>
      toast.add({
        title: 'Copied path',
        description: board.root,
        type: 'success',
      }),
    () =>
      toast.add({
        title: "Couldn't copy the path",
        description: 'The browser refused the clipboard. Try again.',
        type: 'error',
      }),
  )
}
