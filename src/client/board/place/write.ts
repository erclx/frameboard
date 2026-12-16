import { toast } from '@/client/components/ui/toast'
import { type LiveStore, liveStore } from '@/client/live/store'
import { type Held, type Structure, structure } from '@/client/live/structure'
import { BoardWriteError, writeBoard } from '@/client/live/write'
import { placesFree } from '@/shared/frame-bridge/gap'
import type { Placement } from '@/shared/frame-bridge/live-element'
import type { UnwrapPlace } from '@/shared/frame-bridge/messages'
import { pageBox } from '@/shared/frame-device'
import { clearOf, drawnExtent } from '@/shared/frame-widths'
import { elementFrameName, NAME_MAX_LENGTH, nextFreeName } from '@/shared/names'
import type {
  Centered,
  ExtractResult,
  InsertResult,
  MoveResult,
  PlaceResult,
  RemoveResult,
  UnwrapResult,
  WrapResult,
} from '@/shared/records/edit'
import type { ElementTree, TreeElement } from '@/shared/records/elements'
import type { FrameRecord } from '@/shared/records/list'

import { assetUrl } from '../assets/describe'
import type { PlaceableFile } from '../assets/drag'
import { request } from '../bridge/channel'
import { shownHashOf } from '../bridge/shown'
import { reservedOn } from '../claims/reservations'
import { WaitDropped, whenFree } from '../claims/waiting'
import { askThroughReload } from '../element/through-reload'
import { catchUpTree, fetchTree, readTree, treeOf } from '../element/tree'
import { afterGap, gapAfter, partOfCopy, siblingGap } from '../element/walk'
import { liveIframe } from '../frame-dom'
import type { Box } from '../geometry/box'
import { freeSpot } from '../inspector/element/styles'
import { inFrameTurn, type Landed, sentence } from '../inspector/element/write'
import { reportRefusal } from '../left-panel/page-actions'
import { elementRowKey, openRows } from '../left-panel/tab-store'
import { type ModeStore, modeStore } from '../mode'
import { type BoardPoint, frameUnder } from '../notes/pick'
import {
  awaitHash,
  type ElementKey,
  rememberHash,
  select,
  selectedElements,
  selectElement,
  selectElements,
  type SelectionStore,
  selectionStore,
} from '../selection'
import { canvasView } from '../view'
import type { DropGhost } from './asset-drop'
import {
  type AssetSize,
  fitFromPointer,
  naturalSize,
  placedSize,
} from './asset-size'
import { crossInto } from './cross'
import type { FlowGuess } from './flow-guess'
import {
  copySpotIn,
  type FrameGap,
  gapUnder,
  type LandedSpot,
  landingAt,
  moveGapUnder,
  spotIn,
} from './gap'

/** What a placement tool writes, as `POST /api/frames/insert` names it. */
export type PlacedKind =
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'divider'
  | 'asset'
  | 'component'

export interface PlaceDeps {
  selection?: SelectionStore
  mode?: ModeStore
  live?: LiveStore
  send?: typeof fetch
  /** Shows a refusal, the kit's toast by default. */
  notify?: (refusal: { title: string; description: string }) => void
  /**
   * A rectangle's, an ellipse's, or a file's size in CSS pixels as a drag
   * drew it, else the default 100 by 100, or for a file `placedSize`.
   */
  size?: { width: number; height: number }
  /** The file an asset places, with the size it draws at on its own. */
  asset?: { path: string; natural: AssetSize | null }
  /** The top left corner of the box a drag drew, where an element placed out of the flow lands. */
  corner?: BoardPoint
  /** The main a component copy places, by its tag. */
  component?: string
  /** The canvas's scale, which a second copy's step past the first reads. */
  zoom?: () => number
}

interface PlaceFileDeps extends PlaceDeps {
  /** Reads a file's natural size, from the server in the app. */
  measure?: typeof naturalSize
}

/** How far a new copy lands past one drawn from the same corner, in screen pixels, so it shows at any zoom. */
const COPY_STEP = 16

/** The side a Rectangle or an Ellipse takes with no drag, as the insert route writes it. */
const SHAPE_SIDE = 100

/** An element a tool placed, with the centering a Text wrote on the shape it landed in. */
export interface PlacedKey extends ElementKey {
  centered?: Centered
}

/**
 * Places one element at the gap under a point in the frame's turn, free where
 * `placesFree` says so. A held frame or an unloaded iframe is refused with
 * nothing sent, since its indices would go stale.
 */
export async function placeElement(
  container: ParentNode,
  page: string,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  kind: PlacedKind,
  {
    selection = selectionStore,
    mode = modeStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    size,
    asset,
    corner,
    component,
    zoom = canvasView.zoom,
  }: PlaceDeps = {},
): Promise<PlacedKey | null> {
  const under = await gapUnder(container, frames, at, kind === 'text')
  if (!under || (kind === 'asset' && !asset)) return null
  if (kind === 'component' && component === undefined) return null
  const { gap } = under
  const free = kind !== 'divider' && placesFree(gap)
  const point = corner ?? at
  const fit = free && asset && !size ? fitAt(asset.natural, point, under) : null
  // Its main alone knows its size, so the page answers where it centers.
  const copied =
    free && component !== undefined
      ? await copySpotIn(container, under, at, component, COPY_STEP / zoom())
      : null
  const spot = free
    ? {
        ...(copied ??
          spotFor(kind, fit?.corner ?? point, under, !corner && !size)),
        // The gap chose a free spot on its own, so a parent that cannot take it joins the flow instead.
        orFlow: true,
      }
    : undefined
  const element =
    kind === 'component'
      ? { kind, name: component }
      : kind === 'asset' && asset
        ? {
            kind,
            path: asset.path,
            ...(size ?? fit?.size ?? placedSize(asset.natural, gap.room)),
          }
        : kind === 'divider'
          ? { kind, vertical: gap.row }
          : kind === 'text' || !size
            ? { kind }
            : { kind, ...size }
  return writeAtGap(
    under,
    'Nothing placed',
    (from) => ({
      url: '/api/frames/insert',
      body: {
        ref: under.frame.ref,
        hash: from,
        parent: gap.parent,
        before: gap.before,
        element,
        ...(spot ? { at: spot } : {}),
      },
    }),
    (placed) => {
      selectElement(selection, page, placed)
      mode.setState({ tool: 'move' })
    },
    { live, send, notify },
  )
}

/**
 * A file dropped free at `point`, fitted to its container and to the frame
 * past the point, with the board corner it lands at once stepped back from
 * an edge too near to hold it.
 */
export function fitAt(
  natural: AssetSize | null,
  point: BoardPoint,
  { frame, gap }: FrameGap,
): { size: AssetSize; corner: BoardPoint } {
  const page = pageBox(frame.box, frame.device, frame.turn)
  const { size, back } = fitFromPointer(natural, gap.room, {
    x: page.x + page.width - point.x,
    y: page.y + page.height - point.y,
  })
  return { size, corner: { x: point.x - back.x, y: point.y - back.y } }
}

/**
 * Where a free placement lands on the board, a Text at its corner alone,
 * since its size comes from its word, and a shape or file at its box.
 */
