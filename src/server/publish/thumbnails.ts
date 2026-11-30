import { launchCaptureBrowser } from '@/server/capture/browser'
import { startFrameHost } from '@/server/capture/host'
import {
  createWarmBrowser,
  createWarmRenderer,
  type RenderFrame,
} from '@/server/capture/render'
import { cardFrames } from '@/shared/card-frames'
import { FrameboardError } from '@/shared/errors'
import { PUBLISHED_STAMP, publishedThumbnailPath } from '@/shared/publish'
import type { ListResult } from '@/shared/records/list'
import type { PublishWarning } from '@/shared/records/publish'
import { THEMES } from '@/shared/theme'

import type { PublishedThumbnails } from './site'

/** The scale home's thumbnails render at, the one the thumbnails route renders at. */
const THUMBNAIL_SCALE = 0.5

type Write = (path: string, bytes: Uint8Array) => Promise<void>

/**
 * Renders home's thumbnails of the board in both themes on a capture browser
 * over a frame host, as the thumbnails route does, so the published home
 * draws each card. A machine with no browser publishes placeholders.
 */
export async function renderThumbnails(
  { root, facesDir }: { root: string; facesDir: string },
  board: ListResult,
  write: Write,
): Promise<PublishedThumbnails> {
  // A board with no card to draw launches no browser.
  if (board.projects.every((project) => cardFrames(project).length === 0)) {
    return { stamps: { light: {}, dark: {} }, warnings: [] }
  }
  const host = await startFrameHost({ root, facesDir })
  const browser = createWarmBrowser(() =>
    launchCaptureBrowser({ purpose: 'publish thumbnails' }),
  )
  try {
    const render = createWarmRenderer({
      baseUrl: () => host.url,
      browser,
      scale: THUMBNAIL_SCALE,
    })
    return await writeThumbnails(board, write, render)
  } finally {
    await browser.close()
    await host.close()
  }
}

/**
 * Renders each card frame in both themes through `render` and writes it where
 * a published copy reads it, answering the stamps home reads. A browser that
 * does not launch stops the renders with one warning, and a frame that does
 * not render warns alone and leaves its card on its placeholder.
 */
export async function writeThumbnails(
  board: ListResult,
  write: Write,
  render: RenderFrame,
): Promise<PublishedThumbnails> {
  const stamps: PublishedThumbnails['stamps'] = { light: {}, dark: {} }
  const warnings: PublishWarning[] = []
  const frames = board.projects.flatMap((project) => cardFrames(project))
  for (const frame of frames) {
    for (const theme of THEMES) {
      const path = publishedThumbnailPath(frame.ref, theme).slice(1)
      try {
        const bytes = await render(
          {
            ref: frame.ref,
            box: { width: frame.box.width, height: frame.box.height },
          },
          theme,
        )
        await write(decodeURIComponent(path), new Uint8Array(bytes))
        stamps[theme][frame.ref] = PUBLISHED_STAMP
      } catch (error) {
        if (
          error instanceof FrameboardError &&
          error.code === 'browser-not-found'
        ) {
          return {
            stamps: { light: {}, dark: {} },
            warnings: [
              {
                code: 'thumbnails-skipped',
                path: '.',
                message: `${error.message} Home draws placeholders until then.`,
              },
            ],
          }
        }
        warnings.push({
          code: 'thumbnail-failed',
          path: decodeURIComponent(path),
          message: `${frame.ref} did not render in ${theme}, so its card draws a placeholder. ${firstLine(error)}`,
        })
      }
    }
  }
  return { stamps, warnings }
}

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.split('\n').find((line) => line.trim() !== '') ?? message
}
