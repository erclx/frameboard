import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from 'zustand'

import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import { useFrameTheme } from '@/client/theme/store'
import type { MemberMeasure } from '@/shared/frame-bridge/live-element'
import { pageBox } from '@/shared/frame-device'
import type { FrameRecord } from '@/shared/records/list'

import { follow, subscribe } from '../bridge/channel'
import { followFrame, shownHashOf } from '../bridge/shown'
import { useIsCovered } from '../frame-still'
import type { Box } from '../geometry/box'
import { OUTLINE, screen, sizeLabel } from '../geometry/draw'
import { CHIP, OVERLAY_Z } from '../geometry/overlay'
import { usePendingBox } from '../geometry/write'
import { hoverStore, useHovered } from '../hover'
import { carriedFrom } from '../inspector/element/write'
import { useMode } from '../mode'
import { carriedStore } from '../place/tool'
import { usePreview } from '../preview/store'
import { type ElementKey, selectedElements, useSelection } from '../selection'
import { useAltHeld } from './alt-held'
import { Distances } from './distances'
import { groupBounds, type GroupMember, scalesAsGroup } from './group'
import { heldStore, holdOutline } from './held'
import { hasBox, useGhosts, useMeasures } from './measures'
import { useLiveMedia } from './media'
import { MediaBar } from './media-bar'
import { ModelHandles } from './model-handles/handles'
import { isNewText, newTextStore } from './new-text'
import {
  drawsOverflow,
  droppedOnLeave,
  paintedIndexes,
  pictureUrl,
} from './overflow'
import { rotatingStore } from './rotate'
import { editingTextStore } from './text-in-place'
import { useElementTree, useHolder } from './tree'
import { TurnSurface } from './turn-surface'

const CORNERS = [
  { left: 0, top: 0 },
  { left: '100%', top: 0 },
  { left: 0, top: '100%' },
  { left: '100%', top: '100%' },
] as const

/**
 * Below this many of the frame's own pixels on either side, a selected
 * element draws no corner marks, which would sit over its content. A corner
 * drag still resizes it, since the gestures find a corner by position.
 */
const MARKS_MIN = 24

/** A member's outline inside a group's box, thinner so the group reads as one. */
const MEMBER_OUTLINE = `${screen(1)} solid var(--primary)`

/** How far the selection outline sits off the element, and the edit ring further off, in screen pixels. */
const OUTLINE_OFFSET = 2
const EDIT_OFFSET = 3

/** The `--primary` line's own width, as `OUTLINE` draws it. */
const OUTLINE_WIDTH = 1.5

/**
 * The 1 px light line just outside a selection's `--primary` outline, so the
 * outline reads on a dark fill as on a light one.
 */
function Hairline({ offset }: { offset: number }) {
  const reach = screen(offset + OUTLINE_WIDTH + 1)
  return (
    <span
      data-element-hairline
      aria-hidden
      className="pointer-events-none absolute border-solid border-white/90"
      style={{
        inset: `calc(0px - ${reach})`,
        borderWidth: screen(1),
      }}
    />
  )
}

interface ElementOverlayProps {
  /** The page's shown frames, which the selected element's frame is found among. */
  frames: readonly FrameRecord[]
  /** The canvas layer holding the frames' iframes. */
  container: HTMLElement | null
}

/**
 * What draws past each frame's edge: a dashed ghost a press takes, for a
 * selected frame under the Move tool, and a still picture in every ghost and on
 * a frame showing overflow. Mounted before the frames, so labels draw over it.
 */
export function ElementGhosts({ frames, container }: ElementOverlayProps) {
  const selected = useSelection((state) => state.frames)
  // Play scrolls an entered page and shows frames as they ship, so it draws neither.
  const editing = useMode((state) => state.mode === 'edit')
  const moving = useMode((state) => state.tool === 'move')
  if (!editing) return null
  return frames.map((frame) => {
    const ghosted = moving && selected.includes(frame.ref)
    if (!drawsOverflow(frame) || !(ghosted || frame.showOverflow)) return null
    return (
      <FrameGhosts
        key={frame.ref}
        frame={frame}
        others={frames}
        ghosted={ghosted}
        container={container}
      />
    )
  })
}

