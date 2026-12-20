import { Check, PencilLine, Pin } from 'lucide-react'
import {
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useState,
} from 'react'
import { Link } from 'wouter'

import { findAction, isEnabled } from '@/client/actions/registry'
import { RenameField } from '@/client/components/rename-field'
import { UnseenCount } from '@/client/components/unseen-count'
import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import {
  clearSelection,
  focusProject,
  projectHref,
  projectLabel,
  renameProject,
  selectRange,
  stopProjectRename,
  toggleProject,
  useProjectSelected,
  useRenamingProject,
  useSelecting,
} from '@/client/projects/actions'
import { titledFolder } from '@/shared/names'
import type { ProjectRecord } from '@/shared/records/list'

import { ProjectMenu, ProjectMore } from './project-menu'
import { shownCards } from './rove'
import { FrameSkeleton } from './skeleton'

/** The thumbnail stamps a card's well draws in the theme shown. */
export type Captures = ComponentProps<typeof FrameSkeleton>['captures']

interface ProjectItemProps {
  project: ProjectRecord
  /** The one card the tab sequence holds, the focused one or else the first. */
  tabbable: boolean
  /** Stands in for the server's structure routes, as a test's server does. */
  calls: Structure | undefined
  /** How many of the project's frames an agent changed unseen, counted after the name. */
  unseen: number
  pinned: boolean
  /** The time "last edited" counts back from. */
  now: number
}

/** The frame a project card and a folder card share. */
export const CARD =
  'block overflow-hidden rounded-xl border border-border bg-card text-card-foreground outline-none hover:border-transparent hover:ring-2 hover:ring-primary focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-primary data-popup-open:border-transparent data-popup-open:ring-2 data-popup-open:ring-primary data-selected:border-transparent data-selected:ring-2 data-selected:ring-primary in-data-drop-over:border-transparent'

/** The columns a list row and the list's header share. */
export const ROW_COLUMNS =
  'grid-cols-[48px_1fr] sm:grid-cols-[48px_1fr_160px_160px]'

/** The look a list row takes, a project's or a folder's. */
export const ROW =
  'grid h-12 items-center px-4 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset data-popup-open:ring-2 data-popup-open:ring-primary data-popup-open:ring-inset data-selected:ring-2 data-selected:ring-primary data-selected:ring-inset'

/** The grey of a list row's times, deepened on hover since it falls under 4.5:1 on the hover fill. */
const ROW_TIME = 'text-muted-foreground group-hover/row:text-foreground/70'

/**
 * A project's card in the grid, with its corner buttons per
 * `card-hover-buttons-720`.
 */
export function ProjectCard({
  project,
  tabbable,
  calls,
  unseen,
  pinned,
  now,
  captures,
}: ProjectItemProps & { captures: Captures }) {
  const renaming = useRenamingProject(project.name) !== null
  return (
    // The radius is the card's, since a drop over the card rings this wrapper.
    <div className="group/project relative rounded-xl">
      <ProjectLink
        project={project}
        tabbable={tabbable}
        calls={calls}
        className={CARD}
      >
        <span
          aria-hidden
          className="m-1.5 block h-[150px] overflow-hidden rounded-lg bg-background p-3.5"
        >
          <FrameSkeleton
            project={project}
            captures={captures}
            className="size-full"
          />
        </span>
        <span className="flex flex-col px-3 pt-1.5 pb-3">
          <ProjectName
            project={project}
            calls={calls}
            type="text-panel"
            unseen={unseen}
            pinned={pinned}
            folderHint
          />
          <Edited project={project} now={now} prefix="Edited " />
        </span>
      </ProjectLink>
      {renaming ? null : (
        <ProjectCorner project={project} pinned={pinned} calls={calls} />
      )}
      {/* Over the well's corner, where #606's check sat, the box's 16px at 12px in. */}
      <ProjectBox project={project} className="absolute top-2 left-2" />
    </div>
  )
}

/** One of the corner's buttons, per `card-hover-buttons-720`. */
const CORNER_BUTTON =
  'grid size-[22px] place-items-center rounded-md bg-card text-foreground shadow-[0_0_0_1px_var(--border)] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-accent'

interface ProjectCornerProps {
  project: ProjectRecord
  pinned: boolean
  calls: Structure | undefined
}

