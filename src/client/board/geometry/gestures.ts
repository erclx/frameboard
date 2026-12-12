import { drag } from 'd3-drag'
import { pointer, select as d3Select } from 'd3-selection'
import { zoomTransform } from 'd3-zoom'

import { modHeld } from '@/client/actions/keys'
import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { type Structure, structure } from '@/client/live/structure'
import type { ResizeRead } from '@/shared/frame-bridge/live-element'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import { splitAt } from '../changes/compare'
import {
  groupBounds,
  groupBox,
  type GroupMember,
  type MemberEdit,
  moveMembers,
  scaleMembers,
  scalesAsGroup,
} from '../element/group'
import { heldOutline, holdOutline } from '../element/held'
import { heldMeasures } from '../element/measures'
import {
  elementsIn,
  onBareFrame,
  pickAtDepth,
  pickElementRead,
  type Touching,
} from '../element/pick'
import {
  cornerSize,
  type DragSize,
  dragSize,
  type ElementResize,
  type GroupEdit,
  type PlacedMove,
  type PlacedOffsets,
  placedOffsets,
  resizedOffsets,
  shownGroup,
  shownResize,
  startElementResize,
  startGroupEdit,
  startPlacedMove,
} from '../element/resize'
import {
  type ElementRotate,
  pointerTurn,
  startElementRotate,
} from '../element/rotate'
import { readTree, treeOf } from '../element/tree'
import { openFindings } from '../findings/open'
import { holdHover } from '../hover'
import { fitElements } from '../inspector/element/fit'
import type { Axis } from '../inspector/element/size-declarations'
import { reportRefusal } from '../left-panel/page-actions'
import { type ModeStore, modeStore } from '../mode'
import { frameUnder } from '../notes/pick'
import { cornerOf, refreshCorners, subscribeCorners } from '../pin-corner'
import { type DropGhost, overFrame } from '../place/asset-drop'
import { crossElements } from '../place/cross'
import { previewMove } from '../place/gap'
import { carriedStore, type DragCopy } from '../place/tool'
import {
  copyElement,
  copyGroup,
  copyPlaced,
  elementGhost,
  extractElement,
  moveElement,
} from '../place/write'
import { endPreview } from '../preview/store'
import {
  clear,
  type ElementKey,
  select,
  selectedElements,
  selectElement,
  selectElements,
  type SelectionStore,
  selectionStore,
  selectSection,
  toggle,
  toggleElement,
} from '../selection'
import { canvasView } from '../view'
import { boundsOf, type Box, type Point, sameBox } from './box'
import {
  drawGuides,
  drawMarquee,
  drawMove,
  drawResize,
  drawRest,
  shiftElementPins,
} from './draw'
import {
  badgeAt,
  cornerAt,
  drawnAt,
  frameAt,
  framesIn,
  ghostAt,
  handleAt,
  type HandleCursor,
  handleCursor,
  onOutline,
  ROTATE_CURSOR,
  rotateAt,
  selectedElementBox,
  selectedElementBoxes,
  selectedGroupBox,
} from './hit'
import { type Corner, type Handle, resizeBox, scaleBoxes } from './resize'
import { lockAxis, SNAP_DISTANCE, snapMove, snapResize } from './snap'
import { withDrawn, withPending, writeBoxes } from './write'

/** How far, in screen pixels, a press travels before it counts as a drag rather than a click. */
export const CLICK_DISTANCE = 3

/**
 * How long a click waits before revealing the frame it selected, the common
 * default double-click interval, so a double-click's second press lands
 * first and drops the reveal.
 */
export const REVEAL_DELAY_MS = 500

/** How long a landed copy's picture waits at most on its frame to draw the copy, past a slow reload. */
const COPY_WAIT_MS = 3000

/** What the gestures act on, read fresh at each press. */
export interface GestureTarget {
  /** The element `d3-zoom` holds, whose transform maps the screen to the canvas. */
  viewport: HTMLElement
  /** The zoomed layer holding the frames and the overlay. */
  layer: HTMLElement
  /** The page's ref, which a selection is made on. */
  page: string
  /** The page's shown frames, bottom to top. */
  frames: () => readonly FrameRecord[]
  /** The page's sections, bottom to top, absent on a surface that draws none. */
  sections?: () => readonly SectionRecord[]
  /**
   * Every frame on the page, hidden ones included, which a section move
   * carries since a hidden frame stays in its section. `frames` when absent.
   */
  pageFrames?: () => readonly FrameRecord[]
}

export interface GestureStores {
  selection: SelectionStore
  mode: ModeStore
  canWrite: () => boolean
  write: typeof writeBoxes
  /** Copies the frames shifted by `offset` from their own boxes, an Alt-drag's drop. */
  duplicate: Structure['duplicateFrames']
  /** Opens a frame's findings popover. */
  openFindings: (ref: string) => void
  /** Moves a compared frame's split divider to a screen x. */
  splitAt: (clientX: number) => void
  /** Moves the selected element into the gap under a canvas point, a drag of it released there. */
  moveElement: typeof moveElement
  /** Moves elements out of the flow into the other frame under a canvas point, a drag of them released there. */
  crossElements: typeof crossElements
  /** Moves the selected element into a frame of its own at a box, a drag of it released over bare canvas. */
  extractElement: typeof extractElement
  /** Shows a carried element at the gap under a canvas point among its siblings, or puts it back on null. */
  previewMove: typeof previewMove
  /** Lands a copy of the selected element in the flow under a canvas point, an Alt drag of it released there. */
  copyElement: typeof copyElement
  /** Lands a copy of the selected placed element at offsets, an Alt drag of it released there. */
  copyPlaced: typeof copyPlaced
  /** Lands a copy of each of several selected elements, an Alt drag of them released in their frame. */
  copyGroup: typeof copyGroup
  /** How the selected element takes a corner resize, null when it takes none. */
  resizeOf: typeof shownResize
  /** Starts a corner drag of the selected element, null when its frame is held. */
  resizeElement: typeof startElementResize
  /** Starts a turn of the selected element from outside a corner, null when its frame is held. */
  rotateElement: typeof startElementRotate
  /** Hugs one axis of the selected element, a double-click on one of its edges. */
  fitElement: (page: string, key: ElementKey, axis: Axis) => void
  /** The offsets the selected element holds when it is placed, else null. */
  placedOffsets: typeof placedOffsets
  /** Starts a drag of the selected placed element, null when its frame is held. */
  movePlaced: typeof startPlacedMove
  /** Several selected elements as a group drag reads them at the press, null while their frame shows other bytes. */
  groupOf: typeof shownGroup
  /** Starts a drag of several selected elements, null when their frame is held. */
  editGroup: typeof startGroupEdit
  /** The element a Shift-click lands on, read once its frame's tree is held, else null. */
  pickElement: (
    layer: HTMLElement,
    frames: readonly FrameRecord[],
    at: Point,
  ) => Promise<ElementKey | null>
  /**
   * The element a plain click under a point selects, at the depth of `held`
   * unless `deep`, null over a bare body, read once its frame's tree is held.
   */
  pickAt: (
    layer: HTMLElement,
    frames: readonly FrameRecord[],
    at: Point,
    held: ElementKey | null,
    deep: boolean,
  ) => Promise<ElementKey | null>
  /** Whether the selection has measured `key`, so a drag of it reads where it draws. */
  measured: (key: ElementKey) => boolean
  /**
   * Whether a press inside a selected frame lands on its bare body, which a
   * drag marquees, false at once where the board alone can tell, as for a
   * frame whose tree is not held or holds nothing.
   */
  onBareFrame: (
    layer: HTMLElement,
    frames: readonly FrameRecord[],
    at: Point,
  ) => false | Promise<boolean>
  /** Reads a frame's element boxes once, answering which a marquee touches, with their boxes on the canvas. */
  elementsIn: (layer: HTMLElement, frame: FrameRecord) => Promise<Touching>
}