interface FrameGhostsProps {
  frame: FrameRecord
  /** Every shown frame of the page, this one among them. */
  others: readonly FrameRecord[]
  /** Whether its elements draw as ghosts, or as pictures alone. */
  ghosted: boolean
  container: HTMLElement | null
}

/** One frame's elements past its edge, each in document order so the topmost ghost draws last. */
function FrameGhosts({ frame, others, ghosted, container }: FrameGhostsProps) {
  const overflow = useGhosts(container, frame.ref)
  const pending = usePendingBox(frame.ref)
  const theme = useFrameTheme(frame.ref)
  const version = useLive(
    ({ reloads, kept }) => (reloads[frame.ref] ?? 0) - (kept[frame.ref] ?? 0),
  )
  // The route lays a frame out at its stored width, so a previewed one has no picture.
  const previewed = usePreview(frame.ref) !== undefined
  const out = useStore(carriedStore, (state) => state.out)
  // Outlives each ghost, which a reload of the frame's page unmounts.
  const [drawn] = useState(() => new Map<number, string>())
  if (!overflow) return null
  const page = pageBox(pending ?? frame.box, frame.device, frame.turn)
  const painted = paintedIndexes(overflow.ghosts)
  return overflow.ghosts.map(({ index, box, locked }) => {
    const key = { frame: frame.ref, index, hash: overflow.hash }
    // A picture over another frame would read as that frame's own.
    const bare =
      !frame.showOverflow &&
      others.some(
        (other) =>
          other.ref !== frame.ref && overlaps(drawnAt(box, page), other.box),
      )
    const picture =
      painted.has(index) && !previewed && !bare
        ? pictureUrl(key, frame.box, theme, version)
        : null
    // Out over bare canvas, the drop ghost draws its box instead.
    if (sameKey(key, out)) return null
    // A lock leaves the picture the frame shows past its edge, and no ghost to press.
    const pressed = ghosted && !locked
    if (!pressed && !(picture && frame.showOverflow)) return null
    return (
      <Ghost
        key={index}
        element={key}
        box={box}
        page={page}
        ghosted={pressed}
        order={frame.order}
        picture={picture}
        bare={bare}
        drawn={drawn}
      />
    )
  })
}

interface GhostProps {
  element: ElementKey
  /** The element's box in the frame's own pixels. */
  box: Box
  /** The frame's page on the canvas. */
  page: Box
  ghosted: boolean
  /** The frame's place in the stack, which a picture alone keeps. */
  order: number
  picture: string | null
  /** Draws its outline alone, with no tint standing in for a picture. */
  bare: boolean
  /** The last picture each ghost of the frame loaded, by its element's index. */
  drawn: Map<number, string>
}

/**
 * One element past its frame's edge. The ghost's attributes stand only on a
 * ghosted one, since `ghostAt` takes a press on whatever carries them.
 */
function Ghost({
  element,
  box,
  page,
  ghosted,
  order,
  picture,
  bare,
  drawn,
}: GhostProps) {
  const [loaded, setLoaded] = useState(drawn.get(element.index) ?? null)
  // The last picture stands in until the next one loads.
  const pictures =
    picture === null
      ? []
      : [...new Set(loaded === null ? [picture] : [loaded, picture])]
  return (
    <div
      {...(ghosted
        ? {
            'data-element-ghost': '',
            'data-ghost-frame': element.frame,
            'data-ghost-index': element.index,
            'data-ghost-hash': element.hash,
          }
        : {})}
      className={cn(
        'pointer-events-none absolute',
        ghosted &&
          !bare &&
          (picture === null || loaded === null) &&
          'bg-primary/28',
      )}
      style={{
        left: page.x + box.x,
        top: page.y + box.y,
        width: box.width,
        height: box.height,
        ...(ghosted
          ? {
              outline: `${screen(1.5)} dashed var(--primary)`,
              outlineOffset: screen(2),
            }
          : {}),
        clipPath: outsideOf(box, page),
        zIndex: ghosted ? OVERLAY_Z : order,
      }}
    >
      {pictures.map((src) => (
        // Keyed by its address, so the one that loads stays and the last one goes.
        <img
          key={src}
          ref={droppedOnLeave}
          src={src}
          alt=""
          draggable={false}
          className={cn(
            'block size-full max-w-none',
            src !== (loaded ?? picture) && 'invisible absolute inset-0',
          )}
          onLoad={() => {
            if (src !== picture) return
            drawn.set(element.index, src)
            setLoaded(src)
          }}
        />
      ))}
    </div>
  )
}