/**
 * A card's corner buttons, outside the tab sequence so one Tab still leaves the
 * cards, revealed by keyboard focus alone, since closing the menu refocuses More.
 */
function ProjectCorner({ project, pinned, calls }: ProjectCornerProps) {
  const canWrite = useLive((state) => state.canWrite)
  const label = projectLabel(project)
  const run = (id: string) => {
    focusProject(project.name)
    const action = findAction(id)
    if (action && isEnabled(action)) action.run()
  }
  return (
    <span
      data-project-corner
      className="absolute top-3 right-3 flex gap-[3px] opacity-0 group-hover/project:opacity-100 group-has-focus-visible/project:opacity-100 has-data-popup-open:opacity-100"
    >
      {canWrite ? (
        <button
          type="button"
          aria-label={`Rename ${label}`}
          tabIndex={-1}
          onClick={() => run('project.rename')}
          className={CORNER_BUTTON}
        >
          <PencilLine aria-hidden className="size-3" />
        </button>
      ) : null}
      <button
        type="button"
        aria-label={`Pin ${label}`}
        aria-pressed={pinned}
        tabIndex={-1}
        onClick={() => run('project.pin')}
        className={cn(CORNER_BUTTON, pinned && 'text-primary')}
      >
        <Pin aria-hidden className="size-3" />
      </button>
      <ProjectMore
        project={project.name}
        label={label}
        calls={calls}
        className={CORNER_BUTTON}
      />
    </span>
  )
}

/** A project's row in the list. */
export function ProjectRow({
  project,
  tabbable,
  calls,
  unseen,
  pinned,
  now,
  className,
}: ProjectItemProps & { className?: string }) {
  const canWrite = useLive((state) => state.canWrite)
  const selecting = useSelecting()
  return (
    <div className="group/project group/row relative">
      <ProjectLink
        project={project}
        tabbable={tabbable}
        calls={calls}
        // Tint and drop ring read past the wrapper, so the box beside the link keeps both.
        className={cn(
          ROW,
          ROW_COLUMNS,
          'group-hover/project:bg-accent [[data-drop-over]>div>&]:ring-2 [[data-drop-over]>div>&]:ring-primary [[data-drop-over]>div>&]:ring-inset',
          className,
        )}
      >
        <Mini
          project={project}
          // The box stands in the thumbnail's cell whenever it shows.
          className={
            !canWrite
              ? undefined
              : selecting
                ? 'invisible'
                : 'group-hover/project:invisible group-has-focus-visible/project:invisible pointer-coarse:invisible'
          }
        />
        <ProjectName
          project={project}
          calls={calls}
          type="font-medium"
          unseen={unseen}
          pinned={pinned}
          className="pr-4"
        />
        {/* Below sm the row keeps its name, so a narrow window never scrolls sideways. */}
        <span className="hidden truncate sm:block">
          <Edited project={project} now={now} prefix="" />
        </span>
        <span className="hidden sm:block">
          <Created project={project} />
        </span>
      </ProjectLink>
      {/* The row's own grid laid over it, so the box lands on the thumbnail cell at any indent. */}
      <span
        className={cn(
          'pointer-events-none absolute inset-0 grid items-center px-4',
          ROW_COLUMNS,
          className,
        )}
      >
        <ProjectBox project={project} className="pointer-events-auto ml-1" />
      </span>
    </div>
  )
}

interface ProjectLinkProps {
  project: ProjectRecord
  tabbable: boolean
  calls: Structure | undefined
  className: string
  children: ReactNode
}

/**
 * A card or row opening its project, no longer a link while renaming, so the
 * field's clicks and keys stay in the field.
 */