export type GhostSpot =
  | { kind: 'text'; x: number; y: number }
  | {
      kind: Exclude<PlacedKind, 'text' | 'divider'>
      x: number
      y: number
      width: number
      height: number
    }

/**
 * The spot a click of the tool placing `kind` lands at under `at`, read as
 * `placeElement` reads it, null where the element joins the flow and the
 * drop line shows the gap instead.
 */
export function ghostFor(
  kind: PlacedKind,
  at: BoardPoint,
  under: FrameGap,
  natural: AssetSize | null = null,
): GhostSpot | null {
  if (kind === 'divider' || !placesFree(under.gap)) return null
  if (kind === 'text') return { kind, x: at.x, y: at.y }
  if (kind === 'asset') {
    const { size, corner } = fitAt(natural, at, under)
    return { kind, ...corner, ...size }
  }
  const half = SHAPE_SIDE / 2
  return {
    kind,
    x: at.x - half,
    y: at.y - half,
    width: SHAPE_SIDE,
    height: SHAPE_SIDE,
  }
}

/**
 * The `left` and `top` an element placed out of the flow at `point` takes,
 * against the box the gap's container anchors it to. A clicked shape centers
 * on the point, so it sits under the pointer.
 */
function spotFor(
  kind: PlacedKind,
  point: BoardPoint,
  { frame, gap }: FrameGap,
  clicked: boolean,
): { left: number; top: number } {
  const centered = clicked && (kind === 'rectangle' || kind === 'ellipse')
  const inset = centered ? SHAPE_SIDE / 2 : 0
  const round = (value: number) => Math.round(value * 100) / 100
  const page = pageBox(frame.box, frame.device, frame.turn)
  return {
    left: round(point.x - page.x - gap.origin.x - inset),
    top: round(point.y - page.y - gap.origin.y - inset),
  }
}

/**
 * Places `file` under a board point as `placeElement` places an asset, at
 * the size a drag drew, else at its natural size read first, capped at its
 * container's width and, placed free, at the frame past the point.
 */
export async function placeFile(
  container: ParentNode,
  page: string,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  file: PlaceableFile,
  { measure = naturalSize, ...deps }: PlaceFileDeps = {},
): Promise<ElementKey | null> {
  const natural = deps.size
    ? null
    : await measure(assetUrl(file.project, file.path), file.kind)
  return placeElement(container, page, frames, at, 'asset', {
    ...deps,
    asset: { path: file.path, natural },
  })
}

/** A new frame's name stem when a file's own gives none. */
const FILE_FRAME_NAME = 'frame'

/** Leaves room under the name limit for the suffix a taken name grows. */
const FILE_FRAME_STEM = NAME_MAX_LENGTH - 8

/**
 * The name a frame made for the file at `path` asks for: the file's stem
 * with each run of characters a name cannot hold turned to one dash, opening
 * on a letter or digit, else `frame`.
 */
export function fileFrameName(path: string): string {
  const file = path.split('/').at(-1) ?? path
  const stem = file.includes('.') ? file.slice(0, file.lastIndexOf('.')) : file
  const name = stem
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, FILE_FRAME_STEM)
    .replace(/-+$/, '')
  return name === '' ? FILE_FRAME_NAME : name
}

/**
 * The box a frame made for a file takes around a board point: the file's
 * size as `placedSize` reads it with no container to cap it, centered on the
 * point, so a wide video does not land almost wholly off screen.
 */
export function fileFrameBox(natural: AssetSize | null, at: BoardPoint): Box {
  const size = placedSize(natural, 0)
  return {
    x: Math.round(at.x - size.width / 2),
    y: Math.round(at.y - size.height / 2),
    ...size,
  }
}

/** What a page's canvas draws: each frame's drawn extent and each reserved frame's box. */
function takenOn(page: string, live: LiveStore): Box[] {
  const frames = pageFrames(page, live)
  return [
    ...frames.map((frame) => drawnExtent(frame.box, frame.widths, frame)),
    ...reservedOn(live.getState().claims, frames, page).map(
      ({ claim }) => claim.box,
    ),
  ]
}

/** What `placeFileFrame` reads and writes through, the app's own by default. */
interface FileFrameDeps {
  /** Reads a file's natural size, from the server in the app. */
  measure?: typeof naturalSize
  selection?: SelectionStore
  calls?: Pick<Structure, 'addFrame'>
  /** Shows a refusal, a toast by default. */
  report?: (error: unknown) => void
}

/**
 * Adds a frame the file's size around a point, holding the file, in one write
 * and one undo step, an audio's frame hugging its player's height. Under
 * `clear` it lands clear of the page's frames rather than over one.
 */
export async function placeFileFrame(
  page: string,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  file: PlaceableFile,
  {
    measure = naturalSize,
    selection = selectionStore,
    calls = structure,
    report = reportRefusal("Couldn't add a frame"),
    taken,
  }: FileFrameDeps & {
    /** Boxes the frame slides clear of where it would land over one. */
    taken?: readonly Box[]
  } = {},
): Promise<FrameRecord | null> {
  const natural = await measure(assetUrl(file.project, file.path), file.kind)
  const box = fileFrameBox(natural, at)
  const { x, y, width, height } = taken ? clearOf(box, taken) : box
  const name = nextFreeName(
    fileFrameName(file.path),
    frames.map((frame) => frame.name),
  )
  try {
    const added = await calls.addFrame(
      `${page}/${name}`,
      file.kind === 'audio' ? { width } : { width, height },
      x,
      y,
      file.path,
    )
    select(selection, page, [added.ref])
    return added
  } catch (error) {
    report(error)
    return null
  }
}

/**
 * Lands a file in a frame of its own at the center of the view, slid clear
 * of the page's frames so it never lands on top of one, doing nothing while
 * no canvas is mounted.
 */
export async function placeAtCenter(
  file: PlaceableFile,
  {
    view = canvasView,
    live = liveStore,
    ...deps
  }: ShownDeps & FileFrameDeps = {},
): Promise<FrameRecord | null> {
  const page = view.page()
  const visible = view.visible()
  if (page === null || visible === null) return null
  const at = {
    x: visible.x + visible.width / 2,
    y: visible.y + visible.height / 2,
  }
  return placeFileFrame(page, pageFrames(page, live), at, file, {
    ...deps,
    taken: takenOn(page, live),
  })
}

/**
 * A frame's record and the board area of its page the canvas shows, null for
 * a frame of another page or one wholly out of view.
 */
export function frameInView(
  ref: string,
  { view = canvasView, live = liveStore }: ShownDeps = {},
): { frame: FrameRecord; part: Box } | null {
  const visible = view.visible()
  const frame = pageFrames(view.page(), live).find(
    (candidate) => candidate.ref === ref,
  )
  if (!frame || visible === null) return null
  const page = pageBox(frame.box, frame.device, frame.turn)
  const x = Math.max(page.x, visible.x)
  const y = Math.max(page.y, visible.y)
  const width = Math.min(page.x + page.width, visible.x + visible.width) - x
  const height = Math.min(page.y + page.height, visible.y + visible.height) - y
  return width > 0 && height > 0
    ? { frame, part: { x, y, width, height } }
    : null
}

/**
 * Lands a file at the center of the part of one frame in view, as a drop
 * there would, whatever is stacked above it. Null with nothing written while
 * the frame is out of view or has no live page.
 */
