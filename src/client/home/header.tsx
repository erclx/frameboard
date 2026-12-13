import {
  ChevronDown,
  LayoutGrid,
  List,
  Moon,
  PanelLeft,
  Plus,
  Sun,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { type Action, isEnabled, useActions } from '@/client/actions/registry'
import { ActionMenuItem, ChromeMenuContent } from '@/client/board/chrome/menu'
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import { cn } from '@/client/lib/cn'

import { Mark } from './mark'
import { toggleRail, useRailCollapsed } from './rail/collapse'
import { useOpenBoardName } from './rail/recent'

const IDS = [
  'home.layoutGrid',
  'home.layoutList',
  'project.new',
  'theme.toggle',
  'folder.create',
] as const

interface HomeHeaderProps {
  /** False on an empty board, which keeps the bar to the mark and the theme. */
  hasProjects: boolean
  /** True beside the board rail, which then holds the mark while the bar names the board. */
  rail?: boolean
}

/**
 * The bar across the home view: the mark, the
 * grid and list switch, New project, and the theme toggle. New project and
 * the theme wait on the rows that register `project.new` and `theme.toggle`.
 */
export function HomeHeader({ hasProjects, rail = false }: HomeHeaderProps) {
  const [grid, list, newProject, theme, newFolder] = useActions(IDS)
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-4 sm:px-6">
      {rail ? (
        <RailTitle />
      ) : (
        <span className="flex flex-1 cursor-default items-center gap-2 text-base font-semibold select-none">
          <Mark />
          Frameboard
        </span>
      )}
      {hasProjects ? (
        <>
          <div
            role="group"
            aria-label="Layout"
            className="flex rounded-lg bg-muted p-0.5"
          >
            <LayoutButton action={grid} label="Grid">
              <LayoutGrid aria-hidden className="size-3.5" />
            </LayoutButton>
            <LayoutButton action={list} label="List">
              <List aria-hidden className="size-3.5" />
            </LayoutButton>
          </div>
          <div className="flex">
            <NewProjectButton
              action={newProject}
              compact
              className="relative rounded-r-none focus-visible:z-10"
            />
            <NewMenu newProject={newProject} newFolder={newFolder} />
          </div>
        </>
      ) : null}
      <button
        type="button"
        aria-label={theme?.label ?? 'Theme'}
        title={theme?.label ?? 'Theme'}
        {...pressable(theme)}
        className="grid size-[26px] place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"
      >
        <Sun aria-hidden className="size-[15px] dark:hidden" />
        <Moon aria-hidden className="hidden size-[15px] dark:block" />
      </button>
    </header>
  )
}

/**
 * The rail's toggle beside the open board's name. Below `md` the rail is
 * always the strip, so the
 * toggle steps aside there.
 */
function RailTitle() {
  const collapsed = useRailCollapsed()
  const name = useOpenBoardName()
  const label = collapsed ? 'Expand boards' : 'Collapse boards'
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={!collapsed}
        onClick={toggleRail}
        className="hidden size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:grid"
      >
        <PanelLeft aria-hidden className="size-4" />
      </button>
      {/* Marked for the static shell, which writes the carried name here before React draws. */}
      <span
        data-board-name
        className="min-w-0 cursor-default truncate text-panel font-semibold select-none"
      >
        {name ?? ''}
      </span>
    </span>
  )
}

/**
 * The New project button, shared by the header and the empty home, on a fill
 * holding its white label at 4.5:1 in both themes, at rest and on hover.
 */
export function NewProjectButton({
  action,
  className,
  compact = false,
}: {
  action: Action | undefined
  className?: string
  /** Drops the label below `sm`, where the header has no room for it. */
  compact?: boolean
}) {
  return (
    <button
      type="button"
      aria-label="New project"
      {...pressable(action)}
      className={cn(
        'flex h-[30px] items-center gap-1.5 rounded-lg bg-primary-fill px-3 font-medium text-primary-foreground outline-none hover:bg-primary-fill-hover focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-primary-fill',
        className,
      )}
    >
      <Plus aria-hidden className="size-3.5" />
      <span className={cn('whitespace-nowrap', compact && 'hidden sm:inline')}>
        New project
      </span>
    </button>
  )
}

interface NewMenuProps {
  newProject: Action | undefined
  newFolder: Action | undefined
}

/**
 * The caret joined to New project per `new-folder-split-menu-960`, opening
 * New project and New folder, the way the Frame tool holds Frame and Section.
 * Its rows carry no key hint, since neither action binds a key.
 */
function NewMenu({ newProject, newFolder }: NewMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="More to add"
        className="relative grid h-[30px] w-[26px] place-items-center rounded-r-lg bg-primary-fill text-primary-foreground shadow-[inset_1px_0_0_color-mix(in_srgb,var(--background)_22%,transparent)] outline-none hover:bg-primary-fill-hover focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-primary-fill-hover"
      >
        <ChevronDown aria-hidden className="size-3" strokeWidth={2.25} />
      </DropdownMenuTrigger>
      <ChromeMenuContent align="end" className="w-[190px]">
        <ActionMenuItem action={newProject} label="New project" />
        <ActionMenuItem action={newFolder} label="New folder" />
      </ChromeMenuContent>
    </DropdownMenu>
  )
}

interface LayoutButtonProps {
  action: Action | undefined
  label: string
  children: ReactNode
}

function LayoutButton({ action, label, children }: LayoutButtonProps) {
  const on = action?.checked?.() ?? false
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      {...pressable(action)}
      className={cn(
        'grid h-[26px] w-7 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
        on && 'bg-card text-foreground ring-1 ring-border',
      )}
    >
      {children}
    </button>
  )
}

/** A button's disabled mark and click for an action that may not be registered yet. */
function pressable(action: Action | undefined) {
  const enabled = action ? isEnabled(action) : false
  return {
    'aria-disabled': enabled ? undefined : true,
    onClick: () => {
      if (action && enabled) action.run()
    },
  }
}
