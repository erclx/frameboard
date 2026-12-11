import { ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react'
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { RenameField } from '@/client/components/rename-field'
import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import type { TreeElement } from '@/shared/records/elements'
import type { FrameRecord } from '@/shared/records/list'

import { DropLine } from '../chrome/drop-line'
import { useReorderMonitor, useReorderRow } from '../chrome/reorder'
import { flagElements } from '../element/flags'
import { useShownTree } from '../element/tree'
import { hoverElement, unhoverElement, useHovered } from '../hover'
import { writeElement } from '../inspector/element/write'
import { ElementRowMenu } from '../menus/layers'
import { moveElementTo } from '../place/write'
import {
  type ElementKey,
  selectedElements,
  selectElement,
  selectElements,
  selectionStore,
  toggleElement,
} from '../selection'
import { elementGlyph } from './layer-glyphs'
import { Highlighted } from './pages-list'
import { landsAfter, outdentAnchor } from './row-drop'
import { HIDDEN_TEXT, RowFlags } from './row-flags'
import { addsOne, spanTo } from './row-pick'

/** How far each level of nesting moves a row in, past the frame row's own 8 px. */
const INDENT = 14
const FRAME_INSET = 8
/** The chevron slot and the gap ahead of a row's icon, past its indent. */
const ICON_LEAD = 16

/** The reorder list a frame's children of one parent share, so a row drops only beside its siblings. */
function siblingList(frame: string, parent: number | null): string {
  return `elements\n${frame}\n${parent ?? ''}`
}

/** The block containers a row drop nests another element inside, never a leaf, text, or phrasing element. */
const NESTS_IN = new Set([
  'div',
  'section',
  'main',
  'article',
  'aside',
  'header',
  'footer',
  'nav',
  'figure',
  'form',
  'li',
])

function holdsDrop(element: TreeElement): boolean {
  return !element.textOnly && NESTS_IN.has(element.tag)
}

interface ElementRowsProps {
  frame: FrameRecord
  /** The page the frame sits on, which a row click selects on. */
  page: string
  /** The selected elements' indices in this frame, empty when none is. */
  selected: readonly number[]
  /** Whether the row of the element at this index shows its children. */
  isOpen: (index: number) => boolean
  toggle: (index: number) => void
  /** A lowercased search, which lists the path to each matching element alone, ancestors muted, with no reorder. */
  needle?: string
}

/**
 * A frame's element rows, read from the server's tree so a culled frame lists
 * them too. A row drags among its siblings, or onto the middle of a
 * container's row, which nests it there as the last child.
 */
export function ElementRows({
  frame,
  page,
  selected,
  isOpen,
  toggle,
  needle,
}: ElementRowsProps) {
  const { tree, refused } = useShownTree(frame.ref)
  const canWrite = useLive((state) => state.canWrite)
  const hovered = useHovered()
  const [renaming, setRenaming] = useState<number | null>(null)
  const prefix = siblingList(frame.ref, null)
  const watches = useCallback(
    (list: string) => list.startsWith(prefix),
    [prefix],
  )
  const move = useCallback(
    (from: number, to: number, list: string) => {
      const element = tree?.elements.filter(
        (candidate) => siblingList(frame.ref, candidate.parent) === list,
      )[from]
      if (!tree || !element) return
      const key = { frame: frame.ref, index: element.index, hash: tree.hash }
      void moveElementTo(page, key, () => to)
    },
    [tree, frame.ref, page],
  )
  const nest = useCallback(
    (from: number, list: string, target: Record<string | symbol, unknown>) => {
      const element = tree?.elements.filter(
        (candidate) => siblingList(frame.ref, candidate.parent) === list,
      )[from]
      const into = target.nestIndex
      if (!tree || !element || typeof into !== 'number') return
      const key = { frame: frame.ref, index: element.index, hash: tree.hash }
      void moveElementTo(page, key, (place) => place, { into })
    },
    [tree, frame.ref, page],
  )
  const outdent = useCallback(
    (from: number, list: string, target: Record<string | symbol, unknown>) => {
      const element = tree?.elements.filter(
        (candidate) => siblingList(frame.ref, candidate.parent) === list,
      )[from]
      const after = target.afterIndex
      if (!tree || !element || typeof after !== 'number') return
      const key = { frame: frame.ref, index: element.index, hash: tree.hash }
      void moveElementTo(page, key, (place) => place, { after })
    },
    [tree, frame.ref, page],
  )
  useReorderMonitor(watches, move, nest, outdent)
  if (refused !== null) {
    return (
      <Notice depth={1} title={refused}>
        This frame cannot be addressed
      </Notice>
    )
  }
  if (!tree) return <Notice depth={1}>Reading elements</Notice>
  const rows = needle
    ? pathRows(tree.elements, needle)
    : visibleRows(tree.elements, isOpen)
  if (rows.length === 0) return <Notice depth={1}>No elements</Notice>
  const parents = new Set(tree.elements.map((element) => element.parent))
  const places = siblingPlaces(tree.elements)
  const { elements } = tree
  const unseen = unseenIndexes(tree.elements)
  const { hash } = tree
  const keyOf = (index: number) => ({ frame: frame.ref, index, hash })
  const pick = (index: number, event: PickEvent) => {
    // Read at the click, since a click just before may not have rendered yet.
    const state = selectionStore.getState()
    const anchor = selectedElements(state).at(-1)
    const span =
      event.shiftKey && state.page === page && anchor?.frame === frame.ref
        ? spanTo(
            rows.map(({ element }) => element.index),
            anchor.index,
            index,
          )
        : null
    if (span) selectElements(selectionStore, page, span.map(keyOf))
    else if (!event.shiftKey && addsOne(event)) {
      toggleElement(selectionStore, page, keyOf(index))
    } else selectElement(selectionStore, page, keyOf(index))
  }
  return (
    <ul aria-label={`Elements of ${frame.name}`}>
      {rows.map(({ element, depth, onPath }) => (
        <ElementRow
          key={element.index}
          page={page}
          element={element}
          elementKey={keyOf(element.index)}
          pick={(event) => pick(element.index, event)}
          depth={depth}
          place={places.get(element.index) ?? 0}
          list={siblingList(frame.ref, element.parent)}
          open={isOpen(element.index)}
          holds={parents.has(element.index)}
          nests={holdsDrop(element)}
          outdentTo={
            needle
              ? null
              : outdentAnchor(elements, element.index, isOpen(element.index))
          }
          elements={elements}
          frameLists={prefix}
          unseen={unseen.has(element.index)}
          toggle={() => toggle(element.index)}
          tint={
            selected.includes(element.index)
              ? 'bg-primary/26'
              : hovered?.frame === frame.ref &&
                  hovered.hash === hash &&
                  hovered.index === element.index
                ? 'bg-accent'
                : 'hover:bg-accent'
          }
          isSelected={selected.includes(element.index)}
          canWrite={canWrite}
          renaming={renaming === element.index}
          setRenaming={(on) => setRenaming(on ? element.index : null)}
          needle={onPath ? '' : (needle ?? '')}
          filtered={Boolean(needle)}
          onPath={onPath}
        />
      ))}
    </ul>
  )
}

type PickEvent = Pick<MouseEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>

interface ElementRowProps {
  page: string
  element: TreeElement
  elementKey: ElementKey
  /** Selects the row as a click with these keys asks. */
  pick: (event: PickEvent) => void
  depth: number
  /** Its place among its siblings, which a drop counts in. */
  place: number
  list: string
  open: boolean
  /** True when it holds elements, which gives it a chevron. */
  holds: boolean
  /** True when a row dropped on its middle nests inside it. */
  nests: boolean
  /** The element a row dropped past this one's bottom edge, left of its content, lands right after, null for none. */
  outdentTo: number | null
  /** The frame's tree, which a dragged row's list and place name an element of. */
  elements: readonly TreeElement[]
  /** What every sibling list of this frame starts with, ending on a newline so no frame whose name extends this one's matches, which a nesting drop must come from. */
  frameLists: string
  /** True when it or an element holding it is hidden, which dims the row. */
  unseen: boolean
  toggle: () => void
  tint: string
  isSelected: boolean
  canWrite: boolean
  renaming: boolean
  setRenaming: (on: boolean) => void
  /** The lowercased search this row's name matches, empty when it is not marked. */
  needle: string
  /** True under a search, which draws each chevron as the open path it shows rather than a toggle. */
  filtered: boolean
  /** True for an ancestor a search shows only on the way to a match, which mutes it. */
  onPath: boolean
}

function ElementRow({
  page,
  element,
  elementKey: key,
  pick,
  depth,
  place,
  list,
  open,
  holds,
  nests,
  outdentTo,
  elements,
  frameLists,
  unseen,
  toggle,
  tint,
  isSelected,
  canWrite,
  renaming,
  setRenaming,
  needle,
  filtered,
  onPath,
}: ElementRowProps) {
  const row = useRef<HTMLLIElement>(null)
  const [nestOver, setNestOver] = useState(false)
  const nestIndex = key.index
  const { frame: hoverFrame, index: hoverIndex, hash: hoverHash } = key
  // A row that goes while the pointer rests on it hears no leave.
  useEffect(
    () => () =>
      unhoverElement({ frame: hoverFrame, index: hoverIndex, hash: hoverHash }),
    [hoverFrame, hoverIndex, hoverHash],
  )
  const nest = useMemo(
    () =>
      nests
        ? {
            accepts: (source: Record<string | symbol, unknown>) =>
              typeof source.list === 'string' &&
              source.list.startsWith(frameLists) &&
              !(source.list === list && source.index === place),
            onOver: setNestOver,
            data: { nestIndex },
          }
        : undefined,
    [nests, frameLists, list, place, nestIndex],
  )
  const [outdentOver, setOutdentOver] = useState(false)
  const inset = FRAME_INSET + depth * INDENT
  const outdent = useMemo(
    () =>
      outdentTo === null
        ? undefined
        : {
            accepts: (source: Record<string | symbol, unknown>) => {
              if (
                typeof source.list !== 'string' ||
                typeof source.index !== 'number' ||
                !source.list.startsWith(frameLists)
              ) {
                return false
              }
              const moved = elements.filter(
                (candidate) =>
                  `${frameLists}${candidate.parent ?? ''}` === source.list,
              )[source.index]
              return (
                moved !== undefined &&
                landsAfter(elements, moved.index, outdentTo)
              )
            },
            inset: inset + ICON_LEAD,
            onOver: setOutdentOver,
            data: { afterIndex: outdentTo },
          },
    [outdentTo, frameLists, elements, inset],
  )
  const edge = useReorderRow(row, {
    list,
    index: place,
    enabled: canWrite && !renaming && !filtered,
    nest,
    outdent,
  })
  const icon = (
    <RowGlyph
      icon={elementGlyph(element)}
      selected={isSelected}
      unseen={unseen}
    />
  )
  return (
    <ElementRowMenu
      page={page}
      element={key}
      trigger={
        <li
          ref={row}
          aria-label={unseen ? `${element.name}, hidden` : undefined}
          className={cn(
            'group relative flex h-[26px] items-center gap-1.5 pr-1 text-foreground',
            unseen && HIDDEN_TEXT,
            onPath && !unseen && 'text-muted-foreground',
            tint,
            nestOver && 'ring-1 ring-primary ring-inset',
          )}
          style={{ paddingLeft: FRAME_INSET + depth * INDENT }}
          // A held button is a drag passing over, and a press may start one, so neither marks.
          onPointerEnter={(event) => {
            if (event.buttons === 0) hoverElement(key)
          }}
          onPointerLeave={() => unhoverElement(key)}
          onPointerDown={() => unhoverElement(key)}
        >
          {/* One level out, the line starts where the parent's row content does. */}
          <DropLine
            edge={edge}
            left={(outdentOver ? inset - INDENT : inset) - 2}
          />
          {filtered ? (
            <PathChevron open={onPath} />
          ) : holds ? (
            <button
              type="button"
              aria-label={`${open ? 'Hide' : 'Show'} what ${element.name} holds`}
              aria-expanded={open}
              onClick={toggle}
              className="-mr-1.5 -ml-[7px] grid size-6 shrink-0 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {open ? (
                <ChevronDown aria-hidden className="size-2.5" />
              ) : (
                <ChevronRight aria-hidden className="size-2.5" />
              )}
            </button>
          ) : (
            <span aria-hidden className="w-2.5 shrink-0" />
          )}
          {renaming ? (
            <>
              {icon}
              {/* The slot takes the row's free width, so the hugging field leaves the buttons at the edge. */}
              <span className="flex min-w-0 flex-1">
                <RenameField
                  hug
                  name={element.name}
                  label={`Rename ${element.name}`}
                  onCommit={(name) => {
                    setRenaming(false)
                    void writeElement(page, key, {
                      kind: 'attribute',
                      name: 'data-name',
                      value: name,
                    })
                  }}
                  onCancel={() => setRenaming(false)}
                />
              </span>
            </>
          ) : (
            <button
              type="button"
              aria-current={isSelected ? 'true' : undefined}
              onClick={pick}
              onDoubleClick={() => {
                if (canWrite) setRenaming(true)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'F2' || !canWrite) return
                event.preventDefault()
                // The board's own F2 renames the selected frame, which this row's frame is.
                event.stopPropagation()
                setRenaming(true)
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
              {icon}
              <span className="min-w-0 flex-1 truncate" title={element.name}>
                <Highlighted name={element.name} needle={needle} />
              </span>
            </button>
          )}
          <RowFlags
            name={element.name}
            hidden={element.hidden === true}
            locked={element.locked === true}
            canWrite={canWrite}
            onHide={(on) => void flagElements(page, [key], 'hidden', on)}
            onLock={(on) => void flagElements(page, [key], 'locked', on)}
          />
        </li>
      }
    />
  )
}