export async function placeInFrame(
  ref: string,
  file: PlaceableFile,
  {
    container = document,
    view = canvasView,
    live = liveStore,
    ...deps
  }: PlaceFileDeps &
    ShownDeps & {
      /** Holds the frames' iframes, the whole document in the app. */
      container?: ParentNode
    } = {},
): Promise<ElementKey | null> {
  const page = view.page()
  const shown = frameInView(ref, { view, live })
  if (page === null || !shown) return null
  const { frame, part } = shown
  const at = { x: part.x + part.width / 2, y: part.y + part.height / 2 }
  // The named frame alone, so one stacked above it never takes the file.
  return placeFile(container, page, [frame], at, file, { ...deps, live })
}

/** What the canvas shows and the board it shows it from, the app's own by default. */
interface ShownDeps {
  view?: Pick<typeof canvasView, 'page' | 'visible'>
  live?: LiveStore
}

/** Every frame of a page as the live board holds it. */
function pageFrames(
  page: string | null,
  live: LiveStore,
): readonly FrameRecord[] {
  return (
    live
      .getState()
      .board?.projects.flatMap((project) => project.pages)
      .find((record) => record.ref === page)?.frames ?? []
  )
}

/**
 * Lands the selected element where a drag `by` this far dropped it, in its own
 * frame or another: free in a plain container where it can stand on its own,
 * else in the gap. Sends nothing for no change, a page reloaded to other
 * bytes, or a held frame.
 */
export async function moveElement(
  container: ParentNode,
  page: string,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  key: ElementKey,
  by: BoardPoint,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: Omit<PlaceDeps, 'mode' | 'size'> = {},
): Promise<ElementKey | null> {
  const deps = { selection, live, send, notify }
  // Asked together, so both read the page the release left.
  const [under, landing] = await Promise.all([
    moveGapUnder(container, frames, at, key),
    landingAt(container, frames, key, by),
  ])
  if (!under) return null
  const own = under.frame.ref === key.frame
  const iframe = liveIframe(key.frame)
  const shown = own ? under.hash : iframe && shownHashOf(iframe)
  // One that cannot stand on its own, such as a table row, goes to the gap alone.
  const free = placesFree(under.gap) && landing !== null
  if (shown !== key.hash) {
    notify({
      title: 'Nothing moved',
      description: 'The frame changed during the drag, so nothing was written.',
    })
    return null
  }
  if (!own) {
    const crossed = await crossInto(
      under,
      page,
      [{ key, box: null, landing: free ? landing : null }],
      deps,
    )
    return crossed?.[0] ?? null
  }
  const spot = free ? spotIn(under, landing) : null
  if (spot && landing?.parent === under.gap.parent) {
    if (by.x === 0 && by.y === 0) return null
    const placed = await placeFree(page, key, spot, deps)
    return placed ? (selection.getState().element ?? null) : null
  }
  return writeAtGap(
    under,
    'Nothing moved',
    (from) => ({
      url: '/api/frames/move',
      body: {
        ref: key.frame,
        hash: from,
        index: key.index,
        parent: under.gap.parent,
        before: spot ? null : under.gap.before,
        ...(spot ? { spot } : {}),
      },
    }),
    (moved) => selectElement(selection, page, moved),
    { live, send, notify },
  )
}

/** The deps an Alt drag's copy reads, with the frame's tree at the bytes it goes from. */
type CopyDeps = Omit<PlaceDeps, 'mode' | 'size'> & {
  /** The frame's tree at a hash, null when it no longer holds those bytes. */
  tree?: (ref: string, hash: string) => Promise<ElementTree | null>
}

const NOT_COPIED = 'Nothing duplicated'
const NOT_PASTED = 'Nothing pasted'

/**
 * The element's row and its frame's tree, or why no copy is made of it: a
 * locked element takes no press, and a part of a component copy stays closed.
 */
async function copySource(
  key: ElementKey,
  tree: NonNullable<CopyDeps['tree']>,
): Promise<{ held: ElementTree; row: TreeElement } | string> {
  const held = await tree(key.frame, key.hash)
  const row = held?.elements.find((element) => element.index === key.index)
  if (!held || !row) {
    return 'The frame changed since it was read, so nothing was written.'
  }
  if (row.locked) return 'The element is locked, so nothing was written.'
  if (partOfCopy(held.elements, key.index)) {
    return 'A component copy stays closed to hand edits, so nothing was written.'
  }
  return { held, row }
}

/** Sends one copy of `key` to a gap, `at` placing it there out of the flow, then selects it. */
async function sendCopy(
  page: string,
  key: ElementKey,
  gap: { parent: number; before: number | null },
  at: { left: number; top: number } | LandedSpot | undefined,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: CopyDeps,
): Promise<ElementKey | null> {
  const ref = key.frame
  const answer = await writeShifting<InsertResult>(
    ref,
    key.hash,
    NOT_COPIED,
    (from) => ({
      url: '/api/frames/insert',
      body: {
        ref: key.frame,
        hash: from,
        parent: gap.parent,
        before: gap.before,
        element: { kind: 'copy', index: key.index },
        ...(at ? { at } : {}),
      },
    }),
    ({ index, hash }) =>
      selectElement(selection, page, { frame: ref, index, hash }),
    { live, send, notify },
  )
  return answer && { frame: ref, index: answer.index, hash: answer.hash }
}

/**
 * Lands one copy of an element where an Alt drag `by` this far dropped it, as
 * `moveElement` lands it, or right after the original where the gap there is
 * its own place. Refused outside its frame.
 */
export async function copyElement(
  container: ParentNode,
  page: string,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  key: ElementKey,
  by: BoardPoint,
  {
    tree = treeAtHash,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    ...deps
  }: CopyDeps = {},
): Promise<ElementKey | null> {
  const refuse = (description: string) => {
    notify({ title: NOT_COPIED, description })
    return null
  }
  if (frameUnder(frames, at)?.ref !== key.frame) {
    return refuse('A copy lands in its own frame, so nothing was written.')
  }
  const source = await copySource(key, tree)
  if (typeof source === 'string') return refuse(source)
  const [under, landing] = await Promise.all([
    moveGapUnder(container, frames, at, key),
    landingAt(container, frames, key, by),
  ])
  if (under && landing && placesFree(under.gap)) {
    return sendCopy(
      page,
      key,
      { parent: under.gap.parent, before: null },
      spotIn(under, landing),
      { ...deps, notify },
    )
  }
  const gap =
    under?.gap ?? gapAfter(source.held.elements, key.index, source.held.body)
  if (!gap)
    return refuse(
      'The frame changed since it was read, so nothing was written.',
    )
  return sendCopy(page, key, gap, undefined, { ...deps, notify })
}

/**
 * Lands one copy of a placed element at the offsets a drag released at, last
 * in the original's parent so it stacks above, keeping the original put.
 */
export async function copyPlaced(
  page: string,
  key: ElementKey,
  offsets: { left: number; top: number },
  {
    tree = treeAtHash,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    ...deps
  }: CopyDeps = {},
): Promise<ElementKey | null> {
  const source = await copySource(key, tree)
  if (typeof source === 'string') {
    notify({ title: NOT_COPIED, description: source })
    return null
  }
  const { held, row } = source
  const body = held.body ?? (held.elements[0]?.index ?? 0) - 1
  return sendCopy(
    page,
    key,
    { parent: row.parent ?? body, before: null },
    offsets,
    { ...deps, notify },
  )
}

