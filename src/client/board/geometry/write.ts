import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { LiveStore } from '@/client/live/store'
import { writeBoard } from '@/client/live/write'
import type {
  FrameRecord,
  ListResult,
  SectionRecord,
} from '@/shared/records/list'

import { whenFree } from '../claims/waiting'
import {
  endPreview,
  previewedBox,
  previewFrames,
  previewsNow,
  usePreview,
  usePreviewedFrames,
} from '../preview/store'
import { type Box, sameBox } from './box'

/**
 * How long a landed box waits for a board carrying it, after which it drops
 * and the frame draws whatever the board holds, an agent's later move included.
 */
const LANDED_MS = 2000

interface Pending {
  box: Box
}

interface PendingState {
  byRef: Readonly<Record<string, Pending>>
  /** The sections' own, by `sectionKey`. */
  sections: Readonly<Record<string, Pending>>
}

/**
 * Boxes a hand edit sent and the board has not carried back yet. A frame or
 * a section draws its pending box over its stored one, so a released move holds its
 * place until the server's next board arrives rather than flashing back.
 */
const pendingStore = createStore<PendingState>()(() => ({
  byRef: {},
  sections: {},
}))

/** The box a frame draws at while a write of it is out. */
export function usePendingBox(ref: string): Box | undefined {
  return useStore(pendingStore, (state) => state.byRef[ref]?.box)
}

/** The frames as drawn, each pending box over its stored one, rereading on every change when used as a hook. */
export function usePendingFrames(
  frames: readonly FrameRecord[],
): FrameRecord[] {
  const byRef = useStore(pendingStore, (state) => state.byRef)
  return drawn(frames, byRef)
}

/**
 * The frames at the boxes a write starts from right now, each pending box
 * over its stored one, for a gesture or an action. A width preview never
 * reaches it, so no write can start from a previewed width.
 */
export function withPending(frames: readonly FrameRecord[]): FrameRecord[] {
  return drawn(frames, pendingStore.getState().byRef)
}

/**
 * The box a frame draws at, its pending box over its stored one at its
 * preview's width. For drawing alone, since a write starting here would
 * persist the preview.
 */
export function useDrawnBox(frame: FrameRecord): Box {
  const box = usePendingBox(frame.ref) ?? frame.box
  return previewedBox(frame, box, usePreview(frame.ref))
}

/** The frames as drawn, each at its pending box and its preview's width, rereading on every change. */
export function useDrawnFrames(frames: readonly FrameRecord[]): FrameRecord[] {
  return usePreviewedFrames(usePendingFrames(frames))
}

/** The frames as drawn right now, for hit-testing a press. Never a write's base. */
export function withDrawn(frames: readonly FrameRecord[]): FrameRecord[] {
  return previewFrames(withPending(frames), previewsNow())
}

/** The page's sections as drawn, each pending box over its stored one, rereading on every change when used as a hook. */
export function usePendingSections(
  page: string,
  sections: readonly SectionRecord[],
): SectionRecord[] {
  const pending = useStore(pendingStore, (state) => state.sections)
  return drawnSections(page, sections, pending)
}

/** `usePendingSections` right now, for the box a gesture or an action starts from. */
export function withPendingSections(
  page: string,
  sections: readonly SectionRecord[],
): SectionRecord[] {
  return drawnSections(page, sections, pendingStore.getState().sections)
}

function drawnSections(
  page: string,
  sections: readonly SectionRecord[],
  pending: PendingState['sections'],
): SectionRecord[] {
  return sections.map((section) => {
    const held = pending[sectionKey(page, section.name)]
    return held ? { ...section, box: held.box } : section
  })
}

// Neither a page ref nor a section name holds a line break.
const sectionKey = (page: string, name: string) => `${page}\n${name}`

function drawn(
  frames: readonly FrameRecord[],
  byRef: PendingState['byRef'],
): FrameRecord[] {
  return frames.map((frame) => {
    const pending = byRef[frame.ref]
    return pending ? { ...frame, box: pending.box } : frame
  })
}

/**
 * Draws boxes a run of edits has not sent yet, such as nudges waiting for
 * the keys to rest, ending the preview of each frame named. The `writeBoxes`
 * that follows owns them from then on.
 */