/** A search's chevron, drawn open on a row it shows the way through and as a gap on a match. */
export function PathChevron({ open }: { open: boolean }) {
  return open ? (
    <span
      aria-hidden
      className="-mr-1.5 -ml-[7px] grid size-6 shrink-0 place-items-center text-muted-foreground"
    >
      <ChevronDown className="size-2.5" />
    </span>
  ) : (
    <span aria-hidden className="w-2.5 shrink-0" />
  )
}

function RowGlyph({
  icon: Icon,
  selected,
  unseen,
}: {
  icon: LucideIcon
  selected: boolean
  unseen: boolean
}) {
  return (
    <Icon
      aria-hidden
      className={cn(
        'size-[13px] shrink-0',
        selected
          ? 'text-primary'
          : unseen
            ? HIDDEN_TEXT
            : 'text-muted-foreground',
      )}
    />
  )
}

function Notice({
  depth,
  title,
  children,
}: {
  depth: number
  title?: string
  children: string
}) {
  return (
    <p
      title={title}
      className="flex h-[26px] items-center truncate pr-2 text-muted-foreground"
      style={{ paddingLeft: FRAME_INSET + depth * INDENT + 16 }}
    >
      {children}
    </p>
  )
}

/** Each element's place among the children of its parent, by index. */
function siblingPlaces(elements: readonly TreeElement[]): Map<number, number> {
  const counts = new Map<number | null, number>()
  const places = new Map<number, number>()
  for (const element of elements) {
    const place = counts.get(element.parent) ?? 0
    places.set(element.index, place)
    counts.set(element.parent, place + 1)
  }
  return places
}