/** One of several elements an Alt drag copies, and where its copy sits when it is out of the flow. */
export interface CopiedElement {
  key: ElementKey
  at?: { left: number; top: number }
}

/**
 * Lands one copy of each element of a frame as one write and one undo step,
 * selecting every copy and keeping every original put. The server refuses
 * them all for a locked element or a part of a component copy.
 */
export async function copyGroup(
  page: string,
  elements: readonly CopiedElement[],
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: Omit<CopyDeps, 'tree'> = {},
): Promise<ElementKey[] | null> {
  const [first] = elements
  if (!first) return null
  const { frame, hash } = first.key
  const keysOf = ({ indexes = [], hash }: InsertResult) =>
    indexes.map((index) => ({ frame, index, hash }))
  const answer = await writeShifting<InsertResult>(
    frame,
    hash,
    NOT_COPIED,
    (from) => ({
      url: '/api/frames/insert',
      body: {
        ref: frame,
        hash: from,
        element: {
          kind: 'copies',
          items: elements.map(({ key: { index }, at }) => ({
            index,
            ...(at ? { at } : {}),
          })),
        },
      },
    }),
    (copied) => selectElements(selection, page, keysOf(copied)),
    { live, send, notify },
  )
  return answer && keysOf(answer)
}

/** A selected element Ctrl+D copies, with the `left` and `top` it holds when placed out of the flow. */
export interface DuplicatedElement {
  key: ElementKey
  placed: { left: number; top: number } | null
}

/**
 * The copies the last Ctrl+D landed, where each placed one landed, and how far
 * from its original, kept in this tab while the selection stays on them.
 */
let lastDuplicate: {
  frame: string
  landed: ReadonlyMap<number, { left: number; top: number } | null>
  step: { dx: number; dy: number }
  stop: () => void
} | null = null

/** Drops the remembered copies, so the next Ctrl+D lands at its originals' own offsets. */
export function forgetDuplicate(): void {
  lastDuplicate?.stop()
  lastDuplicate = null
}

/** Whether the keys name exactly the remembered copies, at whatever bytes a move of them left. */
function onCopies(keys: readonly ElementKey[]): boolean {
  const last = lastDuplicate
  return (
    last !== null &&
    keys.length === last.landed.size &&
    keys.every(
      ({ frame, index }) => frame === last.frame && last.landed.has(index),
    )
  )
}

/**
 * How far past the selection the next copies land: none for a fresh selection,
 * and for the copies the last Ctrl+D landed, the step it took plus however far
 * the copies were moved since.
 */
function repeatStep(elements: readonly DuplicatedElement[]): {
  dx: number
  dy: number
} {
  const last = lastDuplicate
  if (!last || !onCopies(elements.map(({ key }) => key)))
    return { dx: 0, dy: 0 }
  for (const { key, placed } of elements) {
    const landed = last.landed.get(key.index)
    if (placed && landed) {
      return {
        dx: last.step.dx + placed.left - landed.left,
        dy: last.step.dy + placed.top - landed.top,
      }
    }
  }
  return last.step
}

/**
 * Lands one copy of each selected element as one undo step, an in-flow one
 * after its original and a placed one at its own offsets, stacked above, or
 * as far past moved copies as `repeatStep` reads.
 */
export async function duplicateElements(
  page: string,
  elements: readonly DuplicatedElement[],
  deps: Omit<CopyDeps, 'tree'> = {},
): Promise<ElementKey[] | null> {
  const step = repeatStep(elements)
  // In document order, which the server answers the copies' indexes in.
  const items = elements
    .toSorted((a, b) => a.key.index - b.key.index)
    .map(({ key, placed }) => ({
      key,
      ...(placed
        ? { at: { left: placed.left + step.dx, top: placed.top + step.dy } }
        : {}),
    }))
  const copied = await copyGroup(page, items, deps)
  forgetDuplicate()
  const [first] = items
  if (!copied || !first || copied.length !== items.length) return copied
  const { selection = selectionStore } = deps
  // A delete, an undo, or another insert moves the selection off the copies, and with it the indices they held.
  const stop = selection.subscribe((state) => {
    if (!onCopies(selectedElements(state))) forgetDuplicate()
  })
  lastDuplicate = {
    frame: first.key.frame,
    landed: new Map(
      copied.map((key, at) => [key.index, items[at]?.at ?? null]),
    ),
    step,
    stop,
  }
  return copied
}

/** What a cut of elements answers: what the clipboard holds, and the frame's hash once they are out. */
type CutAnswer = Held & { ref: string; hash: string }

/**
 * Cuts the selected elements of one frame onto the board clipboard in the
 * frame's turn, as one undo step, then selects the frame they left.
 */
export async function cutElements(
  page: string,
  keys: readonly ElementKey[],
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: Omit<CopyDeps, 'tree'> = {},
): Promise<Held | null> {
  const [first] = keys
  if (!first) return null
  return writeShifting<CutAnswer>(
    first.frame,
    first.hash,
    'Nothing cut',
    (from) => ({
      url: '/api/clipboard/cut',
      body: {
        elements: keys.map(({ index }) => ({
          ref: first.frame,
          hash: from,
          index,
        })),
      },
    }),
    () => select(selection, page, [first.frame]),
    { live, send, notify },
  )
}

/**
 * Pastes the held elements in the frame's turn, right after the selected
 * element in its parent, or last in the selected frame's body at the bytes it
 * holds now, a placed one at its own offsets, then selects them.
 */