function ProjectLink({
  project,
  tabbable,
  calls,
  className,
  children,
}: ProjectLinkProps) {
  const renaming = useRenamingProject(project.name) !== null
  const selected = useProjectSelected(project.name)
  const canWrite = useLive((state) => state.canWrite)
  if (renaming) return <div className={className}>{children}</div>
  return (
    <ProjectMenu
      project={project.name}
      calls={calls}
      trigger={
        <Link
          href={projectHref(project)}
          data-project-link
          data-project={project.name}
          data-selected={selected || undefined}
          // One card sits in the tab sequence, so Tab leaves the set in one press.
          tabIndex={tabbable ? 0 : -1}
          onFocus={() => focusProject(project.name)}
          // In capture, since the link's own handler returns on any modifier before calling ours.
          onClickCapture={(event: MouseEvent<HTMLElement>) => {
            if (event.button !== 0 || event.altKey) return
            if (event.ctrlKey || event.metaKey) return
            if (event.shiftKey) {
              // Chromium opens a Shift-clicked link in a new window.
              event.preventDefault()
              selectRange(shownCards(event.currentTarget), project.name)
              return
            }
            clearSelection(project.name)
          }}
          onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
            if (event.key === ' ' && !modified(event) && canWrite) {
              // Held back, since Space on a link scrolls the page.
              event.preventDefault()
              toggleProject(project.name)
              return
            }
            if (event.key === 'Enter' && event.shiftKey) {
              event.preventDefault()
              selectRange(shownCards(event.currentTarget), project.name)
              return
            }
            const id = CARD_KEYS[event.key]
            if (!id) return
            focusProject(project.name)
            const action = findAction(id)
            if (action && isEnabled(action)) action.run()
            event.preventDefault()
          }}
          className={className}
        >
          {children}
          {selected ? <span className="sr-only">, selected</span> : null}
        </Link>
      }
    />
  )
}

/** Where a box shows before anything is selected, per the card group it sits in. */
const BOX_REVEAL = {
  project:
    'opacity-0 group-hover/project:opacity-100 group-has-focus-visible/project:opacity-100 pointer-coarse:opacity-100',
  folder:
    'opacity-0 group-hover/folder:opacity-100 group-has-focus-visible/folder:opacity-100 pointer-coarse:opacity-100',
} as const

interface SelectBoxProps {
  /** The name a screen reader hears after Select, the card's title. */
  label: string
  selected: boolean
  onToggle: () => void
  /** The card group whose hover and focus reveal the box. */
  reveal: keyof typeof BOX_REVEAL
  className?: string
}

/**
 * Adds a project or a folder to the selection or drops it, beside the card
 * rather than in it. Out of the tab sequence, since Space on the card toggles it.
 */
export function SelectBox({
  label,
  selected,
  onToggle,
  reveal,
  className,
}: SelectBoxProps) {
  const canWrite = useLive((state) => state.canWrite)
  const selecting = useSelecting()
  if (!canWrite) return null
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-label={`Select ${label}`}
      tabIndex={-1}
      // Home clears the selection on a press outside the cards, which this marker exempts.
      data-project-corner
      onClick={onToggle}
      className={cn(
        // 24px to press, drawing a 16px box, and 44px under a touch pointer.
        'group/box relative grid size-6 place-items-center rounded-md outline-none before:absolute before:inset-0 pointer-coarse:before:-inset-2.5 focus-visible:ring-2 focus-visible:ring-ring/50',
        selecting ? 'opacity-100' : BOX_REVEAL[reveal],
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-4 place-items-center rounded',
          selected
            ? 'bg-primary text-primary-foreground'
            : 'border-[1.5px] border-muted-foreground bg-card group-hover/box:border-foreground',
        )}
      >
        {selected ? <Check className="size-3" strokeWidth={3} /> : null}
      </span>
    </button>
  )
}

/** A project's box, toggling the project. */
function ProjectBox({
  project,
  className,
}: {
  project: ProjectRecord
  className?: string
}) {
  const selected = useProjectSelected(project.name)
  return (
    <SelectBox
      label={projectLabel(project)}
      selected={selected}
      onToggle={() => toggleProject(project.name)}
      reveal="project"
      className={className}
    />
  )
}

function modified(event: KeyboardEvent): boolean {
  return event.shiftKey || event.ctrlKey || event.metaKey || event.altKey
}

/** The actions a key runs on the focused card, Enter opening it as a link does. */
const CARD_KEYS: Readonly<Record<string, string>> = {
  F2: 'project.rename',
  Delete: 'project.delete',
  Backspace: 'project.delete',
}

