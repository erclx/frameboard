import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import {
  sectionsOn,
  type SelectionStore,
  selectSection,
  toggleSection,
} from '../selection'
import { boundsOf, type Box, sameBox } from './box'
import type { Gesture, Mark } from './gesture-kinds'
import { drawnAt, sectionStripAt } from './hit'
import { type Corner, resizeBox, scaleBoxes } from './resize'
import { snapMove } from './snap'
import { withPending, withPendingSections, type writeBoxes } from './write'

type SectionMark = Extract<Mark, { kind: 'section' }>
type SectionPress = Extract<Gesture, { kind: 'section' }>
type SectionMove = Extract<Gesture, { kind: 'section-move' }>
type SectionResize = Extract<Gesture, { kind: 'section-resize' }>
type NoGesture = Extract<Gesture, { kind: 'none' }>

/** What the section gestures act on, being the parts of the canvas gestures' target they read. */
interface SectionTarget {
  layer: HTMLElement
  page: string
  frames: () => readonly FrameRecord[]
  pageFrames?: () => readonly FrameRecord[]
  sections?: () => readonly SectionRecord[]
}

/**
 * A press on a section's name, a drag of the selected sections with their
 * frames, and a corner drag of the box around them. Each step draws straight
 * into the plates, and a release sends one write.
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
  const onPage = () =>
    withPendingSections(target.page, target.sections?.() ?? [])
  const selectedNames = () => sectionsOn(selection.getState(), target.page)
  const selected = () => {
    const names = selectedNames()
    return onPage().filter(({ name }) => names.includes(name))
  }
  /** Draws each section at its box, and the line around several at what that makes of the selection. */
  const draw = (boxes: Readonly<Record<string, Box>>) => {
    for (const [name, box] of Object.entries(boxes)) {
      place(target.layer, `[data-section="${CSS.escape(name)}"]`, box)
    }
    const around = boundsOf(
      selected().map(({ name, box }) => boxes[name] ?? box),
    )
    if (around) place(target.layer, '[data-section-group]', around)
  }
  // Read off the page again, since an agent may have moved one while it was dragged.
  const putBack = (sections: readonly SectionRecord[]) => {
    const held = new Map(onPage().map(({ name, box }) => [name, box]))
    draw(byName(sections, ({ name, box }) => held.get(name) ?? box))
  }

  return {
    /** The selected sections by the corner under a point, which sits over their frames as a frame's handles do. */
    cornerAt: (event: MouseEvent): SectionMark | null => {
      const sections = selected()
      const corner =
        sections.length > 0
          ? drawnAt(target.layer, '[data-section-corner]', event)
          : null
      return corner
        ? {
            kind: 'section',
            sections,
            corner: corner.dataset.sectionCorner as Corner,
          }
        : null
    },
    /**
     * The press on a section's name, null where none is. It selects one not
     * yet selected at once, so a drag moves it, while Shift waits for release.
     */
    press: (event: MouseEvent): SectionPress | null => {
      const name = sectionStripAt(target.layer, event)
      const section = onPage().find((held) => held.name === name)
      if (!section) return null
      const adds = event.shiftKey
      if (!adds && !selectedNames().includes(section.name)) {
        selectSection(selection, target.page, section.name)
      }
      return { kind: 'section', section, shift: adds }
    },
    click: ({ section, shift: adds }: SectionPress) =>
      (adds ? toggleSection : selectSection)(
        selection,
        target.page,
        section.name,
      ),
    /** The move a press turns into, none while a selected section holds a locked frame or the tab reads alone. */
    begin: ({
      section,
      shift: adds,
    }: SectionPress): SectionMove | NoGesture => {
      if (adds && !selectedNames().includes(section.name)) {
        toggleSection(selection, target.page, section.name)
      }
      const sections = selected()
      const members = withPending(
        target.pageFrames?.() ?? target.frames(),
      ).filter((frame) =>
        sections.some(({ frames }) => frames.includes(frame.name)),
      )
      if (
        !stores.canWrite() ||
        sections.length === 0 ||
        members.some(({ locked }) => locked)
      ) {
        return { kind: 'none' }
      }
      return {
        kind: 'section-move',
        sections,
        boxes: Object.fromEntries(members.map(({ ref, box }) => [ref, box])),
        drawn: {},
      }
    },
    /** Draws a move by a canvas offset, answering how far it went once snapped, which its frames follow. */
    move: (
      gesture: SectionMove,
      dx: number,
      dy: number,
      others: readonly Box[],
      threshold: number,
    ) => {
      const { sections } = gesture
      const from = boundsOf(sections.map(({ box }) => box))
      if (!from) return { ox: 0, oy: 0, guides: [], gaps: [] }
      const shifted = {
        ...from,
        x: Math.round(from.x + dx),
        y: Math.round(from.y + dy),
      }
      const { box, guides, gaps } = snapMove(shifted, others, threshold)
      const ox = box.x - from.x
      const oy = box.y - from.y
      gesture.drawn = byName(sections, (section) => shift(section.box, ox, oy))
      draw(gesture.drawn)
      return { ox, oy, guides, gaps }
    },
    resize: (gesture: SectionResize, dx: number, dy: number) => {
      const { sections, corner } = gesture
      const from = boundsOf(sections.map(({ box }) => box))
      if (!from) return
      gesture.drawn = scaleBoxes(
        byName(sections, ({ box }) => box),
        from,
        resizeBox(from, corner, dx, dy),
      )
      draw(gesture.drawn)
    },
    /** Sends where a drag left the sections, with the frames a move carried, or nothing where none moved. */
    release: (gesture: SectionMove | SectionResize) => {
      const { sections, drawn } = gesture
      const moved = sections.find(
        ({ name, box }) => !sameBox(drawn[name] ?? box, box),
      )
      if (!moved) return
      const expected = gesture.kind === 'section-move' ? gesture.boxes : {}
      const to = drawn[moved.name] ?? moved.box
      const next = Object.fromEntries(
        Object.entries(expected).map(([ref, box]) => [
          ref,
          shift(box, to.x - moved.box.x, to.y - moved.box.y),
        ]),
      )
      void stores
        .write(target.page, next, expected, undefined, {
          boxes: byName(sections, ({ name, box }) => drawn[name] ?? box),
          expected: byName(sections, ({ box }) => box),
        })
        .then((landed) => {
          // No newer board redraws a refused box, so it goes back by hand.
          if (!landed) putBack(sections)
        })
    },
    putBack: ({ sections }: SectionMove | SectionResize) => putBack(sections),
  }
}

function byName(
  sections: readonly SectionRecord[],
  boxOf: (section: SectionRecord) => Box,
): Record<string, Box> {
  return Object.fromEntries(
    sections.map((section) => [section.name, boxOf(section)]),
  )
}

function place(layer: HTMLElement, selector: string, box: Box): void {
  const element = layer.querySelector<HTMLElement>(selector)
  if (!element) return
  Object.assign(element.style, {
    left: `${box.x}px`,
    top: `${box.y}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  })
}

function shift(box: Box, dx: number, dy: number): Box {
  return { ...box, x: box.x + dx, y: box.y + dy }
}