export async function pasteHeldElements(
  page: string,
  { frame, element }: { frame: string; element: ElementKey | null },
  {
    tree = treeAtHash,
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: CopyDeps = {},
): Promise<ElementKey[] | null> {
  const read = element
    ? await tree(frame, element.hash)
    : await fetchTree(frame, send).catch(() => null)
  const gap = !read
    ? undefined
    : element
      ? gapAfter(read.elements, element.index, read.body)
      : {
          parent: read.body ?? (read.elements[0]?.index ?? 0) - 1,
          before: null,
        }
  if (!read || !gap) {
    notify({
      title: NOT_PASTED,
      description:
        'The frame changed since it was read, so nothing was written.',
    })
    return null
  }
  const keysOf = ({ indexes = [], hash }: InsertResult) =>
    indexes.map((index) => ({ frame, index, hash }))
  const answer = await writeShifting<InsertResult>(
    frame,
    read.hash,
    NOT_PASTED,
    (from) => ({
      url: '/api/clipboard/paste',
      body: { into: { ref: frame, hash: from, ...gap } },
    }),
    (pasted) => selectElements(selection, page, keysOf(pasted)),
    { live, send, notify },
  )
  return answer && keysOf(answer)
}

/**
 * The frame a release makes of an element drawn at `box`, named as the server
 * names it, with no name while the tree held is of other bytes.
 */
export function elementGhost(
  { frame, index, hash }: ElementKey,
  box: Box,
  frames: readonly FrameRecord[],
  tree: ElementTree | null = treeOf(frame),
): DropGhost {
  const row =
    tree?.hash === hash
      ? tree.elements.find((element) => element.index === index)
      : undefined
  return {
    box: {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.max(1, Math.round(box.width)),
      height: Math.max(1, Math.round(box.height)),
    },
    name: row
      ? nextFreeName(
          elementFrameName(row.named ? row.name : null, row.tag),
          frames.map(({ name }) => name),
        )
      : null,
    hugging: 'both',
  }
}

/**
 * Moves the selected element out of its frame into a hugging frame of its own
 * at `box`, in the frame's turn, then selects that frame. Answers its ref, or
 * null with nothing sent while the source frame is held.
 */
export async function extractElement(
  page: string,
  key: ElementKey,
  box: Box,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: Omit<PlaceDeps, 'mode' | 'size'> = {},
): Promise<string | null> {
  const answer = await writeShifting<ExtractResult>(
    key.frame,
    key.hash,
    'Nothing moved',
    (from) => ({
      url: '/api/frames/extract',
      body: { ref: key.frame, hash: from, index: key.index, box },
    }),
    ({ frame }) => select(selection, page, [frame]),
    { live, send, notify },
  )
  return answer?.frame ?? null
}

/**
 * Moves an element among its siblings. The gap is read in the frame's turn, so
 * a move queued behind another goes from the index and hash that one answered
 * rather than from the tree the press saw.
 */
export async function moveElementTo(
  page: string,
  key: ElementKey,
  to: (place: number, count: number) => number,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    tree = treeAtHash,
    into,
    after,
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    /** The frame's tree at a hash, null when it no longer holds those bytes. */
    tree?: (ref: string, hash: string) => Promise<ElementTree | null>
    /** The element, by its index at the key's bytes, that it moves inside as the last child, in place of a sibling place. */
    into?: number
    /** The element, by its index at the key's bytes, that it lands right after, one level up from its own place. */
    after?: number
  } = {},
): Promise<ElementKey | null> {
  const ref = key.frame
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title: 'Nothing moved',
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return null
  }

  let landed: ElementKey | null = null
  await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const before = prior ? await prior : undefined
    if (before === null) return null
    // Follows a move ahead, while any other shift leaves its own hash to be refused.
    const follows = before !== undefined && before.from.includes(key.hash)
    const moved = follows
      ? (before.moves?.get(slot(key.hash, key.index)) ??
        before.at.get(key.index))
      : undefined
    const rebased = follows && (!before.shifted || moved !== undefined)
    const from = rebased ? before.to : key.hash
    const index = rebased ? (moved ?? key.index) : key.index
    const held = await tree(ref, from)
    if (!held) {
      notify({
        title: 'Nothing moved',
        description:
          'The frame changed since it was read, so nothing was written.',
      })
      return null
    }
    const target = into ?? after
    const anchor =
      target === undefined
        ? undefined
        : rebased
          ? (before.moves?.get(slot(key.hash, target)) ??
            (before.shifted ? undefined : (before.at.get(target) ?? target)))
          : target
    if (target !== undefined && anchor === undefined) {
      notify({
        title: 'Nothing moved',
        description:
          'The frame changed since it was read, so nothing was written.',
      })
      return null
    }
    const gap =
      anchor === undefined
        ? siblingGap(held.elements, index, to, held.body)
        : into === undefined
          ? afterGap(held.elements, index, anchor, held.body)
          : nestGap(held.elements, index, anchor)
    // Nothing written keeps every index, so a write behind goes as it would have.
    if (!gap) {
      return before ?? { from: [from], to: from, at: new Map(), shifted: false }
    }
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const answer = await writeBoard<MoveResult>(
        '/api/frames/move',
        { ref, hash: from, index, parent: gap.parent, before: gap.before },
        'POST',
        send,
      )
      rememberHash(ref, answer.hash)
      void catchUpTree(ref, answer.hash)
      landed = { frame: ref, index: answer.index, hash: answer.hash }
      selectElement(selection, page, landed)
      const at = new Map(follows ? before.at : [])
      at.set(key.index, answer.index)
      // Only this element's addresses carry forward, since every other index shifted.
      const moves = new Map<string, number>()
      for (const [address, now] of (follows && before.moves) || []) {
        if (now === index) moves.set(address, answer.index)
      }
      moves.set(slot(key.hash, key.index), answer.index)
      moves.set(slot(from, index), answer.index)
      return {
        from: follows ? [...before.from, from] : [from],
        to: answer.hash,
        at,
        shifted: true,
        moves,
      }
    } catch (error) {
      // The edit ahead stays in the file, so only the element itself stayed.
      notify({
        title: 'Nothing moved',
        description: `${
          error instanceof BoardWriteError
            ? sentence(error.message)
            : 'The board could not be reached, so nothing was written.'
        } The element stays where it was.`,
      })
      return null
    } finally {
      done()
    }
  })
  return landed
}

/** The key a sibling move's trace files an element under, by the bytes and index it was addressed at. */
function slot(hash: string, index: number): string {
  return `${hash}\n${index}`
}

/** A frame's tree at the bytes `hash` names, the held one when it agrees, else read again. */
async function treeAtHash(
  ref: string,
  hash: string,
): Promise<ElementTree | null> {
  const held = treeOf(ref)
  if (held?.hash === hash) return held
  const read = await fetchTree(ref).catch(() => null)
  return read?.hash === hash ? read : null
}

/** Sends a gap's write as `writeShifting` does, landing on the element it answers. */
async function writeAtGap(
  { frame: { ref }, hash }: FrameGap,
  title: string,
  request: (from: string) => { url: string; body: unknown },
  land: (key: ElementKey) => void,
  deps: Required<Pick<PlaceDeps, 'live' | 'send' | 'notify'>>,
): Promise<PlacedKey | null> {
  const keyOf = ({ index, hash }: InsertResult | MoveResult) => ({
    frame: ref,
    index,
    hash,
  })
  const answer = await writeShifting<InsertResult | MoveResult>(
    ref,
    hash,
    title,
    request,
    (written) => land(keyOf(written)),
    deps,
  )
  if (!answer) return null
  const centered = 'centered' in answer ? answer.centered : undefined
  return { ...keyOf(answer), ...(centered ? { centered } : {}) }
}

/**
 * Sends a write that shifts a frame's indices, in the frame's turn and from the
 * hash the edit ahead answered, refusing a held frame, whose indices go stale
 * when it writes.
 */
async function writeShifting<T extends { hash: string }>(
  ref: string,
  hash: string,
  title: string,
  request: (from: string) => { url: string; body: unknown },
  land: (answer: T) => void,
  { live, send, notify }: Required<Pick<PlaceDeps, 'live' | 'send' | 'notify'>>,
): Promise<T | null> {
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title,
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return null
  }

  let landed: T | null = null
  await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const before = prior ? await prior : undefined
    if (before === null) return null
    // Rebases only past an in-place edit, since one past an agent's write may shift.
    const rebased =
      before !== undefined && before.from.includes(hash) && !before.shifted
    const from = rebased ? before.to : hash
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const { url, body } = request(from)
      const answer = await writeBoard<T>(url, body, 'POST', send)
      rememberHash(ref, answer.hash)
      void catchUpTree(ref, answer.hash)
      landed = answer
      land(answer)
      // Every index past the gap moved, so no edit queued behind keeps its own.
      return { from: [from], to: answer.hash, at: new Map(), shifted: true }
    } catch (error) {
      notify({
        title,
        description:
          error instanceof BoardWriteError
            ? sentence(error.message)
            : 'The board could not be reached, so nothing was written.',
      })
      return null
    } finally {
      done()
    }
  })
  return landed
}

