import { z } from 'zod'

import { type Mirrored, mirroredSchema } from './live-element'
import type { FramePoint } from './messages'

/** The line the drop line draws at a gap, in frame pixels, zero thick across its axis. */
export interface GapLine {
  x: number
  y: number
  width: number
  height: number
}

/** Where a placed element lands, as the insert route's file indices, and where the line draws. */
export interface Gap {
  parent: number
  /** The child it goes before, or null for the container's end. */
  before: number | null
  /** Whether the container lays its children out along x, where a divider draws vertical. */
  row: boolean
  /** Whether a placed element joins the container's flex or grid flow, false for a Text in a shape only the Text tool centered. */
  flow: boolean
  /**
   * Where a free element's `left` and `top` count from, the container's padding
   * box unless it is `body`, else the nearest positioned ancestor or the origin.
   */
  origin: FramePoint
  /** The axes the container draws what it holds mirrored on, where offsets count the other way from `origin`, absent for none. */
  mirrored?: Mirrored
  /** The container's content width in frame pixels, which a placed file is capped at. */
  room: number
  line: GapLine
  /** Present when the container is an empty shape the placement nests in, which centers it in the shape's flow. */
  nested?: true
}

/** The gap under a frame point, with the hash of the bytes it was read from. */
export interface ShownGap {
  hash: string
  gap: Gap
}

/**
 * Whether an element added at `gap` lands out of the flow, only in a
 * container laying out neither flex nor grid, where a flow insert would land
 * away from the point, and never nested in a shape, whose flow centers it.
 */
export function placesFree(gap: Pick<Gap, 'flow' | 'nested'>): boolean {
  return !gap.flow && !gap.nested
}

const finite = z.number().finite()

const index = z.number().int().nonnegative()

export const shownGapSchema: z.ZodType<ShownGap | null> = z
  .object({
    hash: z.string(),
    gap: z.object({
      parent: index,
      before: index.nullable(),
      row: z.boolean(),
      flow: z.boolean(),
      origin: z.object({ x: finite, y: finite }),
      mirrored: mirroredSchema.optional(),
      room: finite,
      line: z.object({ x: finite, y: finite, width: finite, height: finite }),
      nested: z.literal(true).optional(),
    }),
  })
  .nullable()