export function holdBoxes(
  boxes: Readonly<Record<string, Box>>,
  sections?: { page: string; boxes: Readonly<Record<string, Box>> },
): void {
  if (sections) setPendingSections(pendingOf(sections.page, sections.boxes))
  endPreview(Object.keys(boxes))
  setPending(Object.keys(boxes), (ref) => {
    const box = boxes[ref]
    return box && { box }
  })
}

/** A waiting box edit, being every box it will send. */
interface WaitingBoxes {
  page: string
  boxes: Readonly<Record<string, Box>>
  sections?: SectionBoxes
}

/**
 * Each waiting edit's starting box, which a replacing edit sends as `expected`,
 * since the pending box it started from is not in the file.
 */
const waitingFrom = new Map<string, { box: Box; owner: WaitingBoxes }>()

/** A section's box a hand edit sends beside its frames, by section name, with the box it started from. */
export interface SectionBoxes {
  boxes: Readonly<Record<string, Box>>
  expected: Readonly<Record<string, Box>>
}

/**
 * Sends a hand edit's boxes with the boxes it started from, a section's box
 * landing with its frames as one step. An edit on a held frame waits for the
 * claim, and a newer edit of that frame replaces it, taking up its other boxes.
 */
export async function writeBoxes(
  page: string,
  asked: Readonly<Record<string, Box>>,
  expected: Readonly<Record<string, Box>>,
  send: typeof fetch = fetch,
  sections?: SectionBoxes,
): Promise<boolean> {
  if (Object.keys(asked).length === 0 && !sections) return true
  // Ends any preview, which would draw a width the edit no longer starts from.
  endPreview(Object.keys(asked))
  const boxes: Record<string, Box> = { ...asked }
  const started: Record<string, Box> = { ...expected }
  const sectionBoxes: Record<string, Box> = { ...sections?.boxes }
  const sectionsFrom: Record<string, Box> = { ...sections?.expected }
  for (const owner of waitingOn(page, asked, sectionBoxes)) {
    // The waiting edit's section box travels with the frames it carried.
    for (const [name, box] of Object.entries(owner.sections?.boxes ?? {})) {
      const from = owner.sections?.expected[name]
      if (from) sectionsFrom[name] = from
      if (!(name in sectionBoxes)) sectionBoxes[name] = box
    }
    for (const [other, box] of Object.entries(owner.boxes)) {
      if (other in boxes) continue
      boxes[other] = box
      const from = waitingFrom.get(other)?.box
      if (from) started[other] = from
    }
  }
  for (const ref of Object.keys(boxes)) {
    const from = waitingFrom.get(ref)?.box
    if (from) started[ref] = from
  }
  const refs = Object.keys(boxes)
  const sent = new Map(
    Object.entries(boxes).map(([ref, box]) => [ref, { box }]),
  )
  setPending(refs, (ref) => sent.get(ref))
  const sentSections = pendingOf(page, sectionBoxes)
  setPendingSections(sentSections)
  // A later write of the same frame or section owns its own entry, so only this one's drop.
  const drop = () => {
    const { byRef, sections: held } = pendingStore.getState()
    keepSections(([key]) => held[key] !== sentSections[key])
    setPending(
      refs.filter((ref) => byRef[ref] === sent.get(ref)),
      () => undefined,
    )
  }
  const carried =
    Object.keys(sectionBoxes).length > 0
      ? { boxes: sectionBoxes, expected: sectionsFrom }
      : undefined
  const owner: WaitingBoxes = { page, boxes, sections: carried }
  const hold = () => {
    for (const ref of refs) {
      const box = started[ref]
      if (box) waitingFrom.set(ref, { box, owner })
    }
  }
  const release = () => {
    for (const ref of refs) {
      if (waitingFrom.get(ref)?.owner === owner) waitingFrom.delete(ref)
    }
  }
  hold()
  try {
    await whenFree(
      refs,
      labelOf(boxes, started),
      async () => {
        release()
        try {
          return await writeBoard(
            '/api/frames/boxes',
            {
              page,
              boxes: byName(boxes),
              expected: byName(started),
              sections: carried?.boxes,
              expectedSections: carried?.expected,
            },
            'POST',
            send,
          )
        } catch (error) {
          // A claim refusal waits again, and an edit replacing it starts from here too.
          hold()
          throw error
        }
      },
      { replace: 'boxes' },
    )
  } catch {
    release()
    drop()
    return false
  }
  setTimeout(drop, LANDED_MS)
  return true
}

