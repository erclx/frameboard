import type { Gap } from '@/shared/frame-bridge/gap'
import { pageBox } from '@/shared/frame-device'
import type { FrameRecord } from '@/shared/records/list'

import { request } from '../bridge/channel'
import { shownHashOf } from '../bridge/shown'
import { type BoardPoint, frameUnder } from '../notes/pick'
import type { ElementKey } from '../selection'

/** The gap under a board point, with the frame it is in and the hash of the bytes that frame shows. */
export interface FrameGap {
  frame: FrameRecord
  hash: string
  gap: Gap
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
  const iframe = container.querySelector<HTMLIFrameElement>(
    `[data-frame="${CSS.escape(frame.ref)}"] iframe`,
  )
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
 * Shows a carried element at the gap under a point among its siblings in
 * their own flow, writing nothing, or puts it back on a null point and over
 * any other gap.
 */
export function previewMove(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint | null,
  { frame: ref, index, hash }: ElementKey,
): void {
  const frame = frames.find((each) => each.ref === ref)
  const iframe = container.querySelector<HTMLIFrameElement>(
    `[data-frame="${CSS.escape(ref)}"] iframe`,
  )
  if (!frame || !iframe) return
  const page = pageBox(frame.box, frame.device, frame.turn)
  const over = at && frameUnder(frames, at)?.ref === ref ? at : null
  void request(iframe, 'preview-move', {
    index,
    hash,
    at: over && { x: over.x - page.x, y: over.y - page.y },
  })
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