/** An element's box in its frame's pixels, as it draws on the canvas. */
function drawnAt(box: Box, page: Box): Box {
  return { ...box, x: page.x + box.x, y: page.y + box.y }
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  )
}

/**
 * A clip showing an element's box and its outline only past its frame's
 * edge: a ring wider than the outline reaches, less the frame's viewport in
 * the element's own coordinates, cut out by the even-odd rule.
 */
function outsideOf(box: Box, frame: Box): string {
  const pad = screen(8)
  const near = `calc(0px - ${pad})`
  const far = `calc(100% + ${pad})`
  const x0 = `${-box.x}px`
  const y0 = `${-box.y}px`
  const x1 = `${frame.width - box.x}px`
  const y1 = `${frame.height - box.y}px`
  return `polygon(evenodd, ${near} ${near}, ${far} ${near}, ${far} ${far}, ${near} ${far}, ${near} ${near}, ${x0} ${y0}, ${x0} ${y1}, ${x1} ${y1}, ${x1} ${y0}, ${x0} ${y0})`
}

/**
 * The selected element's outline, chip, and corner marks, or several's group
 * box, drawn from the live box and nothing while the frame shows other bytes.
 * The marks take no pointer, since the gestures find them by position.
 */
export function ElementOverlay({ frames, container }: ElementOverlayProps) {
  const element = useSelection((state) => state.element ?? null)
  const members = useSelection((state) => state.elements)
  const several = (members?.length ?? 0) > 1 ? members : undefined
  return (
    <>
      <HoverOutline frames={frames} container={container} />
      <ParentOutline frames={frames} container={container} />
      {several ? (
        <GroupOutline
          elements={several}
          frames={frames}
          container={container}
        />
      ) : (
        <ElementOutline
          element={element}
          frames={frames}
          container={container}
        />
      )}
    </>
  )
}

/** The hovered element's line, thinner than a selection's and with nothing on it. */
const HOVER_OUTLINE = `${screen(1)} solid var(--primary)`

/** The dotted line on each of the hovered element's direct children, and on the selection's parent. */
const CHILD_OUTLINE = `${screen(1)} dotted var(--primary)`

/** A 1 px line the overlay draws, each under a selection's outline, which a hover beside it never covers. */
const LINES = {
  hover: {
    mark: { 'data-element-hover': '' },
    outline: HOVER_OUTLINE,
    zIndex: OVERLAY_Z - 1,
  },
  child: {
    mark: { 'data-element-hover-child': '' },
    outline: CHILD_OUTLINE,
    zIndex: OVERLAY_Z - 2,
  },
  parent: {
    mark: { 'data-element-parent': '' },
    outline: CHILD_OUTLINE,
    zIndex: OVERLAY_Z - 2,
  },
} as const

/**
 * The container holding the selection, dotted as far off as the selection's
 * own line, which covers it on an edge the two share. It stands aside while a
 * drag runs and while a hover draws a line on that container itself.
 */
function ParentOutline({ frames, container }: ElementOverlayProps) {
  const element = useSelection((state) => state.element ?? null)
  const several = useSelection((state) => state.elements)
  const holder = useHolder(several ?? (element ? [element] : []))
  const dragging = useStore(hoverStore, (state) => state.dragging)
  const hovered = useHovered()
  const typing = useStore(editingTextStore, (state) => state.key)
  const frame = frames.find((candidate) => candidate.ref === element?.frame)
  const pending = usePendingBox(frame?.ref ?? '')
  const index = holder?.index ?? null
  const [measure] =
    useFollowed(
      container,
      frame && index !== null ? element : null,
      index === null ? '' : String(index),
    ) ?? []
  const marked =
    hovered !== null &&
    hovered.frame === element?.frame &&
    (hovered.index === index || hovered.index === holder?.within)
  const shown = pending ?? frame?.box
  const page = shown && pageBox(shown, frame?.device, frame?.turn)
  if (!page || !measure || !hasBox(measure) || dragging || marked) return null
  const ringed = typing !== null && sameKey(typing, element)
  return (
    <EdgeLine
      line="parent"
      box={measure.box}
      page={page}
      offset={ringed ? EDIT_OFFSET : OUTLINE_OFFSET}
    />
  )
}