type DeleteDeps = Omit<PlaceDeps, 'mode'> & {
  /** The centering one unused Text wrote on its shape, taken back in the same step. */
  uncenter?: Centered
}

/**
 * Deletes the selected element and its subtree in the frame's turn, waiting
 * under a claim as an element edit does rather than racing that session.
 */
export function deleteElement(
  page: string,
  key: ElementKey,
  deps: DeleteDeps = {},
): Promise<boolean> {
  return deleteElements(page, [key], deps)
}

/**
 * Deletes one element as the board page leaves, sent at once as a request
 * the browser keeps past the page, since the frame's turn and a claim's
 * wait would hold it until the page is gone. A refusal goes unread.
 */
export function deleteOnLeave(
  key: ElementKey,
  uncenter?: Centered,
  send: typeof fetch = fetch,
) {
  void send('/api/frames/remove', {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ref: key.frame,
      index: key.index,
      hash: key.hash,
      ...(uncenter ? { uncenter } : {}),
    }),
  }).catch(() => {})
}

/**
 * Where each element of `before` sits in `after`, the same frame's tree once
 * the elements at `deleted` went with all they hold. Rows pair by their place
 * in the file, since an index also counts elements no row lists.
 */
function keptIndices(
  before: ElementTree,
  after: ElementTree,
  deleted: ReadonlySet<number>,
): ReadonlyMap<number, number> {
  const gone = new Set(deleted)
  const kept = before.elements.filter(({ index, parent }) => {
    if (parent !== null && gone.has(parent)) gone.add(index)
    return !gone.has(index)
  })
  if (kept.length !== after.elements.length) return new Map()
  return new Map(
    kept.map(({ index }, at) => [index, after.elements[at]?.index ?? index]),
  )
}

/**
 * Deletes these elements of one frame as `deleteElement` does one, as one
 * write and one undo step, refused whole. Their frame is selected while the
 * selection still names one, and an element picked since is kept at its new index.
 */
export async function deleteElements(
  page: string,
  keys: readonly ElementKey[],
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    uncenter,
  }: DeleteDeps = {},
): Promise<boolean> {
  const [key] = keys
  if (!key) return false
  const ref = key.frame
  const landed = await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const queued = prior ? await prior : undefined
    if (queued === null) return null
    // Rebases only past an in-place edit, as a placement's gap does.
    const rebased =
      queued !== undefined && queued.from.includes(key.hash) && !queued.shifted
    const from = rebased ? queued.to : key.hash
    const deleted = new Set(keys.map(({ index }) => index))
    const tree = treeOf(ref)
    let done = () => {}
    try {
      const answer = await whenFree(
        [ref],
        'delete',
        async () => {
          // Held from the send, so a wait of minutes never skips the frame's hash check.
          done = awaitHash(ref)
          rememberHash(ref, from)
          try {
            return await writeBoard<RemoveResult>(
              '/api/frames/remove',
              keys.length === 1
                ? {
                    ref,
                    index: key.index,
                    hash: from,
                    ...(uncenter ? { uncenter } : {}),
                  }
                : { ref, indexes: keys.map(({ index }) => index), hash: from },
              'POST',
              send,
            )
          } catch (error) {
            done()
            throw error
          }
        },
        { live },
      )
      rememberHash(ref, answer.hash)
      /** The elements selected at the bytes the deletion read, which its landing left stale. */
      const stale = () => {
        const held = selectedElements(selection.getState())
        return held.filter(
          (each) =>
            each.frame === ref &&
            (each.hash === from || each.hash === key.hash),
        )
      }
      const before = [tree, treeOf(ref)].find((read) => read?.hash === from)
      if (stale().some(({ index }) => deleted.has(index))) {
        select(selection, page, [ref])
      }
      done()
      await catchUpTree(ref, answer.hash)
      // The reload this brings can start a newer read, which the catch-up leaves in flight.
      const now = await readTree(ref)
      const at =
        before && now?.hash === answer.hash
          ? keptIndices(before, now, deleted)
          : new Map<number, number>()
      const held = stale()
      const moved = held.flatMap((each) => {
        const index = at.get(each.index)
        return index === undefined
          ? []
          : [{ frame: ref, index, hash: answer.hash }]
      })
      if (moved.length > 0) selectElements(selection, page, moved)
      else if (held.length > 0) select(selection, page, [ref])
      return { from: [from], to: answer.hash, at, shifted: true }
    } catch (error) {
      if (!(error instanceof WaitDropped)) {
        notify({
          title: 'Nothing deleted',
          description:
            error instanceof BoardWriteError
              ? sentence(error.message)
              : 'The board could not be reached, so nothing was written.',
        })
      }
      return null
    } finally {
      done()
    }
  })
  return landed !== null
}

/** Where a placed element sits, in CSS pixels against the box it counts from, and the size it rendered at. */
export interface FreeSpot {
  left: number
  top: number
  width?: number
  height?: number
  /** For text alone, `nowrap` keeps one line on its line and `wrap` keeps wrapped lines at the rendered width. */
  line?: 'nowrap' | 'wrap'
  /** Writes the size over a rule counting from the parent too, as a drag does. */
  pin?: boolean
  /** For a component copy, that its tag draws a box of its own, so the placement gives it none. */
  boxed?: boolean
  /** The parent's CSS size on each axis the element held in the flow, which the placement freezes. */
  parent?: { width?: number; height?: number }
}

/** The element's own `width` and `height` as its style attribute states them, empty when unset. */
export interface InlineSize {
  width: string
  height: string
}

/**
 * The sizes each placement in this tab wrote, by frame and index, so back in
 * flow drops one only while the element still holds the value written. A
 * size an agent or a later edit changed is kept, and a reload forgets them.
 */
const sizesWritten = new Map<string, Partial<InlineSize>>()

/**
 * Back in flow, what a placement froze on the parent and set on text. Deprecated
 * now that nothing freezes, and removed with `releasesWritten` next release.
 */
interface Release {
  parent?: { width?: string; height?: string }
  line?: 'nowrap'
}

/**
 * What each placement in this tab froze on its parent and set on its text, by
 * frame and index, so back in flow lets a hugging parent hug again.
 */
const releasesWritten = new Map<string, Release>()

/** The release a placement at `spot` leaves behind, null for none. */
function releaseOf(spot: FreeSpot): Release | null {
  const parent = Object.fromEntries(
    (['width', 'height'] as const).flatMap((axis) => {
      const size = spot.parent?.[axis]
      return size === undefined
        ? []
        : [[axis, `${Math.round(size * 100) / 100}px`]]
    }),
  )
  const release: Release = {
    ...(Object.keys(parent).length > 0 ? { parent } : {}),
    ...(spot.line === 'nowrap' ? { line: 'nowrap' as const } : {}),
  }
  return Object.keys(release).length > 0 ? release : null
}

