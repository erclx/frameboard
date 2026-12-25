import {
  ChevronDown,
  ChevronRight,
  Frame,
  ListChevronsUpDown,
  Search,
} from 'lucide-react'
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useStore } from 'zustand'

import { RenameField } from '@/client/components/rename-field'
import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import {
  type FrameFlag,
  type Structure,
  structure,
} from '@/client/live/structure'
import { useUnseen } from '@/client/live/unseen'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import { UnseenDot } from '../changes/dot'
import { ActionTooltip } from '../chrome/action-tooltip'
import { DropLine } from '../chrome/drop-line'
import { useReorderMonitor, useReorderRow } from '../chrome/reorder'
import { type TreeEntry, treeOf, trees } from '../element/tree'
import { up } from '../element/walk'
import { type FrameGroup, groupsOf } from '../frame-order'
import { withDrawn } from '../geometry/write'
import { FrameRowMenu, LayersSpaceMenu } from '../menus/layers'
import { modeStore } from '../mode'
import { enterFrame } from '../play/entered'
import {
  type ElementKey,
  select,
  type SelectionState,
  selectionStore,
  toggle as toggleSelected,
  useSelection,
} from '../selection'
import {
  renameFrame,
  startFrameRename,
  stopFrameRename,
  useRenamingFrame,
} from '../structure/actions'
import { canvasView } from '../view'
import { ElementRows, PathChevron } from './element-rows'
import { reportRefusal } from './page-actions'
import { Highlighted } from './pages-list'
import { HIDDEN_TEXT, RowFlags } from './row-flags'
import { addsOne, spanTo } from './row-pick'
import { PanelSection } from './section'
import { SectionRow } from './section-rows'
import {
  changeOpenRows,
  elementRowKey,
  openRows,
  useOpenRows,
} from './tab-store'

interface LayersListProps {
  /** The ref of the page the list shows, which an empty page has no frame to name it by. */
  shown?: string
  /** The page's frames as the server sends them, bottom of the stack first. */
  frames: readonly FrameRecord[]
  /** The page's sections as the server sends them, bottom first, each naming the frames it holds. */
  sections?: readonly SectionRecord[]
  /** The server calls a row writes through, the board's own when absent. */
  calls?: Structure
}

const LIST = 'layers'
/** A section's frames restack among themselves alone, as their own list. */
const SECTION_LIST = 'layers:section:'
const inLayers = (list: string) =>
  list === LIST || list.startsWith(SECTION_LIST)
const NO_SECTIONS: readonly SectionRecord[] = []

/** A 24px target drawing a 20px fill, as the Pages header's buttons do. */
const HEADER_BUTTON =
  'group/target grid size-6 place-items-center text-muted-foreground outline-none hover:text-foreground aria-pressed:text-foreground'

const HEADER_FILL =
  'grid size-5 place-items-center rounded-md group-hover/target:bg-accent group-focus-visible/target:ring-3 group-focus-visible/target:ring-ring/50 group-aria-pressed/target:bg-accent'

/**
 * The page's frames top of the stack first. A hidden frame does not select,
 * since the next board would prune it, and a row restacks within its own group,
 * never into or out of a section.
 */