const STORES: GestureStores = {
  selection: selectionStore,
  mode: modeStore,
  canWrite: () => liveStore.getState().canWrite,
  write: writeBoxes,
  duplicate: structure.duplicateFrames,
  openFindings,
  splitAt,
  moveElement,
  crossElements,
  extractElement,
  previewMove,
  copyElement,
  copyPlaced,
  copyGroup,
  resizeOf: shownResize,
  resizeElement: startElementResize,
  rotateElement: startElementRotate,
  fitElement: (page, key, axis) => void fitElements(page, [key], axis),
  placedOffsets,
  movePlaced: startPlacedMove,
  groupOf: shownGroup,
  editGroup: startGroupEdit,
  pickElement: (layer, frames, at) =>
    pickElementRead(layer, frames, at, readTree),
  pickAt: (layer, frames, at, held, deep) =>
    pickAtDepth(layer, frames, at, held, readTree, { deep }),
  measured: (key) => heldMeasures([key]) !== null,
  onBareFrame: (layer, frames, at) => {
    const ref = frames.find(({ box }) => inBox(box, at))?.ref
    const tree = ref ? treeOf(ref) : null
    return tree && tree.elements.length > 0
      ? onBareFrame(layer, frames, at, tree)
      : false
  },
  elementsIn: (layer, frame) => elementsIn(layer, frame, treeOf(frame.ref)),
}

/** The drags that move or resize a selected element's outline while it carries. */
const CARRIES: ReadonlySet<Gesture['kind']> = new Set([
  'placed',
  'carry',
  'group',
  'group-resize',
  'element-resize',
])

/** The keys a drag reads as they go down or up. */
const MODIFIERS: ReadonlySet<string> = new Set(['Control', 'Shift', 'Alt'])

/** The drags Shift locks to one axis while it is held. */
const LOCKS: ReadonlySet<Gesture['kind']> = new Set(['move', 'placed', 'group'])

type Gesture =
  | {
      kind: 'press'
      frame: FrameRecord
      shift: boolean
      /** Whether it landed on the selected frame's bare body, where a drag marquees its elements, null until the frame answers. */
      inner: boolean | null
      /** Whether the press selected the frame, which was not selected before it. */
      fresh: boolean
    }
  /**
   * A press on a frame's body outside the selection, which picks the element
   * under it at the held depth: a click selects it, or the frame on a bare
   * body, and a drag carries it once the selection measures it.
   */
  | {
      kind: 'pick'
      frame: FrameRecord
      /** The pick, undefined until the frame answers. */
      picked: ElementKey | null | undefined
      answer: Promise<ElementKey | null>
      /** Whether an element of the frame was held, where a bare-body drag marquees. */
      holds: boolean
      /** Whether the press found the frame unselected, which a click reveals. */
      fresh: boolean
    }
  /** A marquee inside one selected frame, selecting the elements it touches. */
  | {
      kind: 'inner-marquee'
      frame: FrameRecord
      base: readonly ElementKey[]
      /** Which elements a rectangle touches, null until the frame's boxes answer. */
      touching: Touching | null
      boxes: Promise<Touching>
    }
  /** A press on a frame's findings badge, which opens its list on release and selects nothing. */
  | { kind: 'badge'; ref: string }
  /** A press on a button in a frame's label, clicked on release, selecting nothing. */
  | { kind: 'control'; element: HTMLElement }
  /** A drag on a compared frame's split divider, which moves it and selects nothing. */
  | { kind: 'divider' }
  | { kind: 'marquee'; shift: boolean; base: readonly string[] }
  | { kind: 'resize'; corner: Corner; boxes: Record<string, Box>; bounds: Box }
  | { kind: 'move'; boxes: Record<string, Box>; bounds: Box }
  /**
   * A press on the selected element, which a drag turns into a move of it
   * and a plain click keeps. `frame` holds a press inside its box, which a
   * Shift-click toggles, and is null on its outline.
   */
  | {
      kind: 'element'
      key: ElementKey
      frame: FrameRecord | null
      shift: boolean
      /** The offsets a placed element holds, whose drag moves them rather than carrying it. */
      placed: PlacedOffsets | null
      /** Where it draws, null while nothing has measured it. */
      box: Box | null
    }
  /** A drag of the selected placed element, written as its offsets on release inside a frame. */
  | {
      kind: 'placed'
      key: ElementKey
      box: Box | null
      from: PlacedOffsets
      move: PlacedMove
      to: PlacedOffsets | null
      /** Whether Alt is down, so the drag draws a copy and the element holds. */
      copying: boolean
    }
  /** A drag carrying the selected element, dropped into the gap under release, or over bare canvas into a frame of its own. */
  | { kind: 'carry'; key: ElementKey; box: Box | null }
  /** A press on a corner of several selected elements' box, which a drag turns into a scale of them. */
  | { kind: 'group-corner'; corner: Corner }
  /** A drag of several selected elements, each free one moved as far, written as one step on release. */
  | {
      kind: 'group'
      keys: readonly ElementKey[]
      members: readonly GroupMember[]
      /** Where each member drew on the canvas at the press, by its index. */
      boxes: ReadonlyMap<number, Box>
      edit: GroupEdit
      edits: readonly MemberEdit[]
      moved: boolean
      /** Whether Alt is down, so the drag draws copies and the members hold. */
      copying: boolean
    }
  /** A corner drag of several selected elements' box, scaling each, written as one step on release. */
  | {
      kind: 'group-resize'
      corner: Corner
      members: readonly GroupMember[]
      bounds: Box
      edit: GroupEdit
      edits: readonly MemberEdit[]
      moved: boolean
    }
  /** A press on a corner or an edge of an element that takes a resize, which a drag turns into one. */
  | {
      kind: 'corner'
      key: ElementKey
      corner: Handle
      box: Box
      read: ResizeRead
      /** The offsets a placed element holds, which a drag pinning another side moves too. */
      placed: PlacedOffsets | null
    }
  /** A corner or edge drag of the selected element, written as its size on release. */
  | {
      kind: 'element-resize'
      corner: Handle
      box: Box
      read: ResizeRead
      placed: PlacedOffsets | null
      resize: ElementResize
      size: DragSize | null
      offsets: PlacedOffsets | null
    }
  /** A press in the turn zone outside a corner of the selected element, which a drag turns into a turn of it. */
  | { kind: 'turn-press'; key: ElementKey; box: Box }
  /** A turn of the selected element about its center, written as its `rotate` on release. */
  | {
      kind: 'rotate'
      center: Point
      rotate: ElementRotate
      /** The degrees the pointer swept clockwise since the press. */
      delta: number
    }
  /** A press on a section's name, which selects it and a drag turns into a move of it. */
  | { kind: 'section'; section: SectionRecord }
  /** A drag carrying a section's box and every frame it holds, written as one step. */
  | {
      kind: 'section-move'
      section: SectionRecord
      boxes: Record<string, Box>
    }
  /** A drag on a corner of the selected section, resizing its box and leaving its frames. */
  | {
      kind: 'section-resize'
      section: SectionRecord
      corner: Corner
      moved: boolean
    }
  /** A drag that may not change anything, such as one on a locked frame. */
  | { kind: 'none' }

/** A corner mark that takes a press, and what the press needs from it. */
type Mark =
  | {
      kind: 'element'
      key: ElementKey
      corner: Handle
      box: Box
      read: ResizeRead
    }
  | { kind: 'rotate'; key: ElementKey; corner: Corner; box: Box }
  | { kind: 'section'; section: SectionRecord; corner: Corner }
  | { kind: 'group'; corner: Corner }
  | { kind: 'frame'; corner: Corner }

/**
 * Binds the Move tool's gestures on `d3-drag` beside the viewport's `d3-zoom`.
 * A drag writes the frames and overlay from its handler and sends one write on
 * release, and `cursorAt` answers the resize cursor a position takes.
 */
