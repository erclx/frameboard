import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { FRAME_GAP } from '@/shared/frame-sizes'
import { clearOf, drawnExtent } from '@/shared/frame-widths'
import type { LayoutEntry } from '@/shared/records/board'
import type { FrameRecord } from '@/shared/records/list'

import { freeFrameName, readFrame, withLayouts } from './frames'
import type { JournalOptions } from './journal'
import { type RefOptions, resolveFrameRef, resolvePageRef } from './refs'
import { FRAME_EXTENSION, type Placement } from './scan'

/**
 * A frame as the clipboard holds it: its bytes and its placement as they
 * were when copied, so a paste never reads the source again.
 */
export interface HeldFrame {
  name: string
  /** The page folder it was copied from, so a paste onto it lands beside the source. */
  page: string
  bytes: Buffer
  placement: Placement
  /** Its layout entry as stored, keys a newer writer added included, or undefined when unplaced. */
  entry: LayoutEntry | undefined
}

/** Reads each frame's file and placement under its page's lock, in the order given. */
export async function holdFrames(
  root: string,
  refs: string[],
  options: RefOptions,
): Promise<HeldFrame[]> {
  const frames = await Promise.all(
    refs.map((ref) => resolveFrameRef(root, ref, options)),
  )
  const pages = frames.map((frame) => dirname(frame.path))
  return withLayouts(pages, async (layouts) =>
    Promise.all(
      frames.map(async (frame) => {
        const page = dirname(frame.path)
        const layout = layouts.get(page)
        if (!layout) throw new Error(`No layout read for ${page}.`)
        const entry = layout.file.frames[frame.name]
        return {
          name: frame.name,
          page,
          bytes: await readFile(frame.path),
          placement: layout.placement(frame.name),
          entry: entry && { ...entry },
        }
      }),
    ),
  )
}

export interface PasteOptions extends RefOptions, JournalOptions {
  /** A board point the pasted group's top left lands on, each frame keeping its offset within the group. */
  at?: { x: number; y: number }
}

/**
 * Writes held frames onto a page under free names, so nothing is overwritten.
 * Without `at` the group lands as one, beside its sources on their own page or
 * at its copied boxes elsewhere, slid right clear of every frame there.
 */
export async function pasteFrames(
  root: string,
  pageRef: string,
  held: HeldFrame[],
  options: PasteOptions,
): Promise<FrameRecord[]> {
  const { journal, at } = options
  const target = await resolvePageRef(root, pageRef, options)
  const left = Math.min(...held.map((frame) => frame.placement.box.x))
  const top = Math.min(...held.map((frame) => frame.placement.box.y))
  const names = await withLayouts(
    [target.path],
    async (layouts) => {
      const layout = layouts.get(target.path)
      if (!layout) throw new Error(`No layout read for ${target.path}.`)
      const shift = at
        ? { x: at.x - left, y: at.y - top }
        : clearShift(held, target.path, layout.extents())
      const place = ({ placement: { box } }: HeldFrame) => ({
        ...box,
        x: box.x + shift.x,
        y: box.y + shift.y,
      })
      const pasted: string[] = []
      for (const frame of held) {
        const name = freeFrameName(layout.names, frame.name, undefined)
        const path = join(target.path, `${name}${FRAME_EXTENSION}`)
        await writeFile(path, frame.bytes, { flag: 'wx' })
        await journal?.created(path)
        layout.names = [...layout.names, name].sort()
        if (frame.entry) layout.file.frames[name] = { ...frame.entry }
        layout.set(name, {
          ...frame.placement,
          box: place(frame),
          order: layout.topOrder(),
        })
        pasted.push(name)
      }
      layout.renumber()
      return pasted
    },
    journal,
  )
  return Promise.all(
    names.map((name) =>
      readFrame(root, `${target.project}/${target.name}/${name}`, options),
    ),
  )
}

/**
 * How far the held group moves to land clear of the taken extents, its union
 * sliding as one so each frame keeps its offset within it, from the gap past
 * that union when a frame came from this page.
 */
function clearShift(
  held: HeldFrame[],
  page: string,
  taken: Box[],
): { x: number; y: number } {
  const union = unionOf(
    held.map(({ placement }) =>
      drawnExtent(placement.box, placement.widths, placement),
    ),
  )
  const start = held.some((frame) => frame.page === page)
    ? { ...union, x: union.x + union.width + FRAME_GAP }
    : union
  return { x: clearOf(start, taken).x - union.x, y: 0 }
}

type Box = Placement['box']

function unionOf(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}