export function LayersList({
  shown,
  frames,
  sections = NO_SECTIONS,
  calls = structure,
}: LayersListProps) {
  const openPage = shown ?? pageOfFrames(frames)
  const expanded = useOpenRows(openPage)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const page = useSelection((state) => state.page)
  const selectedSections = useSelection((state) => state.sections)
  const selectedFrames = useSelection((state) => state.frames)
  const element = useSelection((state) => state.element ?? null)
  const members = useSelection((state) => state.elements)
  const held = (members ?? (element ? [element] : [])).map(({ index }) => index)
  const canWrite = useLive((state) => state.canWrite)
  useRevealSelected()
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  // Matches elements only in trees already held, since a search fetching every frame's tree is find's job.
  const heldTrees = useStore(trees.store, (state) =>
    needle ? state.byRef : null,
  )
  const elementHits = (frame: FrameRecord) =>
    needle && heldTrees ? matchingElements(heldTrees[frame.ref], needle) : []
  const groups = needle
    ? filterGroups(
        groupsOf(frames, sections),
        needle,
        (frame) => elementHits(frame).length > 0,
      )
    : groupsOf(frames, sections)
  const closeSearch = () => {
    setSearching(false)
    setQuery('')
  }

  // Group places count from the top and the server's index from the bottom, so land by a neighbor.
  const move = useCallback(
    (from: number, to: number, list: string) => {
      const group = groupsOf(frames, sections).find(
        (candidate) => listOf(candidate) === list,
      )
      const frame = group?.rows[from]
      if (!group || !frame) return
      const rest = group.rows.filter((row) => row.ref !== frame.ref)
      const stack = frames.filter((row) => row.ref !== frame.ref)
      const above = rest[to]
      const below = rest[to - 1]
      const index = above
        ? stack.findIndex((row) => row.ref === above.ref) + 1
        : below
          ? stack.findIndex((row) => row.ref === below.ref)
          : 0
      calls
        .orderFrame(frame.ref, index)
        .catch(reportRefusal(`Couldn't move ${frame.name}`))
    },
    [frames, sections, calls],
  )
  useReorderMonitor(inLayers, move)

  const sectionOpen = (group: FrameGroup) =>
    !group.section ||
    Boolean(needle) ||
    !collapsed.has(group.section.name) ||
    group.rows.some(
      (frame) =>
        selectedFrames.includes(frame.ref) || element?.frame === frame.ref,
    )
  // The rows a Shift range spans, in Layers order, a hidden frame never selecting.
  const shownRefs = groups
    .filter(sectionOpen)
    .flatMap((group) => group.rows)
    .filter((frame) => !frame.hidden)
    .map((frame) => frame.ref)
  const shownSections = groups.flatMap(({ section }) =>
    section ? [section.name] : [],
  )
  // Read at the click, since a click just before may not have rendered yet.
  const spanFrom = (frame: FrameRecord) => {
    const { page: current, frames: held } = selectionStore.getState()
    return current === pageOf(frame)
      ? spanTo(shownRefs, held.at(-1), frame.ref)
      : null
  }

  const isOpen = (key: string) => expanded.has(key)
  const toggle = (key: string) =>
    changeOpenRows(openPage, (open) => {
      const next = new Set(open)
      if (!next.delete(key)) next.add(key)
      return next
    })

  const frameRow = (frame: FrameRecord, index: number, list: string) => {
    const open = isOpen(frame.ref)
    // Under a search a frame lists the path to each matching element, open or not.
    const byElements = Boolean(needle) && elementHits(frame).length > 0
    const holdsElement = element?.frame === frame.ref
    const frameSelected =
      !holdsElement &&
      page === pageOf(frame) &&
      selectedFrames.includes(frame.ref)
    return (
      <FrameRow
        key={frame.ref}
        frame={frame}
        index={index}
        list={list}
        canWrite={canWrite}
        calls={calls}
        tint={frameSelected ? 'bg-primary/26' : undefined}
        spanFrom={spanFrom}
        needle={needle}
        chevron={
          needle ? (
            <PathChevron open={byElements} />
          ) : (
            <button
              type="button"
              aria-label={`${open ? 'Hide' : 'Show'} the elements of ${frame.name}`}
              aria-expanded={open}
              onClick={() => toggle(frame.ref)}
              className="-mr-1.5 -ml-[7px] grid size-6 shrink-0 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {open ? (
                <ChevronDown aria-hidden className="size-2.5" />
              ) : (
                <ChevronRight aria-hidden className="size-2.5" />
              )}
            </button>
          )
        }
      >
        {(needle ? byElements : open) ? (
          <ElementRows
            frame={frame}
            page={pageOf(frame)}
            selected={holdsElement ? held : []}
            isOpen={(index) => isOpen(elementRowKey(frame.ref, index))}
            toggle={(index) => toggle(elementRowKey(frame.ref, index))}
            needle={needle || undefined}
          />
        ) : null}
      </FrameRow>
    )
  }

  return (
    <section
      aria-labelledby="layers-heading"
      className="flex h-full min-h-0 flex-col"
    >
      <PanelSection id="layers-heading" title="Layers">
        <span className="flex gap-0.5">
          <ActionTooltip label="Search layers">
            <button
              type="button"
              aria-label="Search layers"
              aria-pressed={searching}
              onClick={() => (searching ? closeSearch() : setSearching(true))}
              className={HEADER_BUTTON}
            >
              <span className={HEADER_FILL}>
                <Search aria-hidden className="size-[13px]" />
              </span>
            </button>
          </ActionTooltip>
          <button
            type="button"
            aria-label="Collapse all layers"
            title="Collapse all layers"
            onClick={() => {
              changeOpenRows(openPage, () => new Set())
              setCollapsed(new Set(sections.map((section) => section.name)))
            }}
            className={HEADER_BUTTON}
          >
            <span className={HEADER_FILL}>
              <ListChevronsUpDown aria-hidden className="size-[15px]" />
            </span>
          </button>
        </span>
      </PanelSection>
      {searching ? (
        <div className="mx-2 mb-1.5 flex h-[26px] shrink-0 items-center gap-1.5 rounded-md bg-muted px-2 ring-[1.5px] ring-primary">
          <Search
            aria-hidden
            className="size-[13px] shrink-0 text-muted-foreground"
          />
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened by a click that asks for it
            autoFocus
            aria-label="Search layers"
            value={query}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              closeSearch()
            }}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
          />
          <span aria-hidden className="text-muted-foreground">
            Esc
          </span>
        </div>
      ) : null}
      {frames.length > 0 && needle && groups.length === 0 ? (
        <p className="px-3.5 py-1 text-muted-foreground">
          No layers on this page match {query.trim()}
        </p>
      ) : frames.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="px-3.5 py-1 text-muted-foreground">
            No frames on this page
          </p>
          <LayersSpaceMenu
            page={shown ?? ''}
            frames={frames}
            trigger={<div aria-hidden className="min-h-3 flex-1" />}
          />
        </div>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-1">
          {groups.map((group) => {
            const rows = group.rows.map((frame, index) =>
              frameRow(frame, index, listOf(group)),
            )
            if (!group.section) return rows
            const { section } = group
            return (
              <SectionRow
                key={`${SECTION_LIST}${section.name}`}
                section={section}
                page={pageOfFrames(frames)}
                listed={shownSections}
                open={sectionOpen(group)}
                onToggle={() =>
                  setCollapsed((shut) => {
                    const next = new Set(shut)
                    if (!next.delete(section.name)) next.add(section.name)
                    return next
                  })
                }
                selected={selectedSections?.includes(section.name) ?? false}
                canWrite={canWrite}
                calls={calls}
              >
                {rows}
              </SectionRow>
            )
          })}
          <LayersSpaceMenu
            page={shown ?? pageOfFrames(frames)}
            frames={frames}
            trigger={<li aria-hidden className="min-h-3 flex-1" />}
          />
        </ul>
      )}
    </section>
  )
}

