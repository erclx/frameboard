import { z } from 'zod'

const hash = z.string().regex(/^[0-9a-f]{64}$/)

/** What `edit` returns: the frame it wrote, the element, and the hash the next edit is made from. */
export const editResultSchema = z.object({
  ref: z.string(),
  /** The element's index in the file as written, which moves once the edit was found again by its bytes. */
  index: z.int().min(0),
  hash,
  /** The hash the edit was written over, which differs from the one sent once the edit was found again. */
  from: hash.optional(),
  /** Each element's index in the file as written, in the order a batch sent them, with `index` the last. */
  indexes: z.array(z.int().min(0)).optional(),
})

export type EditResult = z.infer<typeof editResultSchema>

/** What a Text wrote on what holds it, centering itself in an empty shape or anchoring to it, which a removal of it unused takes back. */
export const centeredSchema = z.object({
  /** The shape's index in the file as written. */
  index: z.int().min(0),
  /** Each declaration the insert added to the shape, with the value it replaced where the shape stated one. */
  declarations: z
    .array(
      z.object({
        property: z.enum([
          'display',
          'align-items',
          'justify-content',
          'position',
        ]),
        value: z.string().max(64),
        was: z.string().max(256).optional(),
      }),
    )
    .min(1)
    .max(3),
})

export type Centered = z.infer<typeof centeredSchema>

/** What `POST /api/frames/insert` returns: the frame it wrote, the new element, and the hash the next write is made from. */
export const insertResultSchema = z.object({
  ref: z.string(),
  index: z.int().min(0),
  hash,
  /** Each copy several copies landed, in file order, with `index` the last. */
  indexes: z.array(z.int().min(0)).optional(),
  /** The shape a Text centered itself in or anchors to, absent when it wrote nothing there. */
  centered: centeredSchema.optional(),
  /** The undo step a Text's insert recorded, which a removal of it unused names. */
  step: z.int().min(0).optional(),
})

export type InsertResult = z.infer<typeof insertResultSchema>

/** What `remove` and `POST /api/frames/remove` return: the frame it wrote and the hash the next write is made from. */
export const removeResultSchema = z.object({
  ref: z.string(),
  hash,
})

export type RemoveResult = z.infer<typeof removeResultSchema>

/** What `POST /api/frames/extract` returns: the frame the element left, the hash the next write there is made from, and the ref of the frame it stands in. */
export const extractResultSchema = z.object({
  ref: z.string(),
  hash,
  frame: z.string(),
})

export type ExtractResult = z.infer<typeof extractResultSchema>

/**
 * What `POST /api/frames/move` returns: the frame the element left, the hash
 * the next write there is made from, and the element's new index, which counts
 * in `to`'s frame when the move crossed into one.
 */
export const moveResultSchema = z.object({
  ref: z.string(),
  index: z.int().min(0),
  hash,
  /** The other frame a move landed in, the hash the next write there is made from, and each element's index, in file order. */
  to: z
    .object({
      ref: z.string(),
      hash,
      indexes: z.array(z.int().min(0)),
    })
    .optional(),
})

export type MoveResult = z.infer<typeof moveResultSchema>

/** A size a placement wrote where no rule set one. */
export const placedSizeSchema = z.enum(['width', 'height'])

/** What `POST /api/frames/place` returns: the frame it wrote, the placed element's index, the hash the next write is made from, and the sizes a placement wrote. */
export const placeResultSchema = z.object({
  ref: z.string(),
  index: z.int().min(0),
  hash,
  sized: z.array(placedSizeSchema),
  /** Each element a batch placed and the sizes written on it, in the order sent, with `index` and `sized` the last's. */
  placed: z
    .array(
      z.object({ index: z.int().min(0), sized: z.array(placedSizeSchema) }),
    )
    .optional(),
})

export type PlaceResult = z.infer<typeof placeResultSchema>

/** What `POST /api/frames/wrap` returns: the frame it wrote, the new container's index, each member's index in the order sent, and the hash the next write is made from. */
export const wrapResultSchema = z.object({
  ref: z.string(),
  index: z.int().min(0),
  members: z.array(z.int().min(0)),
  hash,
})

export type WrapResult = z.infer<typeof wrapResultSchema>

/** What `POST /api/frames/unwrap` returns: the frame it wrote, each former child's index in file order, and the hash the next write is made from. */
export const unwrapResultSchema = z.object({
  ref: z.string(),
  children: z.array(z.int().min(0)),
  hash,
})

export type UnwrapResult = z.infer<typeof unwrapResultSchema>

/** What `POST /api/frames/recolor` returns: the frame, the hash the next write is made from, and how many elements the replace rewrote. */
export const recolorResultSchema = z.object({
  ref: z.string(),
  hash,
  count: z.int().min(0),
})

export type RecolorResult = z.infer<typeof recolorResultSchema>
