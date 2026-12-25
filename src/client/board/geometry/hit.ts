import { linkedBoxes } from '@/shared/frame-widths'
import type { FrameRecord } from '@/shared/records/list'

import type { ElementKey } from '../selection'
import type { Box, Point } from './box'
import type { Corner, Handle } from './resize'

/** The label strip's height on screen, which a click selects the frame through. */
export const LABEL_HEIGHT = 20

/** How far from a corner, in screen pixels, a press still takes its handle. */
export const HANDLE_REACH = 6

/** The selection's corner handle under a canvas point, null when none is in reach. */
export function cornerAt(
  bounds: Box,
  point: Point,
  zoom: number,
): Corner | null {
  const reach = HANDLE_REACH / zoom
  const near = (a: number, b: number) => Math.abs(a - b) <= reach
  const west = near(point.x, bounds.x)
  const east = near(point.x, bounds.x + bounds.width)
  const north = near(point.y, bounds.y)
  const south = near(point.y, bounds.y + bounds.height)
  if (north && west) return 'nw'
  if (north && east) return 'ne'
  if (south && west) return 'sw'
  if (south && east) return 'se'
  return null
}

/** The CSS cursor a corner's drag takes, along that corner's diagonal. */
export function cornerCursor(corner: Corner): 'nwse-resize' | 'nesw-resize' {
  return corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize'
}

/** How far from an element's edge, in screen pixels, a press still takes it, an 8 px zone across the line. */
export const EDGE_REACH = 4

/** Below this side on screen, an element's handle zones shrink so its edges and corners stay apart. */
const THIN_SIDE = 16

/**
 * The selected element's corner or edge under a canvas point, else null. A
 * corner wins, and a side under 16 screen pixels keeps each zone to a third
 * of it, so a thin element's edges and corners never steal each other.
 */
export function handleAt(
  bounds: Box,
  point: Point,
  zoom: number,
): Handle | null {
  const reach = (side: number, screen: number) =>
    side * zoom < THIN_SIDE ? side / 6 : screen / zoom
  const corner = {
    x: reach(bounds.width, HANDLE_REACH),
    y: reach(bounds.height, HANDLE_REACH),
  }
  const edge = {
    x: reach(bounds.width, EDGE_REACH),
    y: reach(bounds.height, EDGE_REACH),
  }
  const right = bounds.x + bounds.width
  const bottom = bounds.y + bounds.height
  const near = (a: number, b: number, within: number) =>
    Math.abs(a - b) <= within
  const west = near(point.x, bounds.x, corner.x)
  const east = near(point.x, right, corner.x)
  const north = near(point.y, bounds.y, corner.y)
  const south = near(point.y, bottom, corner.y)
  if (north && west) return 'nw'
  if (north && east) return 'ne'
  if (south && west) return 'sw'
  if (south && east) return 'se'
  const alongX = point.x > bounds.x && point.x < right
  const alongY = point.y > bounds.y && point.y < bottom
  if (alongX && near(point.y, bounds.y, edge.y)) return 'n'
  if (alongX && near(point.y, bottom, edge.y)) return 's'
  if (alongY && near(point.x, bounds.x, edge.x)) return 'w'
  if (alongY && near(point.x, right, edge.x)) return 'e'
  return null
}

/** How far past a selected element's corner, in screen pixels, a turn's zone starts and ends, beyond the resize reach. */
const ROTATE_REACH = { from: 8, to: 20 }

/**
 * The selected element's corner whose turn zone holds a canvas point, a
 * square ring 8 to 20 screen pixels out from the corner outside the box, else
 * null. A press there rotates the element about its center.
 */
export function rotateAt(
  bounds: Box,
  point: Point,
  zoom: number,
): Corner | null {
  const right = bounds.x + bounds.width
  const bottom = bounds.y + bounds.height
  const inside =
    point.x >= bounds.x &&
    point.x <= right &&
    point.y >= bounds.y &&
    point.y <= bottom
  if (inside) return null
  const west = Math.abs(point.x - bounds.x) <= Math.abs(point.x - right)
  const north = Math.abs(point.y - bounds.y) <= Math.abs(point.y - bottom)
  const reach =
    Math.max(
      Math.abs(point.x - (west ? bounds.x : right)),
      Math.abs(point.y - (north ? bounds.y : bottom)),
    ) * zoom
  if (reach < ROTATE_REACH.from || reach > ROTATE_REACH.to) return null
  return `${north ? 'n' : 's'}${west ? 'w' : 'e'}` as Corner
}

