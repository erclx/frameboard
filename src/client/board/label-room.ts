import { drawnExtent } from '@/shared/frame-widths'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import { LABEL_HEIGHT } from './geometry/hit'

/**
 * The gap above each frame up to the nearest frame overlapping it across, so
 * the canvas can hide a label that would draw over the frame above.
 */
export function labelRoom(
  frames: readonly Pick<FrameRecord, 'ref' | 'box'>[],
): Map<string, number> {
  const rooms = new Map<string, number>()
  for (const { ref, box } of frames) {
    let room = Infinity
    for (const other of frames) {
      if (other.ref === ref) continue
      const across =
        other.box.x < box.x + box.width && other.box.x + other.box.width > box.x
      if (!across || other.box.y >= box.y) continue
      room = Math.min(
        room,
        Math.max(0, box.y - (other.box.y + other.box.height)),
      )
    }
    rooms.set(ref, room)
  }
  return rooms
}

/**
 * Marks crowded frames with `data-label-crowded`, writing attributes alone so
 * the zoom handler calls it every gesture frame with no React render.
 */
export function markCrowded(
  layer: ParentNode,
  rooms: ReadonlyMap<string, number>,
  zoom: number,
): void {
  for (const element of layer.querySelectorAll<HTMLElement>('[data-frame]')) {
    const room = rooms.get(element.dataset.frame ?? '') ?? Infinity
    element.toggleAttribute('data-label-crowded', room * zoom < LABEL_HEIGHT)
  }
}

/** The toned section a frame's label folds into, and the board room above the label inside it. */
export interface Fold {
  section: string
  room: number
}

/**
 * The room between each toned section's edge and the top of each frame it
 * holds, device body included, since the label sits on top of the body.
 */
export function foldRooms(
  frames: readonly Pick<
    FrameRecord,
    'ref' | 'name' | 'box' | 'widths' | 'device' | 'showDevice'
  >[],
  sections: readonly Pick<SectionRecord, 'name' | 'box' | 'tone' | 'frames'>[],
): Map<string, Fold> {
  const folds = new Map<string, Fold>()
  for (const section of sections) {
    if (!section.tone) continue
    for (const frame of frames) {
      if (!section.frames.includes(frame.name)) continue
      const top = drawnExtent(frame.box, frame.widths, frame).y
      folds.set(frame.ref, { section: section.name, room: top - section.box.y })
    }
  }
  return folds
}

/**
 * Marks each label that would cross its section's edge with
 * `data-label-folded`, `alone` when it is its ribbon's only one and `shared`
 * beside others, and returns the frames each section's ribbon carries. It
 * writes attributes alone, so the zoom handler calls it every gesture frame.
 */
export function markFolded(
  layer: ParentNode,
  folds: ReadonlyMap<string, Fold>,
  zoom: number,
): Record<string, string[]> {
  const held: Record<string, string[]> = {}
  for (const [ref, { section, room }] of folds) {
    if (room * zoom >= LABEL_HEIGHT) continue
    ;(held[section] ??= []).push(ref)
  }
  const shared = new Map(
    Object.values(held).flatMap((refs) =>
      refs.map((ref) => [ref, refs.length > 1 ? 'shared' : 'alone'] as const),
    ),
  )
  for (const element of layer.querySelectorAll<HTMLElement>('[data-frame]')) {
    const mark = shared.get(element.dataset.frame ?? '')
    if (mark) element.dataset.labelFolded = mark
    else delete element.dataset.labelFolded
  }
  return held
}

/** Marks the frame under the pointer as `data-label-hover`, clearing it from every other, so a crowded label shows on hover. */
export function markHovered(layer: ParentNode, ref: string | null): void {
  for (const element of layer.querySelectorAll<HTMLElement>('[data-frame]')) {
    element.toggleAttribute('data-label-hover', element.dataset.frame === ref)
  }
  // A folded label's controls ride its ribbon part, which shows them on the same mark.
  for (const element of layer.querySelectorAll<HTMLElement>(
    '[data-ribbon-fold]',
  )) {
    element.toggleAttribute(
      'data-label-hover',
      element.dataset.ribbonFold === ref,
    )
  }
}
