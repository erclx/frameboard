import type { Gap } from '@/shared/frame-bridge/gap'
import type {
  LiftedBox,
  ShownMeasure,
} from '@/shared/frame-bridge/live-element'
import { pageBox } from '@/shared/frame-device'
import type { FrameRecord } from '@/shared/records/list'

import { request } from '../bridge/channel'
import { shownHashOf } from '../bridge/shown'
import { holdAtPaint } from '../element/measures'
import type { Box } from '../geometry/box'
import { type BoardPoint, frameUnder } from '../notes/pick'
import type { ElementKey } from '../selection'

/** The gap under a board point, with the frame it is in and the hash of the bytes that frame shows. */
export interface FrameGap {
  frame: FrameRecord
  hash: string
  gap: Gap
}

/** The `left`, `top`, and drawn size a free drop writes, held over a rule that would count from the new parent. */
export interface LandedSpot extends Pick<
  LiftedBox,
  'width' | 'height' | 'line'
> {
  left: number
  top: number
  pin: true
}

function iframeOf(
  container: ParentNode,
  ref: string,
): HTMLIFrameElement | null {
  return container.querySelector<HTMLIFrameElement>(
    `[data-frame="${CSS.escape(ref)}"] iframe`,
  )
}

/**
 * Asks the topmost frame under a point for its gap there, null over bare
 * canvas, a placeholder, or a page that has not announced its bytes, since
 * then nothing vouches for the indices.
 */
async function askGap(
  container: ParentNode,
  frame: FrameRecord,
  at: BoardPoint,
  carried?: number,
  nests = false,
): Promise<FrameGap | null> {
  const iframe = iframeOf(container, frame.ref)
  if (!iframe || shownHashOf(iframe) === null) return null
  const page = pageBox(frame.box, frame.device, frame.turn)
  const point = { x: at.x - page.x, y: at.y - page.y }
  const shown = await request(
    iframe,
    'gap-at',
    carried === undefined
      ? { at: point, ...(nests ? { nests } : {}) }
      : { at: point, carried },
  )
  return shown ? { frame, ...shown } : null
}

/**
 * The gap under a board point in the topmost live frame there, which a
 * placement lands in, inside an empty shape when it `nests`, as a Text does.
 */
export function gapUnder(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  nests = false,
): Promise<FrameGap | null> {
  const frame = frameUnder(frames, at)
  return frame
    ? askGap(container, frame, at, undefined, nests)
    : Promise.resolve(null)
}

/**
 * The gap a carried element could move to under a point, in its own frame or
 * the other one there, null where the move would change nothing or could not
 * land.
 */
export function moveGapUnder(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  { frame: ref, index }: { frame: string; index: number },
): Promise<FrameGap | null> {
  const frame = frameUnder(frames, at)
  if (!frame) return Promise.resolve(null)
  return askGap(container, frame, at, frame.ref === ref ? index : undefined)
}

/**
 * Draws a carried element where a drop at a point would land it, writing
 * nothing, as the frame's `preview-move` does, its outline following each
 * answer. A null point or no `by` puts it back.
 */
export async function previewMove(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint | null,
  key: ElementKey,
  by?: BoardPoint,
): Promise<ShownMeasure | null> {
  const { frame: ref, index, hash } = key
  const frame = frames.find((each) => each.ref === ref)
  const iframe = iframeOf(container, ref)
  if (!frame || !iframe) return null
  const page = pageBox(frame.box, frame.device, frame.turn)
  const over = at && frameUnder(frames, at)?.ref === ref ? at : null
  const shown = await request(iframe, 'preview-move', {
    index,
    hash,
    at: over && { x: over.x - page.x, y: over.y - page.y },
    ...(at && by ? { by } : {}),
  })
  if (shown) void holdAtPaint(ref, iframe, shown)
  return shown
}

/**
 * The `left` and `top` a new copy of a component takes in a gap's container
 * to draw centered on a board point, `step` board pixels past each sibling
 * drawn from that corner. Null when the page shows other bytes than the gap.
 */