/** The cursor a turn zone takes, a curved arrow with a light halo for either canvas, else a crosshair. */
export const ROTATE_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'%3E%3Cg stroke='white' stroke-width='4'%3E%3Cpath d='M6 16A8 8 0 0 1 16 6'/%3E%3Cpath d='M13 3l3 3-3 3M3 13l3 3 3-3'/%3E%3C/g%3E%3Cg stroke='black' stroke-width='1.5'%3E%3Cpath d='M6 16A8 8 0 0 1 16 6'/%3E%3Cpath d='M13 3l3 3-3 3M3 13l3 3 3-3'/%3E%3C/g%3E%3C/svg%3E") 12 12, crosshair`

/** The CSS cursor a handle's drag takes, along its diagonal or its own axis, or a turn's. */
export type HandleCursor =
  | ReturnType<typeof cornerCursor>
  | 'ns-resize'
  | 'ew-resize'
  | typeof ROTATE_CURSOR

export function handleCursor(handle: Handle): HandleCursor {
  if (handle === 'n' || handle === 's') return 'ns-resize'
  if (handle === 'e' || handle === 'w') return 'ew-resize'
  return cornerCursor(handle)
}

/**
 * Whether a canvas point sits within reach of a box's edges, which is where
 * the selected element's outline and corner marks draw.
 */
export function onOutline(box: Box, point: Point, zoom: number): boolean {
  const reach = HANDLE_REACH / zoom
  const between = (value: number, start: number, end: number) =>
    value >= start - reach && value <= end + reach
  const near = (a: number, b: number) => Math.abs(a - b) <= reach
  const right = box.x + box.width
  const bottom = box.y + box.height
  return (
    (between(point.x, box.x, right) &&
      (near(point.y, box.y) || near(point.y, bottom))) ||
    (between(point.y, box.y, bottom) &&
      (near(point.x, box.x) || near(point.x, right)))
  )
}

/**
 * The topmost `selector` match drawn under a screen point, found by where the
 * layer drew it, since a label control keeps a constant screen size.
 */
export function drawnAt(
  layer: ParentNode,
  selector: string,
  point: { clientX: number; clientY: number },
): HTMLElement | null {
  for (const drawn of layer.querySelectorAll<HTMLElement>(selector)) {
    const { left, right, top, bottom } = drawn.getBoundingClientRect()
    if (
      point.clientX >= left &&
      point.clientX <= right &&
      point.clientY >= top &&
      point.clientY <= bottom
    ) {
      return drawn
    }
  }
  return null
}

/** The outlines a press takes, leaving out a locked element's and a group's holding one. */
const PRESSED = ':not([data-element-locked])'

function drawnBox({ style }: HTMLElement): Box {
  return {
    x: parseFloat(style.left),
    y: parseFloat(style.top),
    width: parseFloat(style.width),
    height: parseFloat(style.height),
  }
}

/**
 * The box several selected elements draw around them on the canvas, and
 * whether it carries corner marks, being whether a corner drag scales them.
 * Null while fewer than two are selected or it has not measured.
 */
export function selectedGroupBox(
  layer: ParentNode,
): { box: Box; scales: boolean } | null {
  const drawn = layer.querySelector<HTMLElement>(
    `[data-element-group]${PRESSED}`,
  )
  return drawn
    ? {
        box: drawnBox(drawn),
        scales: drawn.querySelector('[data-element-corner]') !== null,
      }
    : null
}

/**
 * The selected element's outline box on the canvas, as the layer draws it,
 * null while none draws. With several selected, the last picked's, which the
 * layer draws last.
 */
export function selectedElementBox(layer: ParentNode): Box | null {
  const drawn = [
    ...layer.querySelectorAll<HTMLElement>(
      `[data-element-selection]${PRESSED}`,
    ),
  ].at(-1)
  return drawn ? drawnBox(drawn) : null
}

/**
 * The outline of the selected element under a canvas point, the last picked
 * winning where they overlap, else the last picked's, for a menu to read as
 * the element a right-click landed on or the frame around it.
 */
