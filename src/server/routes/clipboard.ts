import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'

import { readFrame } from '@/server/board/frames'
import { readDrawnSection } from '@/server/board/sections'
import type { RenderFrame } from '@/server/capture/render'
import type { RenderSection } from '@/server/capture/section-image'
import {
  type ClipboardFile,
  type ClipboardFiles,
  clipboardUnsupported,
} from '@/server/clipboard/files'
import { type ErrorCode, FrameboardError } from '@/shared/errors'

import { type Access, requireWriter } from '../access/guard'
import { parseBody } from './envelope'

const STATUS: Partial<Record<ErrorCode, ContentfulStatusCode>> = {
  usage: 400,
  'project-required': 400,
  'project-not-found': 404,
  'page-not-found': 404,
  'frame-not-found': 404,
  'section-not-found': 404,
  'layout-invalid': 422,
  'font-missing': 422,
  'image-missing': 422,
  'capture-too-large': 422,
  'clipboard-unsupported': 501,
  'browser-not-found': 503,
}

/** The scale every copied frame renders at, matching Copy as PNG. */
const COPY_SCALE = 2

const themeFields = {
  theme: z.enum(['light', 'dark']),
  /** The frames shown in another theme than `theme`, by ref. */
  themes: z.record(z.string(), z.enum(['light', 'dark'])).optional(),
}

/** Frames by ref, or sections of one page by name, each landing as one image. */
const CopyBody = z.union([
  z.object({ refs: z.array(z.string().min(1)).min(1), ...themeFields }),
  z.object({
    page: z.string().min(1),
    sections: z.array(z.string().min(1)).min(1).max(1000),
    ...themeFields,
  }),
])

/**
 * `POST /api/frames/clipboard`, putting 2x renders on the OS clipboard behind
 * `requireWriter`, since it replaces whatever the developer held.
 */
export function clipboardRoutes(
  root: string,
  access: Access,
  render: RenderFrame,
  renderSection: RenderSection,
  clipboard: ClipboardFiles | null,
): Hono {
  const app = new Hono()
  app.onError((error, c) => {
    if (!(error instanceof FrameboardError)) throw error
    return c.json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      },
      STATUS[error.code] ?? 500,
    )
  })
  app.use('/api/frames/clipboard', requireWriter(access))

  app.post('/api/frames/clipboard', async (c) => {
    const body = await parseBody(c.req.raw, CopyBody)
    if (clipboard === null) throw clipboardUnsupported()
    const { theme, themes = {} } = body
    const files: ClipboardFile[] = []
    // One at a time, so a large selection never opens a page per frame at once.
    if ('refs' in body) {
      for (const ref of body.refs) {
        const frame = await readFrame(root, ref, { cwd: root })
        files.push({
          name: frame.name,
          bytes: await render(frame, themes[ref] ?? theme, COPY_SCALE),
        })
      }
    } else {
      const flipped = new Set(
        Object.keys(themes).filter((ref) => themes[ref] !== theme),
      )
      for (const name of new Set(body.sections)) {
        const shown = await readDrawnSection(root, body.page, name, {
          cwd: root,
        })
        files.push({ name, bytes: await renderSection(shown, theme, flipped) })
      }
    }
    await clipboard.write(files)
    return c.json({
      ok: true,
      data: { copied: files.length, backend: clipboard.backend },
    })
  })

  return app
}