export async function copySpotIn(
  container: ParentNode,
  { frame, hash, gap }: FrameGap,
  at: BoardPoint,
  name: string,
  step: number,
): Promise<{ left: number; top: number } | null> {
  const iframe = iframeOf(container, frame.ref)
  if (!iframe) return null
  const page = pageBox(frame.box, frame.device, frame.turn)
  const corner = await request(iframe, 'copy-corner', {
    name,
    hash,
    parent: gap.parent,
    at: { x: at.x - page.x, y: at.y - page.y },
    step,
  })
  return (
    corner && {
      left: Math.round(offsetUnder(gap, 'x', corner.x)),
      top: Math.round(offsetUnder(gap, 'y', corner.y)),
    }
  )
}

/** A point of the gap's frame as an offset of its container, which counts from the other side on a mirrored axis. */
function offsetUnder(
  { origin, mirrored }: Gap,
  axis: 'x' | 'y',
  point: number,
): number {
  return mirrored?.[axis] ? origin[axis] - point : point - origin[axis]
}

/** The `left` and `top` that draw an element at a board box in a gap's container. */
export function offsetsIn(
  { frame, gap }: FrameGap,
  { x, y, width, height }: Box,
): { left: number; top: number } {
  const page = pageBox(frame.box, frame.device, frame.turn)
  return {
    left: offsetUnder(gap, 'x', x - page.x + (gap.mirrored?.x ? width : 0)),
    top: offsetUnder(gap, 'y', y - page.y + (gap.mirrored?.y ? height : 0)),
  }
}

/** Where a free drop lands an element on the board, its `left` and `top` as a board point, and the size it drew at. */
export interface FreeLanding {
  /** The index of the element holding it in its file. */
  parent: number
  x: number
  y: number
  /** The board point its offsets count to in a container that mirrors it. */
  far: BoardPoint
  size: Pick<LiftedBox, 'width' | 'height' | 'line'>
}

/**
 * Where an element stands once it is carried `by` from its place in the flow,
 * null when its page shows other bytes than the key's, as one reloaded
 * during the drag does.
 */
export async function landingAt(
  container: ParentNode,
  frames: readonly FrameRecord[],
  { frame: ref, index, hash }: ElementKey,
  by: BoardPoint,
): Promise<FreeLanding | null> {
  const frame = frames.find((each) => each.ref === ref)
  const iframe = iframeOf(container, ref)
  if (!frame || !iframe) return null
  const lifted = await request(iframe, 'lift-at', { index, hash, by })
  if (!lifted) return null
  const page = pageBox(frame.box, frame.device, frame.turn)
  const { parent, x, y, far, width, height, line } = lifted
  return {
    parent,
    x: page.x + x,
    y: page.y + y,
    far: { x: page.x + far.x, y: page.y + far.y },
    size: { width, height, line },
  }
}

/** The offsets in whole pixels an element landing at a board point takes in a gap's container, pinned at the size it drew. */
export function spotIn(
  { frame, gap }: FrameGap,
  { x, y, far, size }: FreeLanding,
): LandedSpot {
  const page = pageBox(frame.box, frame.device, frame.turn)
  const { mirrored } = gap
  return {
    left: Math.round(offsetUnder(gap, 'x', (mirrored?.x ? far.x : x) - page.x)),
    top: Math.round(offsetUnder(gap, 'y', (mirrored?.y ? far.y : y) - page.y)),
    ...size,
    pin: true,
  }
}

/**
 * Hands each answer to its `draw`, dropping one asked before the last drawn,
 * so two moves answering out of order show the newer move's line. A null
 * draws at once and drops every answer still out.
 */
export function newestOnly(): (
  asked: Promise<FrameGap | null> | null,
  draw: (under: FrameGap | null) => void,
) => void {
  let sent = 0
  let drawn = 0
  return (asked, draw) => {
    const turn = ++sent
    if (!asked) {
      drawn = turn
      draw(null)
      return
    }
    void asked.then((under) => {
      if (turn < drawn) return
      drawn = turn
      draw(under)
    })
  }
}