/**
 * The element a click would select, in a 1 px line cut 1 px past its frame's
 * edge, its direct children dotted under it, and with Alt held the gaps from
 * the one selected element.
 */
function HoverOutline({ frames, container }: ElementOverlayProps) {
  const hovered = useHovered()
  const selected = useSelection((state) =>
    hovered === null
      ? false
      : selectedElements(state).some((key) => sameKey(key, hovered)),
  )
  const single = useSelection((state) =>
    (state.elements?.length ?? 0) > 1 ? null : (state.element ?? null),
  )
  const alt = useAltHeld()
  const editing = useMode((state) => state.mode === 'edit')
  const key = editing && !selected ? hovered : null
  const frame = frames.find((candidate) => candidate.ref === key?.frame)
  const pending = usePendingBox(frame?.ref ?? '')
  // Followed with or without Alt, so pressing it draws at once rather than after a fresh read.
  const against =
    single && key && single.frame === key.frame && single.hash === key.hash
      ? single.index
      : null
  const read = useHoverMeasure(container, frame ? key : null, against)
  const shown = pending ?? frame?.box
  const page = shown && pageBox(shown, frame?.device, frame?.turn)
  if (!page || !read?.own || !hasBox(read.own)) return null
  const children = read.children.filter(
    (child) => hasBox(child) && !child.locked,
  )
  const onPage = (box: Box) => ({
    ...box,
    x: page.x + box.x,
    y: page.y + box.y,
  })
  return (
    <>
      <EdgeLine line="hover" box={read.own.box} page={page} />
      {children.map((child) => (
        <EdgeLine key={child.index} line="child" box={child.box} page={page} />
      ))}
      {alt && read.against && hasBox(read.against) ? (
        <Distances
          selected={onPage(read.against.box)}
          hovered={onPage(read.own.box)}
        />
      ) : null}
    </>
  )
}

interface EdgeLineProps {
  line: keyof typeof LINES
  /** The element's box in its frame's own pixels. */
  box: MemberMeasure['box']
  /** The frame's page on the board. */
  page: Box
  /** How far off the box it sits, in screen pixels. */
  offset?: number
}

/** One line around an element's box, cut just past its frame's edge, nothing once the cut takes all of it. */
function EdgeLine({ line, box: measured, page, offset = 0 }: EdgeLineProps) {
  const { mark, outline, zIndex } = LINES[line]
  const box = {
    ...measured,
    x: page.x + measured.x,
    y: page.y + measured.y,
  }
  const cut = {
    top: Math.max(0, page.y - box.y),
    right: Math.max(0, box.x + box.width - (page.x + page.width)),
    bottom: Math.max(0, box.y + box.height - (page.y + page.height)),
    left: Math.max(0, page.x - box.x),
  }
  if (cut.left + cut.right >= box.width || cut.top + cut.bottom >= box.height) {
    return null
  }
  // Each edge eases out by the line's reach, so the line outside the box still shows.
  const past = (cut: number) => `calc(${cut}px - ${screen(offset + 1)})`
  return (
    <div
      {...mark}
      aria-hidden
      className="pointer-events-none absolute"
      style={{
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
        outline,
        outlineOffset: offset === 0 ? 0 : screen(offset),
        clipPath: `inset(${past(cut.top)} ${past(cut.right)} ${past(cut.bottom)} ${past(cut.left)})`,
        zIndex,
      }}
    />
  )
}