/** Records what a placement at `spot` froze, or forgets it back in flow. */
function rememberRelease(slot: string, spot: FreeSpot | null) {
  const release = spot && releaseOf(spot)
  if (release) releasesWritten.set(slot, release)
  else releasesWritten.delete(slot)
}

function sizeSlot({ frame, index }: Pick<ElementKey, 'frame' | 'index'>) {
  return `${frame}\n${index}`
}

/**
 * The gap that puts the element at `index` last inside `parent`, null where it
 * already sits there or `parent` is itself or inside it.
 */
function nestGap(
  elements: ElementTree['elements'],
  index: number,
  parent: number,
): { parent: number; before: null } | null {
  for (let at: number | null = parent; at !== null;) {
    if (at === index) return null
    at = elements.find((element) => element.index === at)?.parent ?? null
  }
  const siblings = elements.filter((element) => element.parent === parent)
  return siblings.at(-1)?.index === index ? null : { parent, before: null }
}

/**
 * Places the element free, or back in the flow on null, writing its tag and
 * its static parent's as one step. Back in flow drops each size this tab's
 * placement wrote, and the write keeps every index.
 */
export async function placeFree(
  page: string,
  key: ElementKey,
  spot: FreeSpot | null,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    inline,
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    /** The element's own sizes as it renders, read back in flow. */
    inline?: InlineSize
  } = {},
): Promise<boolean> {
  const ref = key.frame
  const title = spot ? 'Nothing placed' : 'Nothing moved'
  const written = sizesWritten.get(sizeSlot(key)) ?? {}
  const drop = spot
    ? []
    : (['width', 'height'] as const).filter(
        (axis) =>
          written[axis] !== undefined && inline?.[axis] === written[axis],
      )
  const release = spot ? undefined : releasesWritten.get(sizeSlot(key))
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title,
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return false
  }
  const landed = await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const before = prior ? await prior : undefined
    if (before === null) return null
    const rebased =
      before !== undefined && before.from.includes(key.hash) && !before.shifted
    const from = rebased ? before.to : key.hash
    const index = rebased ? (before.at.get(key.index) ?? key.index) : key.index
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const answer = await writeBoard<PlaceResult>(
        '/api/frames/place',
        {
          ref,
          hash: from,
          index,
          spot,
          ...(drop.length > 0 ? { drop } : {}),
          ...(release ? { release } : {}),
        },
        'POST',
        send,
      )
      rememberHash(ref, answer.hash)
      void catchUpTree(ref, answer.hash)
      selectElement(selection, page, {
        frame: ref,
        index: answer.index,
        hash: answer.hash,
      })
      const slot = sizeSlot({ frame: ref, index: answer.index })
      rememberRelease(slot, spot)
      if (spot) {
        sizesWritten.set(
          slot,
          Object.fromEntries(
            answer.sized.map((axis) => [axis, `${spot[axis] ?? 0}px`]),
          ),
        )
      } else {
        sizesWritten.delete(slot)
      }
      const at = new Map(rebased ? before.at : [])
      at.set(key.index, answer.index)
      return {
        from: rebased ? [...before.from, from] : [from],
        to: answer.hash,
        at,
        shifted: false,
      }
    } catch (error) {
      notify({
        title,
        description:
          error instanceof BoardWriteError
            ? sentence(error.message)
            : 'The board could not be reached, so nothing was written.',
      })
      return null
    } finally {
      done()
    }
  })
  return landed !== null
}

/** One CSS declaration a write sets, an empty value dropping it from the element's own style. */
export interface Declaration {
  property: string
  value: string
}

/** A child of a container as its live frame renders it. */
export interface RenderedChild {
  key: ElementKey
  placement: Placement
}

/**
 * The in-flow children of the container `key` names, as the frame showing
 * its bytes renders them, null when no frame or tree shows those bytes.
 */
export async function renderedChildren(
  key: ElementKey,
  readTree: (ref: string) => Promise<ElementTree | null> = async (ref) =>
    treeOf(ref) ?? (await fetchTree(ref).catch(() => null)),
): Promise<RenderedChild[] | null> {
  const tree = await readTree(key.frame)
  if (tree?.hash !== key.hash) return null
  const indexes = tree.elements
    .filter(({ parent, placed }) => parent === key.index && !placed)
    .map(({ index }) => index)
  if (indexes.length === 0) return []
  const iframe = liveIframe(key.frame)
  if (!iframe || shownHashOf(iframe) !== key.hash) return null
  const live = await request(iframe, 'live-element', {
    hash: key.hash,
    indexes,
  })
  if (!live || live.length !== indexes.length) return null
  return live.map((element, at) => ({
    key: { ...key, index: indexes[at] ?? key.index },
    placement: element.placement,
  }))
}

/**
 * Takes a container off flex in one step, writing `declarations` and `hold`,
 * its size on each axis it hugged, and placing each in-flow child free where
 * it renders. Null, sending nothing, when no child is in the flow or readable.
 */
export async function flowOffInPlace(
  page: string,
  key: ElementKey,
  declarations: readonly Declaration[],
  hold: { width?: number; height?: number },
  {
    read = renderedChildren,
    ...deps
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    read?: (key: ElementKey) => Promise<RenderedChild[] | null>
  } = {},
): Promise<boolean | null> {
  const children = await read(key)
  if (!children || children.length === 0) return null
  const sizes = (['width', 'height'] as const).flatMap((axis) => {
    const size = hold[axis]
    return size === undefined
      ? []
      : [{ property: axis, value: `${Math.round(size * 100) / 100}px` }]
  })
  return placeFreeAll(
    page,
    children.map(({ key: child, placement }) => {
      // The container's own sizes hold it, so no child freezes it again.
      const { parent: _held, ...spot } = freeSpot(placement, false)
      return { key: child, spot, inline: placement.inline }
    }),
    {
      ...deps,
      styles: { index: key.index, declarations: [...declarations, ...sizes] },
    },
  )
}

/** One element's placement in a batch: where it goes, null for back in flow, and the sizes its style holds. */
export interface FreePlace {
  key: ElementKey
  spot: FreeSpot | null
  inline?: InlineSize
}

/**
 * Places these elements of one frame as `placeFree` does one, as one write and
 * one undo step, refused whole, keeping every selected element selected at the
 * bytes written. Answers whether it landed.
 */
