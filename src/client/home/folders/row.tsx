import { ChevronRight, Folder } from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'

import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import {
  clearSelection,
  focusFolder,
  folderCard,
  selectRange,
  toggleFolder,
  useFolderSelected,
  useRenamingFolder,
  useSelecting,
} from '@/client/projects/actions'

import { Edited, ROW, ROW_COLUMNS, SelectBox } from '../project-card'
import { holdSelectSpace, runFolderKey, shownCards } from '../rove'
import type { HomeFolder } from './entries'
import { FolderMenu } from './menu'
import { FolderName } from './name'
import { useTitleClick } from './title-click'

interface FolderRowProps {
  folder: HomeFolder
  /** Whether the row shows its members under it. */
  open: boolean
  onToggle: () => void
  /** The one row the tab sequence holds, the focused one or else the first. */
  tabbable: boolean
  unseen: number
  /** Whether this browser pinned the folder. */
  pinned: boolean
  now: number
  calls: Structure | undefined
  /** The member rows, drawn under the folder's while it is open. */
  children: ReactNode
}

/**
 * A folder's row per `22-list-fix.png`, Edited reading its newest member, and
 * its members indented under a guide line while open.
 */
export function FolderRow({
  folder,
  open,
  onToggle,
  tabbable,
  unseen,
  pinned,
  now,
  calls,
  children,
}: FolderRowProps) {
  const renaming = useRenamingFolder(folder.key) !== null
  const selected = useFolderSelected(folder.key)
  const selecting = useSelecting()
  const canWrite = useLive((state) => state.canWrite)
  // An empty folder has nothing to show under it, so its row never expands.
  const empty = folder.projects.length === 0
  const expanded = open && !empty
  const expand = () => {
    if (!empty) onToggle()
  }
  const titleClick = useTitleClick(expand)
  const cells = (
    <>
      <span className="flex items-center gap-1 text-muted-foreground">
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 transition-transform motion-reduce:transition-none',
            expanded && 'rotate-90',
            empty && 'invisible',
          )}
        />
        <Folder
          aria-hidden
          className={cn(
            'size-[22px] shrink-0',
            // The box stands in the icon's place whenever it shows, leaving the chevron.
            !renaming &&
              canWrite &&
              (selecting
                ? 'invisible'
                : 'group-hover/folder:invisible group-has-focus-visible/folder:invisible pointer-coarse:invisible'),
          )}
          strokeWidth={1.6}
        />
      </span>
      <span className="flex min-w-0 items-center gap-2 pr-4">
        <FolderName
          folder={folder}
          calls={calls}
          type="font-medium"
          unseen={unseen}
          pinned={pinned}
          className="min-w-0 flex-1"
        />
        {renaming ? null : (
          <span className="shrink-0 rounded-full bg-muted px-[7px] text-label text-muted-foreground">
            {folder.projects.length}
            <span className="sr-only"> projects</span>
          </span>
        )}
      </span>
      <span className="hidden truncate sm:block">
        {folder.modifiedAt === null ? null : (
          <Edited
            project={{ modifiedAt: folder.modifiedAt }}
            now={now}
            prefix=""
          />
        )}
      </span>
      <span className="hidden sm:block" />
    </>
  )
  const className = cn(ROW, ROW_COLUMNS, 'w-full text-left')
  return (
    <>
      {renaming ? (
        <div className={cn('group/row', className)}>{cells}</div>
      ) : (
        <div className="group/folder group/row relative">
          <FolderMenu
            folder={folder}
            calls={calls}
            onOpen={expand}
            withOpen={!open && !empty}
            withNew
            trigger={
              <button
                type="button"
                data-project-link
                data-folder={folder.key}
                data-selected={selected || undefined}
                aria-expanded={empty ? undefined : open}
                tabIndex={tabbable ? 0 : -1}
                onFocus={() => focusFolder(folder.key)}
                onClick={(event) => {
                  if (event.shiftKey) {
                    selectRange(
                      shownCards(event.currentTarget),
                      folderCard(folder.key),
                    )
                    return
                  }
                  clearSelection(folderCard(folder.key))
                  if (!titleClick(event)) expand()
                }}
                onKeyUp={holdSelectSpace}
                onKeyDown={(event: KeyboardEvent) => {
                  if (
                    !empty &&
                    ((event.key === 'ArrowRight' && !open) ||
                      (event.key === 'ArrowLeft' && open))
                  ) {
                    event.preventDefault()
                    event.stopPropagation()
                    expand()
                    return
                  }
                  runFolderKey(event, folder.key)
                }}
                // Tint and drop ring read past the wrapper, so the box beside the button keeps both.
                className={cn(
                  className,
                  'group-hover/folder:bg-accent [[data-drop-over]>div>&]:ring-2 [[data-drop-over]>div>&]:ring-primary [[data-drop-over]>div>&]:ring-inset',
                )}
              >
                {cells}
                {selected ? <span className="sr-only">, selected</span> : null}
              </button>
            }
          />
          {/* The row's own grid laid over it, so the box lands on the icon. */}
          <span
            className={cn(
              'pointer-events-none absolute inset-0 grid items-center px-4',
              ROW_COLUMNS,
            )}
          >
            <SelectBox
              label={folder.name}
              selected={selected}
              onToggle={() => toggleFolder(folder.key)}
              reveal="folder"
              className="pointer-events-auto ml-5"
            />
          </span>
        </div>
      )}
      {expanded ? (
        <ul
          aria-label={folder.name}
          className="relative border-t border-border before:absolute before:inset-y-0 before:left-[26px] before:w-px before:bg-border"
        >
          {children}
        </ul>
      ) : null}
    </>
  )
}