/** The hovered element's measure, its direct children's, and the selected element's it measures against. */
interface HoverRead {
  own: MemberMeasure | null
  children: MemberMeasure[]
  against: MemberMeasure | null
}

/**
 * Follows one hovered element, its direct children from the frame's tree at
 * the same bytes, and the element at `against` in one read, apart from the
 * selection's, which `useMeasures` holds one of at a time.
 */
function useHoverMeasure(
  container: HTMLElement | null,
  key: ElementKey | null,
  against: number | null,
): HoverRead | null {
  const entry = useElementTree(key?.frame ?? null)
  const tree = entry?.status === 'ready' ? entry.tree : null
  const children =
    key && tree?.hash === key.hash
      ? tree.elements
          .filter((element) => element.parent === key.index)
          .map((element) => element.index)
      : []
  const indexes = key
    ? [
        ...new Set([
          key.index,
          ...children,
          ...(against === null ? [] : [against]),
        ]),
      ]
    : []
  const measures = useFollowed(container, key, indexes.join(','))
  if (!key || !measures) return null
  const at = (wanted: number) =>
    measures.find((measure) => measure.index === wanted) ?? null
  return {
    own: at(key.index),
    children: measures.filter((measure) => children.includes(measure.index)),
    against: against === null ? null : at(against),
  }
}

/**
 * Follows the measures of the elements at `indexes`, joined by commas so a
 * tree re-read at the same bytes follows nothing again, in the frame and at
 * the bytes `key` names. Null until they answer, and for a null key.
 */
function useFollowed(
  container: HTMLElement | null,
  key: Pick<ElementKey, 'frame' | 'hash'> | null,
  indexes: string,
): MemberMeasure[] | null {
  const [held, setHeld] = useState<{
    at: string
    measures: MemberMeasure[] | null
  } | null>(null)
  const frame = key?.frame
  const hash = key?.hash
  const at = `${frame}\n${hash}\n${indexes}`
  useEffect(() => {
    if (!container || frame === undefined || hash === undefined) return
    const stop = followFrame(
      container,
      frame,
      (iframe) => {
        if (shownHashOf(iframe) !== hash) return null
        return follow(
          iframe,
          'measure',
          { hash, indexes: indexes.split(',').map(Number) },
          (measures) => setHeld({ at, measures }),
        )
      },
      () => setHeld(null),
    )
    return () => {
      stop()
      setHeld(null)
    }
  }, [container, frame, hash, indexes, at])
  // A read for what was followed before draws nothing for this.
  return key && held?.at === at ? held.measures : null
}

interface GroupOutlineProps extends ElementOverlayProps {
  elements: readonly ElementKey[]
}

/**
 * One box around several elements, with corner marks only while every member
 * is free, since only then does a corner drag scale them.
 */
function GroupOutline({ elements, frames, container }: GroupOutlineProps) {
  const frame = frames.find((candidate) => candidate.ref === elements[0]?.frame)
  const pending = usePendingBox(frame?.ref ?? '')
  const measured = useMeasures(container, elements)?.filter(hasBox)
  const shown = pending ?? frame?.box
  const at = shown && pageBox(shown, frame?.device, frame?.turn)
  if (!at || !measured) return null
  const members: GroupMember[] = measured.map(
    ({ index, box, read, placed, nested, locked }) => ({
      index,
      box,
      placed: placed && !nested ? placed : null,
      read,
      locked,
    }),
  )
  const bounds = groupBounds(members)
  if (!bounds) return null
  const group = (
    <div
      data-element-group
      data-element-locked={members.some(({ locked }) => locked) || undefined}
      className="pointer-events-none absolute"
      style={{
        left: at.x + bounds.x,
        top: at.y + bounds.y,
        width: bounds.width,
        height: bounds.height,
        outline: OUTLINE,
        outlineOffset: screen(OUTLINE_OFFSET),
        zIndex: OVERLAY_Z,
      }}
    >
      <Hairline offset={OUTLINE_OFFSET} />
      {scalesAsGroup(members)
        ? CORNERS.map((corner) => (
            <span
              key={`${corner.left}-${corner.top}`}
              data-element-corner
              className="absolute -translate-1/2 border-primary bg-white"
              style={{
                ...corner,
                width: screen(7),
                height: screen(7),
                borderWidth: screen(1.5),
              }}
            />
          ))
        : null}
      <span data-chip className={CHIP}>
        {sizeLabel(bounds)}
      </span>
    </div>
  )
  return (
    <>
      {group}
      {measured.map(({ index, box, locked }) => (
        <div
          key={index}
          data-element-selection
          data-element-locked={locked || undefined}
          data-element-index={index}
          className="pointer-events-none absolute"
          style={{
            left: at.x + box.x,
            top: at.y + box.y,
            width: box.width,
            height: box.height,
            outline: MEMBER_OUTLINE,
            zIndex: OVERLAY_Z,
          }}
        />
      ))}
    </>
  )
}