/** The elements drawing nothing for a hide on them or on one holding them. */
function unseenIndexes(elements: readonly TreeElement[]): Set<number> {
  const unseen = new Set<number>()
  for (const { index, parent, hidden } of elements) {
    if (hidden || (parent !== null && unseen.has(parent))) unseen.add(index)
  }
  return unseen
}

/**
 * The rows a search shows, in tree order: each element whose name holds the
 * needle, and the elements holding one, marked as on the path.
 */
function pathRows(
  elements: readonly TreeElement[],
  needle: string,
): { element: TreeElement; depth: number; onPath: boolean }[] {
  const byIndex = new Map(elements.map((element) => [element.index, element]))
  const matches = new Set<number>()
  const path = new Set<number>()
  for (const element of elements) {
    if (!element.name.toLowerCase().includes(needle)) continue
    matches.add(element.index)
    for (
      let parent = element.parent;
      parent !== null && !path.has(parent);
      parent = byIndex.get(parent)?.parent ?? null
    ) {
      path.add(parent)
    }
  }
  const depthOf = new Map<number, number>()
  const rows: { element: TreeElement; depth: number; onPath: boolean }[] = []
  for (const element of elements) {
    const matched = matches.has(element.index)
    if (!matched && !path.has(element.index)) continue
    const depth =
      element.parent === null ? 1 : (depthOf.get(element.parent) ?? 0) + 1
    depthOf.set(element.index, depth)
    rows.push({ element, depth, onPath: !matched })
  }
  return rows
}

/** The rows an open path shows, in tree order, each with its depth below the frame row. */
function visibleRows(
  elements: readonly TreeElement[],
  isOpen: (index: number) => boolean,
): { element: TreeElement; depth: number; onPath: boolean }[] {
  const depthOf = new Map<number, number>()
  const rows: { element: TreeElement; depth: number; onPath: boolean }[] = []
  for (const element of elements) {
    if (element.parent === null) {
      depthOf.set(element.index, 1)
      rows.push({ element, depth: 1, onPath: false })
      continue
    }
    const parentDepth = depthOf.get(element.parent)
    // A row whose parent is hidden or closed stays out, and so do its own children.
    if (parentDepth === undefined || !isOpen(element.parent)) continue
    depthOf.set(element.index, parentDepth + 1)
    rows.push({ element, depth: parentDepth + 1, onPath: false })
  }
  return rows
}