export async function placeFreeAll(
  page: string,
  places: readonly FreePlace[],
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    styles,
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    /** Declarations one element of the frame takes in the same step, ahead of the placements. */
    styles?: { index: number; declarations: readonly Declaration[] }
  } = {},
): Promise<boolean> {
  const key = places[0]?.key
  if (!key) return false
  const ref = key.frame
  const title = places.some(({ spot }) => spot)
    ? 'Nothing placed'
    : 'Nothing moved'
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title,
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return false
  }
  const landed = await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const before = prior ? await prior : undefined
    if (before === null) return null
    const rebased =
      before !== undefined && before.from.includes(key.hash) && !before.shifted
    const from = rebased ? before.to : key.hash
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const sent = places.map(({ key: at, spot, inline }) => {
        const written = sizesWritten.get(sizeSlot(at)) ?? {}
        const drop = spot
          ? []
          : (['width', 'height'] as const).filter(
              (axis) =>
                written[axis] !== undefined && inline?.[axis] === written[axis],
            )
        const release = spot ? undefined : releasesWritten.get(sizeSlot(at))
        return {
          index: rebased ? (before.at.get(at.index) ?? at.index) : at.index,
          spot,
          ...(drop.length > 0 ? { drop } : {}),
          ...(release ? { release } : {}),
        }
      })
      const restyled = styles && {
        ...styles,
        index: rebased
          ? (before.at.get(styles.index) ?? styles.index)
          : styles.index,
      }
      const answer = await writeBoard<PlaceResult>(
        '/api/frames/place',
        {
          ref,
          hash: from,
          places: sent,
          ...(restyled ? { styles: restyled } : {}),
        },
        'POST',
        send,
      )
      rememberHash(ref, answer.hash)
      void catchUpTree(ref, answer.hash)
      for (const [at, { index, spot }] of sent.entries()) {
        const slot = sizeSlot({ frame: ref, index })
        const sized = answer.placed?.[at]?.sized ?? []
        rememberRelease(slot, spot)
        if (spot) {
          sizesWritten.set(
            slot,
            Object.fromEntries(
              sized.map((axis) => [axis, `${spot[axis] ?? 0}px`]),
            ),
          )
        } else {
          sizesWritten.delete(slot)
        }
      }
      const state = selection.getState()
      if (state.page === page && state.element?.frame === ref) {
        selectElements(
          selection,
          page,
          selectedElements(state).map((held) => ({
            ...held,
            hash: answer.hash,
          })),
        )
      }
      return {
        from: rebased ? [...before.from, from] : [from],
        to: answer.hash,
        at: new Map(rebased ? before.at : []),
        shifted: false,
      }
    } catch (error) {
      notify({
        title,
        description:
          error instanceof BoardWriteError
            ? sentence(error.message)
            : 'The board could not be reached, so nothing was written.',
      })
      return null
    } finally {
      done()
    }
  })
  return landed !== null
}

/** What a wrap sends beyond the elements: the flow, and where the container sits when every one was free. */
export interface WrapRequest {
  flow: FlowGuess
  spot: { left: number; top: number } | null
}

/**
 * Wraps sibling elements in one flow container in the frame's turn. A wrap
 * shifts every index after it, so a queued edit goes from the answered indices
 * for the members and from its own hash otherwise.
 */
export async function wrapSelection(
  page: string,
  keys: readonly ElementKey[],
  { flow, spot }: WrapRequest,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    catchUp = catchUpTree,
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    /** Brings the frame's element tree up to the bytes the wrap answered, `catchUpTree` by default. */
    catchUp?: (ref: string, hash: string) => Promise<void>
  } = {},
): Promise<boolean> {
  const [key] = keys
  if (!key) return false
  const ref = key.frame
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title: 'Nothing wrapped',
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return false
  }
  const landed = await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const before = prior ? await prior : undefined
    if (before === null) return null
    const follows = before !== undefined && before.from.includes(key.hash)
    const rebased =
      follows &&
      (!before.shifted || keys.every(({ index }) => before.at.has(index)))
    const from = rebased ? before.to : key.hash
    const indexes = keys.map(({ index }) =>
      rebased ? (before.at.get(index) ?? index) : index,
    )
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const answer = await writeBoard<WrapResult>(
        '/api/frames/wrap',
        { ref, hash: from, indexes, flow, spot },
        'POST',
        send,
      )
      rememberHash(ref, answer.hash)
      if (selection.getState().page === page) {
        selectElement(selection, page, {
          frame: ref,
          index: answer.index,
          hash: answer.hash,
        })
        // Opens the container's row, so Layers shows what it now holds.
        openRows(page, [elementRowKey(ref, answer.index)])
      }
      done()
      // The turn holds until Layers reads the shifted tree, or a failed read leaves it.
      await catchUp(ref, answer.hash).catch(() => {})
      const at = new Map(follows ? before.at : [])
      for (const [place, { index }] of keys.entries()) {
        const now = answer.members[place]
        if (now !== undefined) at.set(index, now)
      }
      return {
        from: follows ? [...before.from, from] : [from],
        to: answer.hash,
        at,
        shifted: true,
      }
    } catch (error) {
      if (!(error instanceof WaitDropped)) {
        notify({
          title: 'Nothing wrapped',
          description:
            error instanceof BoardWriteError
              ? sentence(error.message)
              : 'The board could not be reached, so nothing was written.',
        })
      }
      return null
    } finally {
      done()
    }
  })
  return landed !== null
}

/** Where a container's children stand with it gone, as the frame showing its bytes draws them, empty where none does. */
async function placesWithout({
  frame,
  hash,
  index,
}: ElementKey): Promise<UnwrapPlace[]> {
  const places = await askThroughReload(frame, async () => {
    const iframe = liveIframe(frame)
    return iframe && shownHashOf(iframe) === hash
      ? request(iframe, 'unwrap-places', { index, hash })
      : null
  })
  return places ?? []
}

/**
 * Puts a container's children in its place and drops it, in the frame's turn,
 * selecting the children where they landed, a placed container's standing
 * where they drew. Every index after the container moves back one, so a
 * queued edit goes from its own hash.
 */
export async function unwrapElement(
  page: string,
  key: ElementKey,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    catchUp = catchUpTree,
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    /** Brings the frame's element tree up to the bytes the write answered, `catchUpTree` by default. */
    catchUp?: (ref: string, hash: string) => Promise<void>
  } = {},
): Promise<boolean> {
  const ref = key.frame
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title: 'Container kept',
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return false
  }
  // Read at the press, while the page still shows the bytes it named.
  const asked = placesWithout(key)
  const landed = await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const [before, places] = await Promise.all([prior, asked])
    if (before === null) return null
    const follows = before !== undefined && before.from.includes(key.hash)
    const rebased = follows && (!before.shifted || before.at.has(key.index))
    const from = rebased ? before.to : key.hash
    const index = rebased ? (before.at.get(key.index) ?? key.index) : key.index
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const answer = await writeBoard<UnwrapResult>(
        '/api/frames/unwrap',
        {
          ref,
          hash: from,
          index,
          ...(places.length > 0
            ? {
                places: places.map((place) => ({
                  ...place,
                  index: place.index + index - key.index,
                  pin: true,
                })),
              }
            : {}),
        },
        'POST',
        send,
      )
      rememberHash(ref, answer.hash)
      if (selection.getState().page === page) {
        selectElements(
          selection,
          page,
          answer.children.map((child) => ({
            frame: ref,
            index: child,
            hash: answer.hash,
          })),
        )
      }
      done()
      // The turn holds until Layers reads the shifted tree, or a failed read leaves it.
      await catchUp(ref, answer.hash).catch(() => {})
      return { from: [from], to: answer.hash, at: new Map(), shifted: true }
    } catch (error) {
      if (!(error instanceof WaitDropped)) {
        notify({
          title: 'Container kept',
          description:
            error instanceof BoardWriteError
              ? sentence(error.message)
              : 'The board could not be reached, so nothing was written.',
        })
      }
      return null
    } finally {
      done()
    }
  })
  return landed !== null
}