export function selectedElementBoxAt(
  layer: ParentNode,
  point: Point,
): Box | null {
  const under = selectedElementBoxes(layer)
    .reverse()
    .find(({ box }) => within(box, point))
  return under?.box ?? selectedElementBox(layer)
}

/** Every selected element's outline on the canvas by its index, the last picked last. */
export function selectedElementBoxes(
  layer: ParentNode,
): { index: number; box: Box }[] {
  return [
    ...layer.querySelectorAll<HTMLElement>(
      `[data-element-selection]${PRESSED}`,
    ),
  ].flatMap((drawn) => {
    const index = Number(drawn.dataset.elementIndex)
    return Number.isInteger(index) ? [{ index, box: drawnBox(drawn) }] : []
  })
}

/**
 * The element whose ghost draws under a canvas point, with the box it draws
 * at, leaving a point inside the frame to the frame.
 */
export function ghostAt(
  layer: ParentNode,
  frames: readonly FrameRecord[],
  point: Point,
): { key: ElementKey; box: Box } | null {
  const ghosts = [
    ...layer.querySelectorAll<HTMLElement>('[data-element-ghost]'),
  ].reverse()
  for (const ghost of ghosts) {
    const { ghostFrame, ghostIndex, ghostHash } = ghost.dataset
    const frame = frames.find(({ ref }) => ref === ghostFrame)
    if (!frame || ghostIndex === undefined || ghostHash === undefined) continue
    const box = drawnBox(ghost)
    if (within(box, point) && !within(frame.box, point)) {
      const key = {
        frame: frame.ref,
        index: Number(ghostIndex),
        hash: ghostHash,
      }
      return { key, box }
    }
  }
  return null
}

function within(box: Box, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  )
}

/** The boxes a frame draws: its own, then each linked width's, which all answer as the frame. */
function drawnBoxes(
  frame: Pick<FrameRecord, 'box' | 'widths' | 'device' | 'showDevice'>,
): Box[] {
  return [frame.box, ...linkedBoxes(frame.box, frame.widths, frame)]
}

/**
 * The topmost shown frame under a point, its label strip and linked widths
 * counting as the frame, with `frames` bottom to top as the board lists them.
 */
export function frameAt(
  frames: readonly FrameRecord[],
  point: Point,
  zoom: number,
): FrameRecord | null {
  const strip = LABEL_HEIGHT / zoom
  for (let index = frames.length - 1; index >= 0; index -= 1) {
    const frame = frames[index]
    if (!frame || frame.hidden) continue
    const hit = drawnBoxes(frame).some(
      ({ x, y, width, height }) =>
        point.x >= x &&
        point.x <= x + width &&
        point.y >= y - strip &&
        point.y <= y + height,
    )
    if (hit) return frame
  }
  return null
}

/**
 * The frame whose label a section's strip leaves in reach at a point on it,
 * skipping each frame whose body lies there, since the strip draws over it.
 */
export function labelUnderStrip(
  frames: readonly FrameRecord[],
  point: Point,
  zoom: number,
): FrameRecord | null {
  const clear = frames.filter(
    (frame) =>
      !drawnBoxes(frame).some(
        ({ x, y, width, height }) =>
          point.x >= x &&
          point.x <= x + width &&
          point.y >= y &&
          point.y <= y + height,
      ),
  )
  return frameAt(clear, point, zoom)
}

/** The shown frames a marquee rectangle touches, by their own box or a linked one, in the order given. */
export function framesIn(
  frames: readonly FrameRecord[],
  rect: Box,
): FrameRecord[] {
  return frames.filter(
    (frame) =>
      !frame.hidden &&
      drawnBoxes(frame).some(
        (box) =>
          box.x <= rect.x + rect.width &&
          box.x + box.width >= rect.x &&
          box.y <= rect.y + rect.height &&
          box.y + box.height >= rect.y,
      ),
  )
}

/** The section whose name strip draws topmost under a screen point, the last on the page where two overlap. */
export function sectionStripAt(
  layer: ParentNode,
  point: { clientX: number; clientY: number },
): string | undefined {
  const strips = [
    ...layer.querySelectorAll<HTMLElement>('[data-section-label]'),
  ]
  return strips.findLast((strip) => {
    const { left, right, top, bottom } = strip.getBoundingClientRect()
    return (
      point.clientX >= left &&
      point.clientX <= right &&
      point.clientY >= top &&
      point.clientY <= bottom
    )
  })?.dataset.sectionLabel
}