interface FrameRowProps {
  frame: FrameRecord
  /** Its place in its group, counting from the top of the stack. */
  index: number
  /** The reorder list of its group, which a drag stays within. */
  list: string
  canWrite: boolean
  calls: Structure
  /** The selected tint, absent unless the frame itself is selected. */
  tint: string | undefined
  /** The frames a Shift-click on this row selects, or null to select it alone. */
  spanFrom: (frame: FrameRecord) => string[] | null
  /** The lowercased search, empty when the list is not filtered. */
  needle: string
  /** The expand toggle, kept apart from the row's own click. */
  chevron: ReactNode
  /** Its element rows, while open. */
  children: ReactNode
}

/** The flags a row sets, showOverflow being the inspector's. */
type RowFlag = Exclude<FrameFlag, 'showOverflow'>

const FLAG_VERBS: Record<RowFlag, readonly [string, string]> = {
  hidden: ['show', 'hide'],
  locked: ['unlock', 'lock'],
}

function FrameRow({
  frame,
  index,
  list,
  canWrite,
  calls,
  tint,
  spanFrom,
  needle,
  chevron,
  children,
}: FrameRowProps) {
  const row = useRef<HTMLLIElement>(null)
  const renaming = useRenamingFrame('layers') === frame.ref
  const claim = useLive((state) => state.claims[frame.ref])
  const unseen = useUnseen((state) => frame.ref in state.unseen)
  // A filtered list's places are not the stack's, so it never reorders.
  const edge = useReorderRow(row, {
    list,
    index,
    enabled: canWrite && !renaming && !needle,
  })

  const choose = (event: MouseEvent<HTMLButtonElement>) => {
    if (frame.hidden) return
    // Nothing selects in Play, so the row brings its frame in and enters it.
    if (modeStore.getState().mode === 'play') {
      const [drawn] = withDrawn([frame])
      if (drawn) canvasView.reveal(drawn.box)
      enterFrame(frame.ref)
      return
    }
    const span = event.shiftKey ? spanFrom(frame) : null
    if (span) select(selectionStore, pageOf(frame), span)
    else if (!event.shiftKey && addsOne(event)) {
      toggleSelected(selectionStore, pageOf(frame), frame.ref)
    } else select(selectionStore, pageOf(frame), [frame.ref])
    // A preview draws the frame wider than its stored box, so reveal what draws.
    const [drawn] = withDrawn([frame])
    if (drawn && selectionStore.getState().frames.includes(frame.ref)) {
      canvasView.reveal(drawn.box)
    }
  }
  const flag = (name: RowFlag, on: boolean) =>
    calls
      .flagFrames([frame.ref], name, on)
      .catch(
        reportRefusal(`Couldn't ${FLAG_VERBS[name][on ? 1 : 0]} ${frame.name}`),
      )
  const icon = (
    <Frame
      aria-hidden
      className={cn(
        'size-[13px] shrink-0',
        frame.hidden ? HIDDEN_TEXT : 'text-muted-foreground',
      )}
    />
  )

  return (
    <li
      ref={row}
      aria-label={frame.hidden ? `${frame.name}, hidden` : frame.name}
      className="relative mx-1.5"
    >
      <DropLine edge={edge} />
      {/* Clips the frame's rows to one rounded shape, so a tinted first or last row takes its corners, leaving the drop line outside it. */}
      <div className="flex flex-col overflow-hidden rounded-md">
        <FrameRowMenu
          frame={frame}
          page={pageOf(frame)}
          trigger={
            <div
              className={cn(
                'group flex h-[26px] items-center gap-1.5 pr-1 pl-2 text-foreground',
                frame.hidden && HIDDEN_TEXT,
                tint ?? 'hover:bg-accent',
              )}
            >
              {chevron}
              {renaming ? (
                <>
                  {icon}
                  {/* The slot takes the row's free width, so the hugging field leaves the trailing buttons at the edge. */}
                  <span className="flex min-w-0 flex-1">
                    <RenameField
                      hug
                      name={frame.name}
                      label={`Rename frame ${frame.name}`}
                      onCommit={(name) => {
                        stopFrameRename()
                        void renameFrame(frame, name, calls)
                      }}
                      onCancel={stopFrameRename}
                    />
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  aria-label={`Select ${frame.name}`}
                  onClick={choose}
                  onDoubleClick={() => {
                    if (canWrite) startFrameRename(frame.ref, 'layers')
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'F2' || !canWrite) return
                    event.preventDefault()
                    // The board's F2 renames in the inspector, so this row's keeps it here.
                    event.stopPropagation()
                    startFrameRename(frame.ref, 'layers')
                  }}
                  className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[5px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  {icon}
                  <span className="min-w-0 flex-1 truncate">
                    <Highlighted name={frame.name} needle={needle} />
                  </span>
                </button>
              )}
              {claim ? (
                <span
                  role="img"
                  aria-label={`${claim.tag} is editing`}
                  className="ml-auto size-[7px] shrink-0 rounded-full bg-claim shadow-[0_0_0_3px_color-mix(in_srgb,var(--claim)_25%,transparent)]"
                />
              ) : unseen ? (
                <UnseenDot />
              ) : null}
              <RowFlags
                name={frame.name}
                hidden={frame.hidden}
                locked={frame.locked}
                canWrite={canWrite}
                onHide={(hidden) => void flag('hidden', hidden)}
                onLock={(locked) => void flag('locked', locked)}
              />
            </div>
          }
        />
        {children}
      </div>
    </li>
  )
}

