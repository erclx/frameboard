import { z } from 'zod'

import { listResultSchema } from './list'

/** A warning `publish` raises on its output, never refusing it. */
export const publishWarningSchema = z.object({
  code: z.enum([
    'file-too-large',
    'too-many-files',
    'import-dropped',
    'thumbnails-skipped',
    'thumbnail-failed',
  ]),
  /** The file the warning names, relative to the output folder, or `.` for the folder itself. */
  path: z.string(),
  message: z.string(),
})

export type PublishWarning = z.infer<typeof publishWarningSchema>

/**
 * What `publish` returns. `projects` holds the names published in board
 * order, `files` and `bytes` count everything written, and `warnings` keep
 * the order the writer met them.
 */
export const publishResultSchema = z.object({
  out: z.string(),
  projects: z.array(z.string()),
  frames: z.number().int(),
  files: z.number().int(),
  bytes: z.number().int(),
  warnings: z.array(publishWarningSchema),
})

export type PublishResult = z.infer<typeof publishResultSchema>

const stampsSchema = z.record(z.string(), z.string())

/**
 * The board a published copy reads in place of its socket, with each path
 * relative to the board folder, and the stamp of each thumbnail it holds.
 */
export const publishedSnapshotSchema = z.object({
  board: listResultSchema,
  thumbnails: z.object({ light: stampsSchema, dark: stampsSchema }),
})

export type PublishedSnapshot = z.infer<typeof publishedSnapshotSchema>