/** The waiting edits a newer one replaces, sharing a frame, or a section, which a resize names with no frame. */
function waitingOn(
  page: string,
  frames: Readonly<Record<string, Box>>,
  sections: Readonly<Record<string, Box>>,
): Set<WaitingBoxes> {
  const waiting = [...waitingFrom].filter(
    ([ref, { owner }]) =>
      ref in frames ||
      (owner.page === page &&
        Object.keys(owner.sections?.boxes ?? {}).some(
          (name) => name in sections,
        )),
  )
  return new Set(waiting.map(([, { owner }]) => owner))
}

/** A box edit reads as a move unless a frame's size changed. */
function labelOf(
  boxes: Readonly<Record<string, Box>>,
  started: Readonly<Record<string, Box>>,
): 'move' | 'resize' {
  const resized = Object.entries(boxes).some(([ref, box]) => {
    const from = started[ref]
    return from && (from.width !== box.width || from.height !== box.height)
  })
  return resized ? 'resize' : 'move'
}

/**
 * Drops the pending boxes of the frames named, which an undo or redo just
 * rewrote, so a frame draws the box the server holds rather than the one
 * its hand edit left pending.
 */
export function dropPending(refs: readonly string[]): void {
  setPending(refs, () => undefined)
}

/** `dropPending` for every section, since a step names only the frames it rewrote. */
export function dropPendingSections(): void {
  keepSections(() => false)
}

/** Drops each pending box a board the server sends already carries, returning the function that stops. */
export function followPending(live: LiveStore): () => void {
  return live.subscribe((state, previous) => {
    if (state.board && state.board !== previous.board) settle(state.board)
  })
}

function settle(board: ListResult): void {
  const stored = new Map(
    board.projects.flatMap((project) =>
      project.pages.flatMap((page) =>
        page.frames.map((frame) => [frame.ref, frame.box] as const),
      ),
    ),
  )
  const boxes = new Map(
    board.projects.flatMap((project) =>
      project.pages.flatMap((page) =>
        page.sections.map(
          ({ name, box }) => [sectionKey(page.ref, name), box] as const,
        ),
      ),
    ),
  )
  keepSections(([key, pending]) => {
    const box = boxes.get(key)
    return box !== undefined && !sameBox(box, pending.box)
  })
  const { byRef } = pendingStore.getState()
  const kept = Object.entries(byRef).filter(([ref, pending]) => {
    const box = stored.get(ref)
    return box !== undefined && !sameBox(box, pending.box)
  })
  if (kept.length === Object.keys(byRef).length) return
  pendingStore.setState({ byRef: Object.fromEntries(kept) })
}

function setPending(
  refs: readonly string[],
  next: (ref: string) => Pending | undefined,
): void {
  if (refs.length === 0) return
  const byRef = { ...pendingStore.getState().byRef }
  for (const ref of refs) {
    const pending = next(ref)
    if (pending) byRef[ref] = pending
    else delete byRef[ref]
  }
  pendingStore.setState({ byRef })
}

function pendingOf(
  page: string,
  boxes: Readonly<Record<string, Box>>,
): Record<string, Pending> {
  return Object.fromEntries(
    Object.entries(boxes).map(([name, box]) => [
      sectionKey(page, name),
      { box },
    ]),
  )
}

function setPendingSections(next: Readonly<Record<string, Pending>>): void {
  if (Object.keys(next).length === 0) return
  const { sections } = pendingStore.getState()
  pendingStore.setState({ sections: { ...sections, ...next } })
}

function keepSections(keep: (entry: [string, Pending]) => boolean): void {
  const entries = Object.entries(pendingStore.getState().sections)
  const kept = entries.filter(keep)
  if (kept.length === entries.length) return
  pendingStore.setState({ sections: Object.fromEntries(kept) })
}

/** The route takes frame names on one page, and the board keys boxes by ref. */
function byName(boxes: Readonly<Record<string, Box>>): Record<string, Box> {
  return Object.fromEntries(
    Object.entries(boxes).map(([ref, box]) => [
      ref.slice(ref.lastIndexOf('/') + 1),
      box,
    ]),
  )
}
