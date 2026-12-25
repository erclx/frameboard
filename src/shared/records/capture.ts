import { z } from 'zod'

import { frameRecordSchema } from './list'

const themeSchema = z.enum(['light', 'dark'])

/** What `capture` returns: every PNG it wrote, one per frame and theme, or one per theme for a page's composite or a section. */
export const captureResultSchema = z.object({
  images: z.array(
    z.object({
      ref: z.string(),
      /** The section a `--section` image shows, its page in `ref`, absent on any other. */
      section: z.string().optional(),
      theme: themeSchema,
      path: z.string(),
      /** The layout box in CSS pixels, whatever the scale. */
      width: z.int().min(1),
      height: z.int().min(1),
      /** Device pixels per CSS pixel, so the file is `width * scale` wide. */
      scale: z.int().min(1).max(3),
      /** How far down a `--scroll` shot reached, absent on a shot taken at the top. */
      scrollY: z.int().min(0).optional(),
      /** The moment in ms an `--at` shot holds, clamped to the timeline's end. */
      at: z.int().min(0).optional(),
      /** The moment in ms each `--filmstrip` frame holds, left to right. */
      moments: z.array(z.int().min(0)).optional(),
      /** Each video the image shows with no picture, absent when every video loaded. */
      videos: z
        .array(
          z.object({
            /** The frame holding the video, which a composite needs to tell its frames apart. */
            ref: z.string(),
            /** The element's index in document order, as `edit --index` takes it. */
            index: z.int().min(0),
            src: z.string(),
            /** `error` for a file that failed to load or decode, `pending` for one still loading when the load budget ran out. */
            state: z.enum(['error', 'pending']),
          }),
        )
        .optional(),
      /** Each model the image shows undrawn, absent when every model loaded. */
      models: z
        .array(
          z.object({
            /** The frame holding the model, which a composite needs to tell its frames apart. */
            ref: z.string(),
            /** The element's index in document order, as `edit --index` takes it. */
            index: z.int().min(0),
            src: z.string(),
            /** `error` for a model or a viewer script that failed to load, `pending` for one still loading when the load budget ran out. */
            state: z.enum(['error', 'pending']),
          }),
        )
        .optional(),
    }),
  ),
  /** Each older image `--prune` removed, sorted, absent on a call without it. */
  removed: z.array(z.string()).optional(),
  /** The timeline an `--at` or `--filmstrip` capture seeked, absent on any other. */
  motion: z
    .object({
      source: z.enum(['hf', 'timelines', 'css', 'model']),
      /** Its length in ms, or null when every animation repeats forever. */
      duration: z.int().min(0).nullable(),
    })
    .optional(),
})

export type CaptureResult = z.infer<typeof captureResultSchema>

/** What `frame fit` returns: the frame as resized, the height it measured, and its width against the layout's. */
export const fitResultSchema = z.object({
  frame: frameRecordSchema,
  contentHeight: z.int().min(1),
  contentWidth: z.int().min(0),
  tooWide: z.boolean(),
})

export type FitResult = z.infer<typeof fitResultSchema>