/**
 * The measure an element's outline draws, the last one standing from a write
 * until the page showing it is measured with no still over it. It goes with
 * the element, so a pick of another draws nothing of this one.
 */
function useDrawnMeasure(
  container: HTMLElement | null,
  element: ElementKey | null,
): { measure: MemberMeasure | null; isCurrent: boolean } {
  const [now = null] = useMeasures(container, element ? [element] : []) ?? []
  const isCovered = useIsCovered(container, element?.frame)
  const [last, setLast] = useState<{
    key: ElementKey
    measure: MemberMeasure
  } | null>(null)
  const isSame =
    element !== null &&
    last !== null &&
    (sameKey(last.key, element) || sameKey(last.key, carriedFrom(element)))
  const isCurrent = now !== null && !(isSame && isCovered)
  const measure = isCurrent ? now : isSame ? last.measure : null
  // Moved to each key in turn, so a second write before any measure still finds it.
  if (
    measure !== (last?.measure ?? null) ||
    (last && measure && !sameKey(last.key, element))
  ) {
    setLast(element && measure ? { key: element, measure } : null)
  }
  return { measure, isCurrent }
}

interface ElementOutlineProps extends ElementOverlayProps {
  element: ElementKey | null
}

/** The selected element's outline, corner marks where a drag resizes it, and size chip. */
function ElementOutline({ element, frames, container }: ElementOutlineProps) {
  const frame = frames.find((candidate) => candidate.ref === element?.frame)
  const pending = usePendingBox(frame?.ref ?? '')
  const { measure, isCurrent } = useDrawnMeasure(container, element)
  const rect = measure && hasBox(measure) ? measure.box : null
  const held = useStore(heldStore, (state) => state.held)
  const isNew = useStore(newTextStore, (state) => isNewText(state, element))
  const ringed = useStore(newTextStore, (state) => state.drawn > 0)
  const edited = useStore(editingTextStore, (state) => state.key)
  // A canvas turn shows its angle where the size sits, as a resize shows its size.
  const turned = useStore(rotatingStore, (state) =>
    state && sameKey(state.key, element) ? state.degrees : null,
  )
  const hovered = useHovered()
  const alt = useAltHeld()
  // Alt's gaps start at this box, where the size chip would sit over a short one.
  const measuring =
    alt &&
    hovered !== null &&
    hovered.frame === element?.frame &&
    !sameKey(hovered, element)
  const shown = pending ?? frame?.box
  const at = shown && pageBox(shown, frame?.device, frame?.turn)
  const holds = held !== null && held.key.frame === element?.frame
  // A box measured under another key ends the hold.
  const settled =
    holds && isCurrent && rect !== null && !sameKey(held.key, element)
  useEffect(() => {
    if (held && (!holds || settled)) holdOutline(null)
  }, [held, holds, settled])
  // A current measure wins, since each step of a drag answers one, and the hold spans the bytes a release left until they are measured.
  const isDropped = holds && !(isCurrent && rect)
  const drawn = isDropped ? held.box : rect
  if (!at || !drawn) return null
  const box = { ...drawn, x: at.x + drawn.x, y: at.y + drawn.y }
  const read = (isDropped ? held.read : measure?.read) ?? null
  // A placed Text draws nothing until its hint gives it a box to ring, which is kept for a press to read.
  const bare = isNew && !ringed
  // A text open for typing takes the edit ring, further off it, with no marks or chip.
  const typed =
    (isNew && ringed) || (edited !== null && sameKey(edited, element))
  const offset = typed ? EDIT_OFFSET : OUTLINE_OFFSET
  const locked = measure?.locked === true
  const marked =
    !bare &&
    !typed &&
    !locked &&
    read !== null &&
    box.width >= MARKS_MIN &&
    box.height >= MARKS_MIN
  return (
    <>
      <CanvasMediaBar element={element} box={box} container={container} />
      <TurnSurface
        element={element}
        box={box}
        frame={at}
        container={container}
      />
      <ModelHandles
        element={element}
        box={box}
        placed={measure?.placed ?? null}
        locked={locked}
        container={container}
      />
      <div
        data-element-selection
        data-element-locked={locked || undefined}
        data-element-editing={typed || undefined}
        data-element-turning={turned !== null || undefined}
        className="pointer-events-none absolute"
        style={{
          left: box.x,
          top: box.y,
          width: box.width,
          height: box.height,
          outline: bare ? 'none' : OUTLINE,
          outlineOffset: screen(offset),
          zIndex: OVERLAY_Z,
        }}
      >
        {bare ? null : <Hairline offset={offset} />}
        {marked
          ? CORNERS.map((corner) => (
              <span
                key={`${corner.left}-${corner.top}`}
                data-element-corner
                className="absolute -translate-1/2 border-primary bg-white"
                style={{
                  ...corner,
                  width: screen(7),
                  height: screen(7),
                  borderWidth: screen(1.5),
                }}
              />
            ))
          : null}
        {bare || typed || measuring ? null : (
          <span data-chip className={CHIP}>
            {turned === null
              ? sizeLabel(box, read?.hugsHeight ? 'height' : undefined)
              : `${turned}°`}
          </span>
        )}
      </div>
    </>
  )
}