export function attachGestures(
  hit: HTMLElement,
  target: GestureTarget,
  stores: GestureStores = STORES,
): {
  detach: () => void
  cursorAt: (event: MouseEvent) => HandleCursor | null
  /** Drops every pick still waiting on its frame, as a double-click's own step does. */
  dropPicks: () => void
} {
  const { selection, mode } = stores
  let gesture: Gesture = { kind: 'none' }
  let from: Point = { x: 0, y: 0 }
  let pressed = { x: 0, y: 0 }
  let moved = false
  // Counts presses, so a Shift-click waiting on a tree yields to any made after it.
  let presses = 0
  // The press took focus out of an inspector field, so a click only leaves it.
  let leaving = false
  let last: MouseEvent | null = null
  let elements = new Map<string, HTMLElement>()

  const overlay = () =>
    target.layer.querySelector<HTMLElement>('[data-overlay]')
  // `data-carrying` gives the outline its own layer mid-drag alone, since one blurs it at rest.
  const markCarrying = (on: boolean) => {
    if (on) target.layer.dataset.carrying = ''
    else delete target.layer.dataset.carrying
  }
  // A free element's outline follows the drag, so it hides where the ghost draws the same box.
  const showGhost = (ghost: DropGhost | null) => {
    const out = ghost && gesture.kind === 'placed' ? gesture.key : null
    carriedStore.setState({ ghost, out })
    if (out) target.layer.dataset.draggedOut = ''
    else delete target.layer.dataset.draggedOut
  }
  const showCopies = (copies: readonly DragCopy[]) => {
    const { copies: shown } = carriedStore.getState()
    if (copies.length > 0 || shown.length > 0) {
      carriedStore.setState({ copies, landing: false })
    }
  }
  // Drawn until the frame shows the copies, unless a later drag draws its own.
  const showCopiesUntil = (
    landed: Promise<ElementKey | readonly ElementKey[] | null>,
  ) => {
    const { copies } = carriedStore.getState()
    carriedStore.setState({ landing: true })
    const held = () => carriedStore.getState().copies === copies
    void landed.then((copied) => {
      const key = copied && 'index' in copied ? copied : copied?.[0]
      const until = performance.now() + COPY_WAIT_MS
      const wait = () => {
        if (!held()) return
        const waits =
          key !== undefined &&
          performance.now() < until &&
          !stores.measured(key)
        if (waits) requestAnimationFrame(wait)
        else showCopies([])
      }
      wait()
    })
  }
  const shiftElementOutline = (dx: number, dy: number) => {
    for (const outline of target.layer.querySelectorAll<HTMLElement>(
      '[data-element-selection]',
    )) {
      outline.style.transform =
        dx === 0 && dy === 0 ? '' : `translate(${dx}px, ${dy}px)`
    }
  }
  const carry = (key: ElementKey | null) => {
    if (carriedStore.getState().carried !== key) {
      carriedStore.setState({ carried: key })
    }
  }
  const reorder = (at: Point | null, key: ElementKey) =>
    stores.previewMove(target.layer, withDrawn(target.frames()), at, key)
  // `translate` composes with the pin's own centering and zoom `transform`.
  const shiftPins = (refs: readonly string[], dx: number, dy: number) => {
    const pins =
      target.viewport.querySelectorAll<HTMLElement>('[data-note-frame]')
    for (const pin of pins) {
      const moves =
        refs.includes(pin.dataset.noteFrame ?? '') && (dx !== 0 || dy !== 0)
      pin.style.translate = moves ? `${dx}px ${dy}px` : ''
    }
    // A drag's end puts every pin back, so each reads its element's corner where the drag left it.
    if (refs.length === 0) refreshCorners()
  }
  /** The boxes a frame resize last drew, which a corner the frame pushes after reflowing places the pins in again. */
  let reflowing: Readonly<Record<string, Box>> | null = null
  // A pin moves by `cornerOf`'s gap, so it follows its element as the frame reflows.
  const followPins = (boxes: Readonly<Record<string, Box>>) => {
    const pins =
      target.viewport.querySelectorAll<HTMLElement>('[data-note-frame]')
    const devices = new Map(
      target.frames().map((frame) => [frame.ref, frame.device]),
    )
    for (const pin of pins) {
      const ref = pin.dataset.noteFrame ?? ''
      const box = boxes[ref]
      if (!box) {
        pin.style.translate = ''
        continue
      }
      const element = pin.dataset.noteElement
      const at = cornerOf(
        { ref, box, device: devices.get(ref) },
        element === undefined ? null : Number(element),
        target.layer,
      )
      const dx = at.x - parseFloat(pin.style.left)
      const dy = at.y - parseFloat(pin.style.top)
      pin.style.translate = dx !== 0 || dy !== 0 ? `${dx}px ${dy}px` : ''
    }
  }
  const zoom = () => zoomTransform(target.viewport).k
  const toCanvas = (event: MouseEvent): Point => {
    const [x, y] = pointer(event, target.viewport)
    const { x: tx, y: ty, k } = zoomTransform(target.viewport)
    return { x: (x - tx) / k, y: (y - ty) / k }
  }
  /** Where a drag draws to, which Shift holds to one axis from its press. */
  const dragPoint = (event: MouseEvent): Point => {
    const point = toCanvas(event)
    if (!event.shiftKey || !LOCKS.has(gesture.kind)) return point
    const { x, y } = lockAxis(point.x - from.x, point.y - from.y)
    return { x: from.x + x, y: from.y + y }
  }
  const selected = (frames: readonly FrameRecord[]) => {
    const { page, frames: refs } = selection.getState()
    return page === target.page
      ? frames.filter((frame) => refs.includes(frame.ref))
      : []
  }
  const boxesOf = (frames: readonly FrameRecord[]) =>
    Object.fromEntries(frames.map((frame) => [frame.ref, frame.box]))
  // A release makes a frame over bare canvas alone, never over a panel hiding it.
  const frameMadeAt = (
    event: MouseEvent,
    { key, box }: { key: ElementKey; box: Box | null },
  ): DropGhost | null => {
    // A key's own event has no target, so it reads the pointer's last.
    if (!box || (event.target ?? last?.target) !== hit) return null
    const all = withDrawn(target.pageFrames?.() ?? target.frames())
    const point = dragPoint(event)
    if (overFrame(all, point) || frameAt(all, point, zoom())) return null
    const x = box.x + point.x - from.x
    const y = box.y + point.y - from.y
    return elementGhost(key, { ...box, x, y }, all)
  }
  /** Whether a point is over a frame other than the one `ref` names, which a release there moves an element into. */
  const overOther = (point: Point, ref: string) => {
    const under = frameUnder(withDrawn(target.frames()), point)
    return under !== null && under.ref !== ref
  }
  const sectionNamed = (name: string | undefined) =>
    target.sections?.().find((section) => section.name === name)
  const sectionElement = (name: string) =>
    target.layer.querySelector<HTMLElement>(
      `[data-section="${CSS.escape(name)}"]`,
    )
  const placeSection = (name: string, box: Box) => {
    const element = sectionElement(name)
    if (!element) return
    Object.assign(element.style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    })
  }

  /** The press a label control, a split divider, or a findings badge takes, ahead of any mark. */
  const chromeAt = (event: MouseEvent): Gesture | null => {
    const control = drawnAt(target.layer, '[data-label-control]', event)
    if (control) return { kind: 'control', element: control }
    if (drawnAt(target.layer, '[data-compare-divider]', event)) {
      return { kind: 'divider' }
    }
    const badge = badgeAt(target.layer, event)
    return badge ? { kind: 'badge', ref: badge } : null
  }

  // Only a resizable element answers, and frame handles are hidden while one is selected.
  const markAt = (
    event: MouseEvent,
    point: Point,
    drawn: readonly FrameRecord[],
  ): Mark | null => {
    const state = selection.getState()
    const element = state.element
    // Several draw their marks on the box around them, while a corner drag scales them.
    const group =
      selectedElements(state).length > 1 ? selectedGroupBox(target.layer) : null
    if (group) {
      const corner = group.scales ? cornerAt(group.box, point, zoom()) : null
      if (corner) return { kind: 'group', corner }
      if (onOutline(group.box, point, zoom()) || inBox(group.box, point)) {
        return null
      }
    }
    const outline =
      element && selectedElements(state).length <= 1
        ? selectedElementBox(target.layer)
        : null
    if (element && outline) {
      const handle = handleAt(outline, point, zoom())
      const read = handle ? stores.resizeOf(target.layer, element) : null
      // Text takes the horizontal drag alone, so its top and bottom edges move it instead.
      const takes =
        read && !(read.kind === 'text' && (handle === 'n' || handle === 's'))
      if (handle && read && takes) {
        return {
          kind: 'element',
          key: element,
          corner: handle,
          box: outline,
          read,
        }
      }
      if (onOutline(outline, point, zoom()) || inBox(outline, point)) {
        return null
      }
      // Past a corner's reach, a press turns what a corner drag would resize.
      const turn = handle ? null : rotateAt(outline, point, zoom())
      if (turn && stores.resizeOf(target.layer, element)) {
        return { kind: 'rotate', key: element, corner: turn, box: outline }
      }
    }
    // The selected section's corners sit over its frames, as a frame's handles do.
    const held = sectionNamed(
      selection.getState().page === target.page
        ? selection.getState().section
        : undefined,
    )
    const sectionCorner = held
      ? drawnAt(target.layer, '[data-section-corner]', event)
      : null
    if (held && sectionCorner) {
      return {
        kind: 'section',
        section: held,
        corner: sectionCorner.dataset.sectionCorner as Corner,
      }
    }
    const shown = boundsOf(selected(drawn).map((frame) => frame.box))
    const corner = shown && !element ? cornerAt(shown, point, zoom()) : null
    return corner ? { kind: 'frame', corner } : null
  }

  const moveToolOn = () => {
    const { mode: current, tool, spacePan } = mode.getState()
    return current === 'edit' && tool === 'move' && !spacePan
  }

  const cursorAt = (event: MouseEvent) => {
    // A drag outruns the marks' reach, so it holds the corner it took.
    if (last && moved) {
      if (gesture.kind === 'rotate') return ROTATE_CURSOR
      return 'corner' in gesture ? handleCursor(gesture.corner) : null
    }
    if (!moveToolOn() || !stores.canWrite()) return null
    // A card over the mark takes the press, so its move bubbles with nothing to resize.
    if (event.target !== hit) return null
    const mark = markAt(event, toCanvas(event), withDrawn(target.frames()))
    if (!mark) return null
    // `begin` turns a press on a locked frame's handle into no drag.
    if (
      mark.kind === 'frame' &&
      selected(target.frames()).some((f) => f.locked)
    ) {
      return null
    }
    if (chromeAt(event)) return null
    return mark.kind === 'rotate' ? ROTATE_CURSOR : handleCursor(mark.corner)
  }

  const start = (event: MouseEvent) => {
    // A press hits frames as drawn, while a drag writes from their unpreviewed boxes.
    const drawn = withDrawn(target.frames())
    const point = toCanvas(event)
    from = point
    presses += 1
    reflowing = null
    pressed = { x: event.clientX, y: event.clientY }
    moved = false
    last = event
    const field = inspectorField()
    leaving = field !== null
    // Blurring here applies the field's edit before any drag writes.
    field?.blur()
    const chrome = chromeAt(event)
    if (chrome) {
      gesture = chrome
      if (chrome.kind === 'divider') stores.splitAt(event.clientX)
      return
    }
    const mark = markAt(event, point, drawn)
    if (mark?.kind === 'element') {
      gesture = {
        ...mark,
        kind: 'corner',
        placed: stores.placedOffsets(target.layer, mark.key),
      }
      return
    }
    if (mark?.kind === 'group') {
      gesture = { kind: 'group-corner', corner: mark.corner }
      return
    }
    if (mark?.kind === 'rotate') {
      gesture = { kind: 'turn-press', key: mark.key, box: mark.box }
      return
    }
    const state = selection.getState()
    const element = state.element
    const members = selectedElements(state)
    const several = members.length > 1
    // A drag on one of several moves every free member, else that one alone.
    const member = several
      ? selectedElementBoxes(target.layer)
          .reverse()
          .find(({ box }) => inBox(box, point) || onOutline(box, point, zoom()))
      : undefined
    const memberKey = member
      ? members.find(({ index }) => index === member.index)
      : undefined
    if (member && memberKey) {
      gesture = {
        kind: 'element',
        key: memberKey,
        frame: onOutline(member.box, point, zoom())
          ? null
          : frameAt(drawn, point, zoom()),
        shift: event.shiftKey,
        placed: stores.placedOffsets(target.layer, memberKey),
        box: member.box,
      }
      return
    }
    // The bare space inside several's box is theirs too, as a design tool's selection is.
    const group = several ? selectedGroupBox(target.layer) : null
    // The last picked that draws, since a hidden one has no outline to drag.
    const lastDrawn = group
      ? selectedElementBoxes(target.layer).at(-1)
      : undefined
    const lastKey = members.find(({ index }) => index === lastDrawn?.index)
    if (lastDrawn && lastKey && group && inBox(group.box, point)) {
      gesture = {
        kind: 'element',
        key: lastKey,
        frame: frameAt(drawn, point, zoom()),
        shift: event.shiftKey,
        placed: null,
        box: lastDrawn.box,
      }
      return
    }
    const outline =
      element && !several ? selectedElementBox(target.layer) : null
    if (element && outline) {
      const edge = onOutline(outline, point, zoom())
      if (edge || inBox(outline, point)) {
        const frame = edge ? null : frameAt(drawn, point, zoom())
        gesture = {
          kind: 'element',
          key: element,
          frame,
          shift: event.shiftKey,
          placed: stores.placedOffsets(target.layer, element),
          box: outline,
        }
        return
      }
    }
    if (mark?.kind === 'section') {
      gesture = { ...mark, kind: 'section-resize', moved: false }
      return
    }
    const chosen = selected(withPending(target.frames()))
    const bounds = boundsOf(chosen.map((frame) => frame.box))
    if (bounds && mark?.kind === 'frame') {
      gesture = {
        kind: 'resize',
        corner: mark.corner,
        boxes: boxesOf(chosen),
        bounds,
      }
      return
    }
    // A selected frame's or section's corner over a ghost keeps the press.
    const ghost = ghostAt(target.layer, drawn, point)
    if (ghost) {
      selectElement(selection, target.page, ghost.key)
      gesture = {
        kind: 'element',
        key: ghost.key,
        frame: null,
        shift: event.shiftKey,
        placed: stores.placedOffsets(target.layer, ghost.key),
        box: ghost.box,
      }
      return
    }
    // Only the name is a handle, so a press on the plate marquees across the section.
    const label = drawn.some((shown) => inBox(shown.box, point))
      ? null
      : topmost(target.layer, '[data-section-label]', event)
    const section = sectionNamed(label?.dataset.sectionLabel)
    if (section) {
      if (!leaving) selectSection(selection, target.page, section.name)
      gesture = { kind: 'section', section }
      return
    }
    const frame = frameAt(drawn, point, zoom())
    if (frame) {
      const unselected = !chosen.some(({ ref }) => ref === frame.ref)
      const holds = holdsElement(frame)
      // The body picks under the press, unless the press only leaves a field.
      if (
        !leaving &&
        !event.shiftKey &&
        inBox(frame.box, point) &&
        (unselected || holds)
      ) {
        const answer = stores.pickAt(
          target.layer,
          drawn,
          point,
          holds ? (state.element ?? null) : null,
          modHeld(event),
        )
        const press: Gesture = {
          kind: 'pick',
          frame,
          picked: undefined,
          answer,
          holds,
          fresh: unselected,
        }
        gesture = press
        // Selected while held, so the selection measures it before a drag carries it.
        void answer.then((key) => {
          if (gesture !== press) return
          press.picked = key
          if (key) selectElement(selection, target.page, key)
        })
        return
      }
      // Selects at once so a drag moves it, unless the press only leaves a field.
      if (!leaving && !event.shiftKey && unselected) {
        select(selection, target.page, [frame.ref])
      }
      const press: Gesture = {
        kind: 'press',
        frame,
        shift: event.shiftKey,
        inner: false,
        fresh: unselected,
      }
      gesture = press
      const bare =
        chosen.length === 1 && !unselected && !leaving
          ? stores.onBareFrame(target.layer, drawn, point)
          : false
      if (bare !== false) {
        press.inner = null
        // A later press drops the answer, so it never decides another drag.
        void bare.then((answer) => {
          if (gesture === press) press.inner = answer
        })
      }
      return
    }
    gesture = {
      kind: 'marquee',
      shift: event.shiftKey,
      base: event.shiftKey ? selection.getState().frames : [],
    }
  }

  /** Turns a press into the drag it starts once it passes the click distance. */
  const begin = () => {
    if (gesture.kind === 'pick') {
      const { frame, picked, holds } = gesture
      if (picked) {
        gesture = frame.locked
          ? { kind: 'none' }
          : {
              kind: 'element',
              key: picked,
              frame: null,
              shift: false,
              placed: stores.placedOffsets(target.layer, picked),
              box: selectedElementBox(target.layer),
            }
      } else if (holds && !last?.altKey) {
        gesture = {
          kind: 'press',
          frame,
          shift: false,
          inner: true,
          fresh: false,
        }
      } else if (holds) {
        gesture = {
          kind: 'press',
          frame,
          shift: false,
          inner: false,
          fresh: false,
        }
      } else {
        // An unselected frame's bare body neither moves it nor marquees.
        gesture = { kind: 'none' }
      }
    }
    if (gesture.kind === 'corner') {
      const resize = stores.canWrite()
        ? stores.resizeElement(target.page, gesture.key, gesture.read)
        : null
      gesture = resize
        ? {
            ...gesture,
            kind: 'element-resize',
            resize,
            size: null,
            offsets: null,
          }
        : { kind: 'none' }
      return
    }
    if (gesture.kind === 'turn-press') {
      const { key, box } = gesture
      const rotate = stores.canWrite()
        ? stores.rotateElement(target.page, key)
        : null
      gesture = rotate
        ? {
            kind: 'rotate',
            center: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
            rotate,
            delta: 0,
          }
        : { kind: 'none' }
      return
    }
    if (gesture.kind === 'group-corner') {
      const keys = selectedElements(selection.getState())
      const members = stores.groupOf(target.layer, keys)
      const bounds = members ? groupBounds(members) : null
      const edit =
        members && bounds && scalesAsGroup(members) && stores.canWrite()
          ? stores.editGroup(target.page, keys)
          : null
      gesture =
        members && bounds && edit
          ? {
              kind: 'group-resize',
              corner: gesture.corner,
              members,
              bounds,
              edit,
              edits: [],
              moved: false,
            }
          : { kind: 'none' }
      return
    }
    if (
      gesture.kind === 'element' &&
      selectedElements(selection.getState()).length > 1
    ) {
      const keys = selectedElements(selection.getState())
      const members = stores.groupOf(target.layer, keys)
      if (members?.some(({ placed }) => placed !== null)) {
        const edit = stores.canWrite()
          ? stores.editGroup(target.page, keys)
          : null
        gesture = edit
          ? {
              kind: 'group',
              keys,
              members,
              boxes: new Map(
                selectedElementBoxes(target.layer).map(({ index, box }) => [
                  index,
                  box,
                ]),
              ),
              edit,
              edits: [],
              moved: false,
              copying: false,
            }
          : { kind: 'none' }
        return
      }
      // With none free there is no group move, so the drag carries the one pressed.
      selectElement(selection, target.page, gesture.key)
    }
    if (gesture.kind === 'element' && gesture.placed) {
      const move = stores.canWrite()
        ? stores.movePlaced(target.page, gesture.key)
        : null
      gesture = move
        ? {
            kind: 'placed',
            key: gesture.key,
            box: gesture.box,
            from: gesture.placed,
            move,
            to: null,
            copying: false,
          }
        : { kind: 'none' }
      return
    }
    if (gesture.kind === 'element') {
      gesture = stores.canWrite()
        ? { kind: 'carry', key: gesture.key, box: gesture.box }
        : { kind: 'none' }
      if (gesture.kind === 'carry') {
        carriedStore.setState({ carried: gesture.key })
      }
      return
    }
    if (gesture.kind === 'section') {
      const { section } = gesture
      const members = withPending(
        target.pageFrames?.() ?? target.frames(),
      ).filter((frame) => section.frames.includes(frame.name))
      gesture =
        stores.canWrite() && members.every(({ locked }) => !locked)
          ? { kind: 'section-move', section, boxes: boxesOf(members) }
          : { kind: 'none' }
      if (gesture.kind === 'section-move') {
        selectSection(selection, target.page, section.name)
        endPreview(Object.keys(gesture.boxes))
        elements = framesElements(Object.keys(gesture.boxes))
      }
      return
    }
    if (gesture.kind === 'section-resize') {
      if (!stores.canWrite()) gesture = { kind: 'none' }
      return
    }
    if (gesture.kind !== 'press' && gesture.kind !== 'resize') return
    if (gesture.kind === 'press' && gesture.inner && !last?.altKey) {
      const marquee: Gesture = {
        kind: 'inner-marquee',
        frame: gesture.frame,
        base: gesture.shift ? selectedElements(selection.getState()) : [],
        touching: null,
        boxes: stores.elementsIn(target.layer, gesture.frame),
      }
      gesture = marquee
      void marquee.boxes.then((touching) => {
        marquee.touching = touching
        if (gesture === marquee && last) update(last)
      })
      return
    }
    if (gesture.kind === 'press') {
      const { frame, shift } = gesture
      const unselected = !selection.getState().frames.includes(frame.ref)
      if (shift && unselected) toggle(selection, target.page, frame.ref)
      else if (leaving && unselected)
        select(selection, target.page, [frame.ref])
      const chosen = selected(withPending(target.frames()))
      const bounds = boundsOf(chosen.map(({ box }) => box))
      gesture =
        bounds && chosen.every(({ locked }) => !locked) && stores.canWrite()
          ? { kind: 'move', boxes: boxesOf(chosen), bounds }
          : { kind: 'none' }
    } else {
      const refs = Object.keys(gesture.boxes)
      const locked = target
        .frames()
        .some((frame) => refs.includes(frame.ref) && frame.locked)
      if (locked || !stores.canWrite()) gesture = { kind: 'none' }
    }
    if (gesture.kind === 'move' || gesture.kind === 'resize') {
      // Previews end as the drag starts, so frames never jump on release.
      endPreview(Object.keys(gesture.boxes))
      elements = framesElements(Object.keys(gesture.boxes))
    }
  }

  const framesElements = (refs: readonly string[]) =>
    new Map(
      refs.flatMap((ref) => {
        const element = target.layer.querySelector<HTMLElement>(
          `[data-frame="${CSS.escape(ref)}"]`,
        )
        return element ? [[ref, element] as const] : []
      }),
    )

  const update = (event: MouseEvent) => {
    const root = overlay()
    if (!root) return
    const point = dragPoint(event)
    const dx = point.x - from.x
    const dy = point.y - from.y
    const threshold = event.ctrlKey ? -1 : SNAP_DISTANCE / zoom()
    const others = () =>
      withDrawn(target.frames())
        .filter((frame) => !('boxes' in gesture && frame.ref in gesture.boxes))
        .map((frame) => frame.box)
    switch (gesture.kind) {
      case 'move': {
        const { bounds, boxes } = gesture
        const shifted = {
          ...bounds,
          x: Math.round(bounds.x + dx),
          y: Math.round(bounds.y + dy),
        }
        // A snap would pull a locked move off its axis.
        const snap = snapMove(
          shifted,
          others(),
          event.shiftKey ? -1 : threshold,
        )
        const ox = snap.box.x - bounds.x
        const oy = snap.box.y - bounds.y
        for (const [ref, box] of Object.entries(boxes)) {
          const element = elements.get(ref)
          if (!element) continue
          element.style.left = `${box.x + ox}px`
          element.style.top = `${box.y + oy}px`
        }
        drawMove(root, ox, oy, snap.box)
        shiftElementOutline(ox, oy)
        shiftPins(Object.keys(boxes), ox, oy)
        drawGuides(root, snap.guides, snap.gaps)
        return
      }
      case 'resize': {
        const { bounds, boxes, corner } = gesture
        const resized = resizeBox(bounds, corner, dx, dy)
        const snap = snapResize(
          resized,
          {
            x: corner.endsWith('w') ? 'start' : 'end',
            y: corner.startsWith('n') ? 'start' : 'end',
          },
          others(),
          threshold,
        )
        const next = scaleBoxes(boxes, bounds, snap.box)
        for (const [ref, box] of Object.entries(next)) {
          const element = elements.get(ref)
          if (!element) continue
          Object.assign(element.style, {
            left: `${box.x}px`,
            top: `${box.y}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
          })
        }
        followPins(next)
        reflowing = next
        drawResize(root, next)
        drawGuides(root, snap.guides, snap.gaps)
        return
      }
      case 'section-move': {
        const { section, boxes } = gesture
        const shifted = {
          ...section.box,
          x: Math.round(section.box.x + dx),
          y: Math.round(section.box.y + dy),
        }
        const snap = snapMove(shifted, others(), threshold)
        const ox = snap.box.x - section.box.x
        const oy = snap.box.y - section.box.y
        placeSection(section.name, snap.box)
        for (const [ref, box] of Object.entries(boxes)) {
          const element = elements.get(ref)
          if (!element) continue
          element.style.left = `${box.x + ox}px`
          element.style.top = `${box.y + oy}px`
        }
        shiftPins(Object.keys(boxes), ox, oy)
        drawGuides(root, snap.guides, snap.gaps)
        return
      }
      case 'section-resize': {
        gesture.moved = true
        placeSection(
          gesture.section.name,
          roundBox(resizeBox(gesture.section.box, gesture.corner, dx, dy)),
        )
        return
      }
      case 'placed': {
        // Canvas units are the frame's own pixels, whatever the zoom.
        const ox = Math.round(dx)
        const oy = Math.round(dy)
        gesture.to = {
          left: gesture.from.left + ox,
          top: gesture.from.top + oy,
        }
        const { key, box } = gesture
        if (event.altKey) {
          if (!gesture.copying) {
            gesture.move.preview(gesture.from)
            shiftElementOutline(0, 0)
            shiftElementPins(target.viewport, key, 0, 0)
          }
          gesture.copying = true
          // An Alt release makes a copy, never a frame, so it draws none.
          showGhost(null)
          showCopies(box ? [{ key, box: shiftBox(box, ox, oy) }] : [])
          return
        }
        gesture.copying = false
        showCopies([])
        gesture.move.preview(gesture.to)
        shiftElementOutline(ox, oy)
        shiftElementPins(target.viewport, key, ox, oy)
        showGhost(frameMadeAt(event, gesture))
        return
      }
      case 'carry': {
        const { key, box } = gesture
        if (event.altKey) {
          showGhost(null)
          showCopies(box ? [{ key, box: shiftBox(box, dx, dy) }] : [])
          // A copy lands in its own frame, so no gap of another takes it.
          carry(overOther(point, key.frame) ? null : key)
          reorder(null, key)
          return
        }
        showCopies([])
        carry(key)
        reorder(point, key)
        showGhost(frameMadeAt(event, gesture))
        return
      }
      case 'group': {
        const ox = Math.round(dx)
        const oy = Math.round(dy)
        gesture.edits = moveMembers(gesture.members, dx, dy)
        gesture.moved = ox !== 0 || oy !== 0
        if (event.altKey) {
          if (!gesture.copying) {
            gesture.edit.preview([])
            shiftPins([], 0, 0)
          }
          gesture.copying = true
          const { boxes, keys } = gesture
          showCopies(
            keys.flatMap((key) => {
              const box = boxes.get(key.index)
              return box ? [{ key, box: shiftBox(box, ox, oy) }] : []
            }),
          )
          return
        }
        gesture.copying = false
        showCopies([])
        gesture.edit.preview(gesture.edits)
        const [first] = selectedElements(selection.getState())
        if (first) {
          for (const { index } of gesture.edits) {
            shiftElementPins(target.viewport, { ...first, index }, ox, oy)
          }
        }
        return
      }
      case 'group-resize': {
        const to = groupBox(
          gesture.bounds,
          gesture.corner,
          dx,
          dy,
          event.shiftKey,
        )
        gesture.edits = scaleMembers(gesture.members, gesture.bounds, to)
        gesture.moved = !sameBox(to, gesture.bounds)
        gesture.edit.preview(gesture.edits)
        return
      }
      case 'element-resize': {
        gesture.size = dragSize(
          gesture.read,
          gesture.box,
          gesture.corner,
          dx,
          dy,
          event.shiftKey,
          event.altKey,
        )
        gesture.offsets = gesture.placed
          ? resizedOffsets(
              gesture.placed,
              gesture.box,
              gesture.corner,
              gesture.size,
              event.altKey,
              gesture.size.crossed,
            )
          : null
        gesture.resize.preview(gesture.size, gesture.offsets)
        return
      }
      case 'rotate': {
        gesture.delta = pointerTurn(gesture.center, from, point)
        gesture.rotate.preview(gesture.delta, event.shiftKey)
        return
      }
      case 'inner-marquee': {
        const rect = rectFrom(from, point)
        drawMarquee(
          root,
          rect,
          (gesture.touching?.(rect) ?? []).map(({ box }) => box),
        )
        return
      }
      case 'marquee': {
        const rect = rectFrom(from, point)
        const touched = framesIn(withDrawn(target.frames()), rect)
        drawMarquee(
          root,
          rect,
          touched.map((frame) => frame.box),
        )
        return
      }
      default:
        return
    }
  }

  const putFramesBack = (boxes: Readonly<Record<string, Box>>) => {
    for (const [ref, box] of Object.entries(boxes)) {
      const element = elements.get(ref)
      if (!element) continue
      Object.assign(element.style, {
        left: `${box.x}px`,
        top: `${box.y}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      })
    }
  }

  // An element's copy lands in its own frame, where the indices it names hold.
  const refuseCopy = () => {
    showCopies([])
    toast.add({
      title: 'Nothing duplicated',
      description: 'A copy lands in its own frame, so nothing was written.',
      type: 'warning',
    })
  }

  // An Alt release sends one duplicate write and no box write, so originals stay put.
  const dropCopies = (boxes: Record<string, Box>) => {
    const [first] = Object.entries(boxes)
    const dropped = first ? elements.get(first[0]) : undefined
    if (!first || !dropped) return
    const offset = {
      x: parseFloat(dropped.style.left) - first[1].x,
      y: parseFloat(dropped.style.top) - first[1].y,
    }
    putFramesBack(boxes)
    if (offset.x === 0 && offset.y === 0) return
    const refs = Object.keys(boxes)
    stores.duplicate(refs, offset).then(
      (copies) =>
        select(
          selection,
          target.page,
          copies.map((copy) => copy.ref),
        ),
      reportRefusal(
        refs.length === 1
          ? `Couldn't duplicate ${refs[0]?.split('/').at(-1) ?? 'the frame'}`
          : `Couldn't duplicate ${refs.length} frames`,
      ),
    )
  }

  // An element in another frame starts a new selection there.
  const pickToggle = (event: MouseEvent) => {
    const turn = presses
    void stores
      .pickElement(target.layer, withDrawn(target.frames()), toCanvas(event))
      .then((key) => {
        if (key && turn === presses) {
          toggleElement(selection, target.page, key)
        }
      })
  }

  /** The element a click at `event` selects, at the held depth unless Ctrl is down. */
  const pickUnder = (event: MouseEvent) =>
    stores.pickAt(
      target.layer,
      withDrawn(target.frames()),
      toCanvas(event),
      selection.getState().element ?? null,
      modHeld(event),
    )

  // Waits on the frame's tree, and a later press drops it.
  const pickedOrFrame = (
    answer: Promise<ElementKey | null>,
    frame: FrameRecord,
    fresh: boolean,
    keepOnBare = false,
  ) => {
    const turn = presses
    void answer.then((key) => {
      if (turn !== presses) return
      if (key?.frame === frame.ref) selectElement(selection, target.page, key)
      else if (!keepOnBare) {
        select(selection, target.page, [frame.ref])
        if (fresh) revealLater(frame)
      }
    })
  }

  /** Whether an element of `frame` is selected, which a plain click there picks past. */
  const holdsElement = (frame: FrameRecord) =>
    selectedElements(selection.getState()).some(
      (key) => key.frame === frame.ref,
    )

  let revealing: ReturnType<typeof setTimeout> | undefined
  // Waits out a double-click, since a travel would move the point it picks through.
  const revealLater = (frame: FrameRecord) => {
    const turn = presses
    clearTimeout(revealing)
    revealing = setTimeout(() => {
      const { page, frames } = selection.getState()
      if (turn !== presses || page !== target.page) return
      if (frames.length !== 1 || frames[0] !== frame.ref) return
      // The frame was hit where it draws, so its box is the previewed one.
      canvasView.reveal(frame.box, { fit: false })
    }, REVEAL_DELAY_MS)
  }

  type GroupDrag = Extract<Gesture, { kind: 'group' }>

  const crosses = ({ keys }: GroupDrag, point: Point) =>
    keys[0] !== undefined && overOther(point, keys[0].frame)

  // The members the drag moved go alone, so one in the flow or locked stays in its frame.
  const crossGroup = (
    { keys, boxes, edits, edit }: GroupDrag,
    point: Point,
  ) => {
    const dx = Math.round(point.x - from.x)
    const dy = Math.round(point.y - from.y)
    const moved = edits.flatMap(({ index }) => {
      const key = keys.find((each) => each.index === index)
      const box = boxes.get(index)
      return key && box ? [{ key, box: shiftBox(box, dx, dy) }] : []
    })
    void stores
      .crossElements(
        target.layer,
        target.page,
        withDrawn(target.frames()),
        point,
        moved,
      )
      .then((landed) => {
        if (!landed) edit.cancel()
      })
  }

  const dropGroupCopies = ({ keys, members }: GroupDrag, point: Point) => {
    const [first] = keys
    const under = frameUnder(withDrawn(target.frames()), point)
    if (!first || under?.ref !== first.frame) {
      refuseCopy()
      return
    }
    const dx = Math.round(point.x - from.x)
    const dy = Math.round(point.y - from.y)
    showCopiesUntil(
      stores.copyGroup(
        target.page,
        members.map(({ index, placed }) => ({
          key: { ...first, index },
          ...(placed
            ? { at: { left: placed.left + dx, top: placed.top + dy } }
            : {}),
        })),
      ),
    )
  }

  const finish = (event: MouseEvent) => {
    const root = overlay()
    if (!moved) {
      // A click that only leaves an inspector field keeps the selection it edits.
      if (leaving) {
        gesture = { kind: 'none' }
        return
      }
      if (gesture.kind === 'badge') {
        stores.openFindings(gesture.ref)
      } else if (gesture.kind === 'control') {
        gesture.element.click()
      } else if (
        gesture.kind === 'corner' &&
        event.detail === 2 &&
        gesture.corner.length === 1 &&
        stores.canWrite()
      ) {
        // An edge's second click hugs its axis, as a corner's never does.
        const across = gesture.corner === 'e' || gesture.corner === 'w'
        stores.fitElement(target.page, gesture.key, across ? 'width' : 'height')
      } else if (
        (gesture.kind === 'press' || gesture.kind === 'element') &&
        gesture.shift &&
        selection.getState().element
      ) {
        pickToggle(event)
      } else if (gesture.kind === 'pick') {
        pickedOrFrame(gesture.answer, gesture.frame, gesture.fresh)
      } else if (gesture.kind === 'press') {
        if (gesture.shift) toggle(selection, target.page, gesture.frame.ref)
        else if (inBox(gesture.frame.box, from)) {
          pickedOrFrame(pickUnder(event), gesture.frame, false)
        } else {
          select(selection, target.page, [gesture.frame.ref])
          if (gesture.fresh) revealLater(gesture.frame)
        }
      } else if (gesture.kind === 'element' && gesture.frame) {
        // A plain click inside a selected element's own box keeps it, and Ctrl reaches past it.
        if (gesture.shift) toggle(selection, target.page, gesture.frame.ref)
        else if (modHeld(event)) {
          pickedOrFrame(pickUnder(event), gesture.frame, false, true)
        }
      } else if (gesture.kind === 'section') {
        selectSection(selection, target.page, gesture.section.name)
      } else if (gesture.kind === 'marquee' && !gesture.shift) {
        clear(selection)
      }
      gesture = { kind: 'none' }
      return
    }
    // A drag that lost the key's own release draws what the release reads.
    if ('copying' in gesture && gesture.copying !== event.altKey) update(event)
    if (root) drawRest(root)
    shiftElementOutline(0, 0)
    shiftPins([], 0, 0)
    if (!event.altKey) showCopies([])
    const point = dragPoint(event)
    if (gesture.kind === 'inner-marquee') {
      const { base, frame, boxes } = gesture
      const rect = rectFrom(from, point)
      const turn = presses
      // Selects once the boxes answer, unless a later press came first.
      void boxes.then((touching) => {
        if (turn !== presses) return
        const keys = [...base, ...touching(rect).map(({ key }) => key)]
        if (keys.length > 0) selectElements(selection, target.page, keys)
        else select(selection, target.page, [frame.ref])
      })
    } else if (gesture.kind === 'marquee') {
      const touched = framesIn(
        withDrawn(target.frames()),
        rectFrom(from, point),
      ).map((frame) => frame.ref)
      select(selection, target.page, [...gesture.base, ...touched])
    } else if (gesture.kind === 'element-resize') {
      const { box, corner, resize, size, offsets } = gesture
      // The size a drag of nothing draws, which rounds a fractional box as the drag does.
      const start = cornerSize(box, corner, 0, 0, false)
      if (
        size &&
        (size.width !== start.width ||
          size.height !== start.height ||
          offsets ||
          size.crossed.x ||
          size.crossed.y)
      ) {
        void resize.commit(size, offsets)
      } else {
        resize.cancel()
      }
    } else if (gesture.kind === 'rotate') {
      void gesture.rotate.commit(gesture.delta, event.shiftKey)
    } else if (gesture.kind === 'group' && event.altKey) {
      // The originals go back, so the copies alone land at the drop.
      gesture.edit.cancel()
      if (gesture.moved) dropGroupCopies(gesture, point)
      else showCopies([])
    } else if (gesture.kind === 'group' || gesture.kind === 'group-resize') {
      if (gesture.moved && gesture.edits.length > 0) {
        if (gesture.kind === 'group' && crosses(gesture, point)) {
          crossGroup(gesture, point)
        } else void gesture.edit.commit(gesture.edits)
      } else {
        gesture.edit.cancel()
      }
    } else if (gesture.kind === 'placed' && event.altKey) {
      const { from: start, to, move, key } = gesture
      const made = frameMadeAt(event, gesture)
      showGhost(null)
      // The original goes back, so the copy alone lands at the drop.
      move.cancel()
      if (made || overOther(point, key.frame)) refuseCopy()
      else if (to && (to.left !== start.left || to.top !== start.top)) {
        showCopiesUntil(stores.copyPlaced(target.page, key, to))
      } else showCopies([])
    } else if (gesture.kind === 'placed') {
      const { from: start, to, move, key } = gesture
      const made = frameMadeAt(event, gesture)
      showGhost(null)
      if (to && (to.left !== start.left || to.top !== start.top)) {
        // Held until the reload measures the element, and a refusal puts it back.
        const outline = selectedElementBox(target.layer)
        if (outline) {
          holdOutline({
            key,
            box: {
              ...outline,
              x: outline.x + to.left - start.left,
              y: outline.y + to.top - start.top,
            },
            read: stores.resizeOf(target.layer, key),
          })
        }
        const letGo = () => {
          if (heldOutline()?.key === key) holdOutline(null)
        }
        const left = (landed: unknown) => {
          if (!landed) move.cancel()
          letGo()
        }
        if (made) {
          void stores.extractElement(target.page, key, made.box).then(left)
        } else if (gesture.box && overOther(point, key.frame)) {
          const box = shiftBox(
            gesture.box,
            to.left - start.left,
            to.top - start.top,
          )
          void stores
            .crossElements(
              target.layer,
              target.page,
              withDrawn(target.frames()),
              point,
              [{ key, box }],
            )
            .then(left)
        } else {
          void move.commit(to).then((landed) => {
            if (!landed) letGo()
          })
        }
      } else {
        move.cancel()
      }
    } else if (gesture.kind === 'carry') {
      const { key } = gesture
      const made = frameMadeAt(event, gesture)
      carriedStore.setState({ carried: null })
      showGhost(null)
      // The reload a landed move brings shows the order the preview does.
      const putBack = (landed: unknown) => {
        if (!landed) reorder(null, key)
      }
      if (event.altKey) {
        reorder(null, key)
        if (made) refuseCopy()
        else {
          showCopiesUntil(
            stores.copyElement(
              target.layer,
              target.page,
              withDrawn(target.frames()),
              point,
              key,
            ),
          )
        }
      } else if (made) {
        reorder(null, key)
        void stores.extractElement(target.page, key, made.box)
      } else {
        void stores
          .moveElement(
            target.layer,
            target.page,
            withDrawn(target.frames()),
            point,
            key,
          )
          .then(putBack)
      }
    } else if (gesture.kind === 'section-move') {
      writeSection(gesture.section, gesture.boxes)
    } else if (gesture.kind === 'section-resize' && gesture.moved) {
      writeSection(gesture.section, {})
    } else if (gesture.kind === 'move' && event.altKey) {
      dropCopies(gesture.boxes)
    } else if (gesture.kind === 'move' || gesture.kind === 'resize') {
      const next: Record<string, Box> = {}
      const expected: Record<string, Box> = {}
      for (const [ref, box] of Object.entries(gesture.boxes)) {
        const element = elements.get(ref)
        if (!element) continue
        // The start size, which a frame just leaving its preview may not have drawn.
        const drawn =
          gesture.kind === 'move'
            ? {
                ...box,
                x: parseFloat(element.style.left),
                y: parseFloat(element.style.top),
              }
            : {
                x: parseFloat(element.style.left),
                y: parseFloat(element.style.top),
                width: parseFloat(element.style.width),
                height: parseFloat(element.style.height),
              }
        if (sameBox(drawn, box)) continue
        next[ref] = drawn
        expected[ref] = box
      }
      void stores.write(target.page, next, expected)
    }
    gesture = { kind: 'none' }
    elements = new Map()
  }

  // A refusal restores the box itself, since no newer board redraws it.
  const writeSection = (
    section: SectionRecord,
    members: Readonly<Record<string, Box>>,
  ) => {
    const element = sectionElement(section.name)
    if (!element) return
    const box = {
      x: parseFloat(element.style.left),
      y: parseFloat(element.style.top),
      width: parseFloat(element.style.width),
      height: parseFloat(element.style.height),
    }
    if (sameBox(box, section.box)) return
    const next: Record<string, Box> = {}
    const expected: Record<string, Box> = {}
    const dx = box.x - section.box.x
    const dy = box.y - section.box.y
    for (const [ref, from] of Object.entries(members)) {
      next[ref] = { ...from, x: from.x + dx, y: from.y + dy }
      expected[ref] = from
    }
    void stores
      .write(target.page, next, expected, undefined, {
        boxes: { [section.name]: box },
        expected: { [section.name]: section.box },
      })
      .then((landed) => {
        if (!landed) placeSection(section.name, section.box)
      })
  }

  // Captures Esc ahead of the registry's earlier listener, which would also clear.
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    // With no drag there is nothing to put back, though a corner press is a `resize`.
    if (!moved) return
    const root = overlay()
    showCopies([])
    if (gesture.kind === 'placed') {
      gesture.move.cancel()
      shiftElementOutline(0, 0)
      shiftElementPins(target.viewport, gesture.key, 0, 0)
      showGhost(null)
    } else if (gesture.kind === 'element-resize') {
      gesture.resize.cancel()
    } else if (gesture.kind === 'rotate') {
      gesture.rotate.cancel()
    } else if (gesture.kind === 'group' || gesture.kind === 'group-resize') {
      gesture.edit.cancel()
      shiftPins([], 0, 0)
    } else if (gesture.kind === 'section-resize') {
      placeSection(gesture.section.name, gesture.section.box)
    } else if (gesture.kind === 'carry') {
      carriedStore.setState({ carried: null })
      reorder(null, gesture.key)
      showGhost(null)
    } else if (gesture.kind === 'marquee' || gesture.kind === 'inner-marquee') {
      if (root) drawRest(root)
    } else if (
      gesture.kind === 'move' ||
      gesture.kind === 'resize' ||
      gesture.kind === 'section-move'
    ) {
      if (gesture.kind === 'section-move') {
        placeSection(gesture.section.name, gesture.section.box)
      }
      putFramesBack(gesture.boxes)
      if (root) {
        // No write lands, so React has no changed prop to redraw a resize from.
        if (gesture.kind === 'resize') drawResize(root, gesture.boxes)
        drawRest(root)
      }
      shiftElementOutline(0, 0)
      shiftPins([], 0, 0)
    } else {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    markCarrying(false)
    gesture = { kind: 'none' }
  }

  // A drag follows Ctrl, Shift, and Alt at once, rather than waiting for the next move.
  const onKey = (event: KeyboardEvent) => {
    if (!MODIFIERS.has(event.key) || !moved || !last) return
    // Alt let go focuses the browser's own menu on Windows and Linux.
    if (event.key === 'Alt') event.preventDefault()
    const held = (key: string, flag: boolean) =>
      event.key === key ? event.type === 'keydown' : flag
    update(
      new MouseEvent('mousemove', {
        clientX: last.clientX,
        clientY: last.clientY,
        ctrlKey: held('Control', event.ctrlKey),
        shiftKey: held('Shift', event.shiftKey),
        altKey: held('Alt', event.altKey),
      }),
    )
  }

  const behavior = drag<HTMLElement, unknown>()
    .container(() => target.viewport)
    // A Ctrl-press counts, since Ctrl turns snapping off rather than meaning right-click.
    .filter((event: MouseEvent) => event.button === 0 && moveToolOn())
    .touchable(false)
    .on('start', (event: { sourceEvent: MouseEvent }) => {
      start(event.sourceEvent)
      addEventListener('keydown', onEscape, true)
      addEventListener('keydown', onKey)
      addEventListener('keyup', onKey)
    })
    .on('drag', (event: { sourceEvent: MouseEvent }) => {
      const source = event.sourceEvent
      last = source
      if (gesture.kind === 'divider') {
        stores.splitAt(source.clientX)
        return
      }
      if (!moved) {
        const distance = Math.hypot(
          source.clientX - pressed.x,
          source.clientY - pressed.y,
        )
        if (distance <= CLICK_DISTANCE) return
        // Waits on whether the press is on the bare body, which the next move reads. An Alt-drag never marquees.
        if (
          gesture.kind === 'press' &&
          gesture.inner === null &&
          !source.altKey
        ) {
          return
        }
        // Waits on the pick, and on the selection measuring it, so the carry reads where it draws.
        if (
          gesture.kind === 'pick' &&
          (gesture.picked === undefined ||
            (gesture.picked !== null && !stores.measured(gesture.picked)))
        ) {
          return
        }
        moved = true
        holdHover(true)
        begin()
        markCarrying(CARRIES.has(gesture.kind))
      }
      update(source)
    })
    .on('end', (event: { sourceEvent: MouseEvent }) => {
      removeEventListener('keydown', onEscape, true)
      removeEventListener('keydown', onKey)
      removeEventListener('keyup', onKey)
      markCarrying(false)
      holdHover(false)
      finish(event.sourceEvent)
      last = null
    })

  // A Ctrl-press on a Mac is a right-click, whose menu would eat the drag.
  const noMenu = (event: MouseEvent) => {
    if (event.ctrlKey && event.button === 0) event.preventDefault()
  }

  // A corner lands once the frame reflows, a frame after the drag drew its box.
  const stopCorners = subscribeCorners(() => {
    if (gesture.kind === 'resize' && reflowing) followPins(reflowing)
  })

  const selectionOfHit = d3Select(hit)
  selectionOfHit.call(behavior)
  hit.addEventListener('contextmenu', noMenu)
  return {
    detach: () => {
      stopCorners()
      clearTimeout(revealing)
      markCarrying(false)
      holdHover(false)
      showGhost(null)
      showCopies([])
      selectionOfHit.on('.drag', null)
      hit.removeEventListener('contextmenu', noMenu)
      removeEventListener('keydown', onEscape, true)
      removeEventListener('keydown', onKey)
      removeEventListener('keyup', onKey)
    },
    cursorAt,
    dropPicks: () => {
      presses += 1
    },
  }
}

/** The inspector text field focus sits in, which a press on the canvas leaves. */
// A scrub track applies as it moves and holds no edit to leave, so a press
// after one acts at once rather than only blurring it.
function inspectorField(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement &&
    active.matches('input:not([type="range"]), textarea') &&
    active.closest('[data-inspector]')
    ? active
    : null
}

function inBox(box: Box, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  )
}

/** The last match under a screen point, being the one drawn on top. */
function topmost(
  layer: ParentNode,
  selector: string,
  point: { clientX: number; clientY: number },
): HTMLElement | null {
  const matches = [...layer.querySelectorAll<HTMLElement>(selector)].reverse()
  return (
    matches.find((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return (
        point.clientX >= left &&
        point.clientX <= right &&
        point.clientY >= top &&
        point.clientY <= bottom
      )
    }) ?? null
  )
}

function shiftBox(box: Box, dx: number, dy: number): Box {
  return { ...box, x: box.x + dx, y: box.y + dy }
}

function roundBox(box: Box): Box {
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
  }
}

function rectFrom(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}