interface ProjectNameProps {
  project: ProjectRecord
  calls: Structure | undefined
  /** The name's type, which the rename field takes too. */
  type: string
  unseen: number
  pinned: boolean
  /** Added to the name's line, such as the list cell's gap before Edited. */
  className?: string
  /** Shows the folder the typed title lands in under the field, which a card has room for. */
  folderHint?: boolean
}

/**
 * The project's name, or the field renaming it with the reason its last name
 * was refused. The field sits in the name's own line box, so the card or row
 * keeps its height while it is open.
 */
function ProjectName({
  project,
  calls,
  type,
  unseen,
  pinned,
  className,
  folderHint = false,
}: ProjectNameProps) {
  const renaming = useRenamingProject(project.name)
  if (!renaming) {
    return (
      <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
        <span className={cn('truncate', type)} title={projectLabel(project)}>
          {projectLabel(project)}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          {pinned ? (
            <Pin
              role="img"
              aria-label="Pinned"
              className="size-[13px] shrink-0 fill-current text-foreground"
            />
          ) : null}
          <UnseenCount count={unseen} />
        </span>
      </span>
    )
  }
  return (
    <TitleField
      key={renaming.attempt}
      project={project}
      draft={renaming.draft}
      refusal={renaming.refusal}
      calls={calls}
      type={type}
      folderHint={folderHint}
    />
  )
}

interface TitleFieldProps {
  project: ProjectRecord
  draft: string
  refusal: string | null
  calls: Structure | undefined
  type: string
  folderHint: boolean
}

/**
 * The field renaming a project by its title, with the reason its last title
 * was refused under it, or else the folder the typed title lands in, per
 * `name-title-720`. Keyed by the attempt, so a refused field opens afresh.
 */
function TitleField({
  project,
  draft,
  refusal,
  calls,
  type,
  folderHint,
}: TitleFieldProps) {
  const [typed, setTyped] = useState(draft)
  const taken = useLive((state) => state.board?.projects)
  const folder = titledFolder(
    project.name,
    typed,
    (taken ?? []).map((each) => each.name),
  )
  return (
    <span className={cn('flex min-w-0 flex-col', type)}>
      <span className="flex h-lh items-center pl-1.5">
        <RenameField
          name={draft}
          label={`Rename project ${projectLabel(project)}`}
          onCommit={(title) => void renameProject(project.name, title, calls)}
          onCancel={stopProjectRename}
          onType={setTyped}
        />
      </span>
      {refusal ? (
        <span
          role="alert"
          className="mt-1 text-label font-normal text-destructive"
        >
          {refusal}
        </span>
      ) : folderHint ? (
        <span className="mt-1 truncate text-label font-normal text-muted-foreground">
          Folder <code className="font-mono text-[10px]">{folder}</code>
        </span>
      ) : null}
    </span>
  )
}

/** The row's small mark, being the card's skeleton at the size of a list row. */
function Mini({
  project,
  className,
}: {
  project: ProjectRecord
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'block h-[22px] w-8 overflow-hidden rounded bg-background p-[5px]',
        className,
      )}
    >
      <FrameSkeleton project={project} className="size-full" />
    </span>
  )
}

/** "Edited" counted back from `now`, the full time on hover. */
export function Edited({
  project,
  now,
  prefix,
}: {
  project: Pick<ProjectRecord, 'modifiedAt'>
  now: number
  prefix: string
}) {
  return (
    <span
      data-edited
      className={cn('truncate text-body', ROW_TIME)}
      title={new Date(project.modifiedAt).toLocaleString()}
    >
      {prefix}
      {formatAgo(Date.parse(project.modifiedAt), now)}
    </span>
  )
}

/** The day the project was made, empty for one made before the time was recorded. */
function Created({ project }: { project: ProjectRecord }) {
  if (!project.createdAt) return <span />
  const created = new Date(project.createdAt)
  return (
    <time
      dateTime={project.createdAt}
      className={cn('text-body', ROW_TIME)}
      title={created.toLocaleString()}
    >
      {formatDay(created)}
    </time>
  )
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

function formatAgo(then: number, now: number): string {
  const seconds = Math.max(0, (now - then) / 1000)
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (seconds >= size) return format.format(-Math.floor(seconds / size), unit)
  }
  return 'just now'
}

/** The local day as `YYYY-MM-DD`, as the list's date column prints it. */
function formatDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
