import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import { type SelectionStore, selectSection } from '../selection'
import { type Box, sameBox } from './box'
import type { Gesture, Mark } from './gesture-kinds'
import { drawnAt, sectionStripAt } from './hit'
import { type Corner, resizeBox } from './resize'
import { snapMove } from './snap'
import { withPending, type writeBoxes } from './write'

type SectionMark = Extract<Mark, { kind: 'section' }>
type SectionPress = Extract<Gesture, { kind: 'section' }>
type SectionMove = Extract<Gesture, { kind: 'section-move' }>
type SectionResize = Extract<Gesture, { kind: 'section-resize' }>

/** What the section gestures act on, being the parts of the canvas gestures' target they read. */
interface SectionTarget {
  layer: HTMLElement
  page: string
  frames: () => readonly FrameRecord[]
  pageFrames?: () => readonly FrameRecord[]
  sections?: () => readonly SectionRecord[]
}

/**
 * A press on a section's name, a drag of the section with its frames, and a
 * corner drag of its box. Each step draws straight into the plate, and a
 * release sends one write.
 */
export function sectionGestures(
  target: SectionTarget,
  stores: {
    selection: SelectionStore
    canWrite: () => boolean
    write: typeof writeBoxes
  },
) {
  const { selection } = stores
  const named = (name: string | undefined) =>
    target.sections?.().find((section) => section.name === name)
  const elementOf = (name: string) =>
    target.layer.querySelector<HTMLElement>(
      `[data-section="${CSS.escape(name)}"]`,
    )
  const place = (name: string, box: Box) => {
    const element = elementOf(name)
    if (!element) return
    Object.assign(element.style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    })
  }

  // A refusal restores the box itself, since no newer board redraws it.
  const write = (
    section: SectionRecord,
    members: Readonly<Record<string, Box>>,
  ) => {
    const element = elementOf(section.name)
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
        if (!landed) place(section.name, section.box)
      })
  }

  return {
    /** The selected section's corner under a point, which sits over its frames as a frame's handles do. */
    cornerAt: (event: MouseEvent): SectionMark | null => {
      const { page, section } = selection.getState()
      const held = named(page === target.page ? section : undefined)
      const corner = held
        ? drawnAt(target.layer, '[data-section-corner]', event)
        : null
      return held && corner
        ? {
            kind: 'section',
            section: held,
            corner: corner.dataset.sectionCorner as Corner,
          }
        : null
    },
    /** Selects the section whose name is under a press, null where none is. */
    press: (event: MouseEvent): SectionPress | null => {
      const section = named(sectionStripAt(target.layer, event))
      if (!section) return null
      selectSection(selection, target.page, section.name)
      return { kind: 'section', section }
    },
    /** The move a press on a name turns into, none while it holds a locked frame or the tab reads alone. */
    begin: ({ section }: SectionPress): SectionMove | { kind: 'none' } => {
      const members = withPending(
        target.pageFrames?.() ?? target.frames(),
      ).filter((frame) => section.frames.includes(frame.name))
      if (!stores.canWrite() || members.some(({ locked }) => locked)) {
        return { kind: 'none' }
      }
      selectSection(selection, target.page, section.name)
      return {
        kind: 'section-move',
        section,
        boxes: Object.fromEntries(
          members.map((frame) => [frame.ref, frame.box]),
        ),
      }
    },
    click: ({ section }: SectionPress) =>
      selectSection(selection, target.page, section.name),
    /** Draws a move by a canvas offset, answering how far it went once snapped, which its frames follow. */
    move: (
      { section }: SectionMove,
      dx: number,
      dy: number,
      others: readonly Box[],
      threshold: number,
    ) => {
      const { box } = section
      const shifted = {
        ...box,
        x: Math.round(box.x + dx),
        y: Math.round(box.y + dy),
      }
      const snap = snapMove(shifted, others, threshold)
      place(section.name, snap.box)
      return {
        ox: snap.box.x - box.x,
        oy: snap.box.y - box.y,
        guides: snap.guides,
        gaps: snap.gaps,
      }
    },
    resize: (gesture: SectionResize, dx: number, dy: number) => {
      const { section, corner } = gesture
      gesture.moved = true
      place(section.name, roundBox(resizeBox(section.box, corner, dx, dy)))
    },
    release: (gesture: SectionMove | SectionResize) => {
      if (gesture.kind === 'section-move') write(gesture.section, gesture.boxes)
      else if (gesture.moved) write(gesture.section, {})
    },
    putBack: ({ section }: SectionMove | SectionResize) =>
      place(section.name, section.box),
  }
}

function roundBox(box: Box): Box {
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
  }
}