interface CanvasMediaBarProps {
  element: ElementKey | null
  /** The element's box in board pixels. */
  box: Box
  container: HTMLElement | null
}

/** How far inside a video's left, right, and bottom edges its bar sits, in screen pixels. */
const BAR_INSET = 4

/**
 * The media bar at a constant screen size, an audio's under the player rather
 * than over it. It draws in the notes layer, since a press on the frames' layer
 * never reaches it.
 */
function CanvasMediaBar({ element, box, container }: CanvasMediaBarProps) {
  const editing = useMode((state) => state.mode === 'edit')
  const media = useLiveMedia(editing ? element : null)
  const video = media?.reading.tag === 'video'
  const frame = element?.frame
  // The browser's own strip grows with the frame's zoom and the bar never does, so each page hides it under the bar.
  useEffect(() => {
    if (!video || !frame || !container) return
    return followFrame(
      container,
      frame,
      (iframe) => subscribe(iframe, 'hide-strips', {}, () => {}).close,
      () => {},
    )
  }, [video, frame, container])
  const layer = container?.parentElement?.querySelector(
    ':scope > [data-notes-layer]',
  )
  if (!media || !layer) return null
  const width = `calc(${box.width}px * var(--zoom, 1))`
  return createPortal(
    <div className="absolute" style={{ left: box.x, top: box.y + box.height }}>
      {media.reading.tag === 'video' ? (
        <div
          className="pointer-events-auto absolute origin-bottom-left [transform:scale(calc(1/var(--zoom,1)))]"
          style={{
            left: screen(BAR_INSET),
            bottom: screen(BAR_INSET),
            width: `max(0px, calc(${width} - ${BAR_INSET * 2}px))`,
          }}
        >
          <MediaBar media={media} />
        </div>
      ) : (
        <div
          className="pointer-events-auto mt-1.5 origin-top-left [transform:scale(calc(1/var(--zoom,1)))]"
          style={{ width }}
        >
          <MediaBar media={media} />
        </div>
      )}
    </div>,
    layer,
  )
}

function sameKey(a: ElementKey, b: ElementKey | null): boolean {
  return (
    b !== null &&
    a.frame === b.frame &&
    a.index === b.index &&
    a.hash === b.hash
  )
}
