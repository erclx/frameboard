import { Ellipsis } from 'lucide-react'
import { type ReactElement, type ReactNode, useRef } from 'react'

import { type Action, isEnabled, useActions } from '@/client/actions/registry'
import { useKeyboardOpen } from '@/client/components/menu-keyboard'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/client/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import { cn } from '@/client/lib/cn'
import type { Structure } from '@/client/live/structure'
import {
  clearSelection,
  focusFolder,
  projectStore,
  useActsOnSet,
} from '@/client/projects/actions'

import { SetItems } from '../project-menu'
import type { HomeFolder } from './entries'

const IDS = [
  'folder.open',
  'folder.rename',
  'folder.ungroup',
  'folder.pin',
  'folder.new',
  'folder.delete',
] as const

interface FolderMenuProps {
  folder: HomeFolder
  /** The card or row the menu opens on, which keeps focus when it closes. */
  trigger: ReactElement
  /** Opens the folder in place of `folder.open`, as a list row does by expanding. */
  onOpen?: () => void
  /** Leaves Open out, as on a list row already expanded. */
  withOpen?: boolean
  /** Adds New project, as a list row has no header to hold a button. */
  withNew?: boolean
  /** Stands in for the server's structure routes, as a test's server does. */
  calls?: Structure
}

/**
 * A folder's right-click menu per `folders-menu-inline-720`, running the
 * `folder.*` actions on the folder it opened from.
 */
export function FolderMenu({
  folder,
  trigger,
  onOpen,
  withOpen = true,
  withNew = false,
  calls,
}: FolderMenuProps) {
  const content = useRef<HTMLDivElement>(null)
  const keyboard = useKeyboardOpen(content)
  const set = useActsOnSet({ folder: folder.key })
  return (
    <ContextMenu
      onOpenChange={(opened) => {
        if (opened) openOn(folder.key)
      }}
      onOpenChangeComplete={keyboard.onOpenChangeComplete}
    >
      <ContextMenuTrigger render={trigger} onKeyDown={keyboard.onKeyDown} />
      <ContextMenuContent ref={content}>
        {set ? (
          <SetItems calls={calls} />
        ) : (
          <FolderItems
            folder={folder}
            onOpen={onOpen}
            withOpen={withOpen}
            withNew={withNew}
          />
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Focuses the folder a menu opens on, clearing a selection it sits outside,
 * since the menu then acts on it alone.
 */
function openOn(key: string): void {
  if (!projectStore.getState().selectedFolders.includes(key)) clearSelection()
  focusFolder(key)
}

interface FolderMoreProps {
  folder: HomeFolder
  /** Leaves Open out, as the open folder's own header does. */
  open?: boolean
  className?: string
  calls?: Structure
}

/**
 * The ⋯ button opening the folder menu under it, which a card shows on hover
 * and focus and the open folder's header always shows.
 */
export function FolderMore({
  folder,
  open = true,
  className,
  calls,
}: FolderMoreProps) {
  const set = useActsOnSet({ folder: folder.key })
  return (
    <DropdownMenu
      onOpenChange={(opened) => {
        if (opened) openOn(folder.key)
      }}
    >
      <DropdownMenuTrigger
        aria-label={`Folder actions for ${folder.name}`}
        className={cn(
          'inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-card text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-accent data-popup-open:text-foreground',
          className,
        )}
      >
        <Ellipsis aria-hidden className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-50 rounded-[10px] text-xs shadow-[0_12px_40px_rgba(0,0,0,.3)] ring-border"
      >
        {set ? (
          <SetItems calls={calls} />
        ) : (
          <FolderItems folder={folder} withOpen={open} />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The folder's items, an empty one's leaving out Ungroup and naming no projects in Delete. */
function FolderItems({
  folder,
  onOpen,
  withOpen = true,
  withNew = false,
}: {
  folder: HomeFolder
  onOpen?: () => void
  withOpen?: boolean
  withNew?: boolean
}) {
  const [open, rename, ungroup, pin, add, remove] = useActions(IDS)
  const empty = folder.projects.length === 0
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuLabel>Folder</ContextMenuLabel>
        {withOpen ? (
          <MenuItem action={open} run={onOpen} keyHint="↵" keyName="Enter">
            Open
          </MenuItem>
        ) : null}
        <MenuItem action={rename} keyHint="F2" keyName="F2">
          Rename
        </MenuItem>
        {empty ? null : <MenuItem action={ungroup}>Ungroup</MenuItem>}
        {withNew ? <MenuItem action={add}>New project</MenuItem> : null}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <MenuItem action={pin}>{pin?.checked?.() ? 'Unpin' : 'Pin'}</MenuItem>
      <ContextMenuSeparator />
      <MenuItem action={remove} variant="destructive">
        {empty ? 'Delete folder' : 'Delete folder and its projects'}
      </MenuItem>
    </>
  )
}

interface MenuItemProps {
  /** Undefined until the home view registers it, which shows the item disabled. */
  action: Action | undefined
  /** Runs in place of the action. */
  run?: () => void
  children: ReactNode
  /** The key cap drawn at the row's end. */
  keyHint?: string
  /** The key a screen reader announces, since the cap may be a symbol. */
  keyName?: string
  variant?: 'default' | 'destructive'
}

function MenuItem({
  action,
  run,
  children,
  keyHint,
  keyName,
  variant,
}: MenuItemProps) {
  return (
    <ContextMenuItem
      variant={variant}
      disabled={!action || !isEnabled(action)}
      aria-keyshortcuts={keyName}
      onClick={() => (run ? run() : action?.run())}
    >
      {children}
      {keyHint ? (
        <ContextMenuShortcut aria-hidden>{keyHint}</ContextMenuShortcut>
      ) : null}
    </ContextMenuItem>
  )
}