/**
 * The groups a search keeps: a section whose name matches with all its
 * frames, and otherwise each group's frames whose name or held elements
 * match, dropping a group left with none.
 */
function filterGroups(
  groups: readonly FrameGroup[],
  needle: string,
  matchesElements: (frame: FrameRecord) => boolean,
): FrameGroup[] {
  return groups.flatMap((group) => {
    if (group.section?.name.toLowerCase().includes(needle)) return [group]
    const rows = group.rows.filter(
      (frame) =>
        frame.name.toLowerCase().includes(needle) || matchesElements(frame),
    )
    return rows.length > 0 ? [{ ...group, rows }] : []
  })
}

/** The elements of a held tree whose name holds the search, none for a tree not held. */
function matchingElements(
  entry: TreeEntry | undefined,
  needle: string,
): number[] {
  if (entry?.status !== 'ready') return []
  return entry.tree.elements
    .filter((element) => element.name.toLowerCase().includes(needle))
    .map((element) => element.index)
}

function pageOf(frame: FrameRecord): string {
  return `${frame.project}/${frame.page}`
}

/** The page every frame in the list sits on, read off the first. */
function pageOfFrames(frames: readonly FrameRecord[]): string {
  const [first] = frames
  return first ? pageOf(first) : ''
}

/** The reorder list a group's rows drag within, a section's its own. */
function listOf(group: FrameGroup): string {
  return group.section ? `${SECTION_LIST}${group.section.name}` : LIST
}

/**
 * Opens the rows above the selected element on mount and on each new
 * selection, following the stores rather than rendering from them, so
 * collapsing all still closes them until the selection changes.
 */
function useRevealSelected(): void {
  useEffect(() => {
    let pending: { page: string; element: ElementKey } | null = null
    const reveal = () => {
      const target = pending
      if (!target) return
      const { frame, index, hash } = target.element
      const tree = treeOf(frame)
      const keys = [frame]
      // A tree of other bytes names other elements, so the reveal waits for its own.
      if (tree?.hash === hash) {
        pending = null
        for (
          let parent = up(tree.elements, index);
          typeof parent === 'number';
          parent = up(tree.elements, parent)
        ) {
          keys.push(elementRowKey(frame, parent))
        }
      }
      openRows(target.page, keys)
    }
    const onSelection = (state: SelectionState, previous?: SelectionState) => {
      if (!state.element || !state.page) return
      if (state.element === previous?.element) return
      pending = { page: state.page, element: state.element }
      reveal()
    }
    onSelection(selectionStore.getState())
    const stopSelection = selectionStore.subscribe(onSelection)
    const stopTrees = trees.store.subscribe(reveal)
    return () => {
      stopTrees()
      stopSelection()
    }
  }, [])
}
