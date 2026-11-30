import { describe, expect, it } from 'vitest'

import type { RenderFrame } from '@/server/capture/render'
import { FrameboardError } from '@/shared/errors'

import { boardOf, frameOf, pageOf } from '../../test/board'
import { writeThumbnails } from './thumbnails'

function collector() {
  const files = new Map<string, string>()
  const write = (path: string, bytes: Uint8Array) => {
    files.set(path, new TextDecoder().decode(bytes))
    return Promise.resolve()
  }
  return { files, write }
}

/** Answers each render with the ref and theme it drew, standing in for a browser. */
const drawn: RenderFrame = (frame, theme) =>
  Promise.resolve(Buffer.from(`${frame.ref} ${theme}`))

describe('writeThumbnails', () => {
  it('writes each card frame in both themes and stamps it for home', async () => {
    const { files, write } = collector()
    const board = boardOf(
      pageOf([frameOf('hero'), frameOf('hidden', { hidden: true })]),
    )

    const result = await writeThumbnails(board, write, drawn)

    expect([...files]).toEqual([
      ['thumbnails/light/studio/home/hero.png', 'studio/home/hero light'],
      ['thumbnails/dark/studio/home/hero.png', 'studio/home/hero dark'],
    ])
    expect(result).toEqual({
      stamps: {
        light: { 'studio/home/hero': 'published' },
        dark: { 'studio/home/hero': 'published' },
      },
      warnings: [],
    })
  })

  it("writes the file under the ref's own names, which a host reaches by the encoded path", async () => {
    const { files, write } = collector()
    const board = boardOf(
      pageOf([frameOf('hero card', { ref: 'studio/home/hero card' })]),
    )

    await writeThumbnails(board, write, drawn)

    expect([...files.keys()]).toContain(
      'thumbnails/light/studio/home/hero card.png',
    )
  })

  it('publishes placeholders with one warning when no browser launches', async () => {
    const { files, write } = collector()
    const board = boardOf(pageOf([frameOf('hero'), frameOf('mobile')]))
    const missing: RenderFrame = () =>
      Promise.reject(
        new FrameboardError(
          'browser-not-found',
          'publish thumbnails needs a browser.',
        ),
      )

    const result = await writeThumbnails(board, write, missing)

    expect(files.size).toBe(0)
    expect(result.stamps).toEqual({ light: {}, dark: {} })
    expect(result.warnings).toEqual([
      {
        code: 'thumbnails-skipped',
        path: '.',
        message: expect.stringContaining('needs a browser') as string,
      },
    ])
  })

  it('warns on a frame that does not render and still stamps the rest', async () => {
    const { write } = collector()
    const board = boardOf(pageOf([frameOf('hero'), frameOf('broken')]))
    const flaky: RenderFrame = (frame, theme) =>
      frame.ref.endsWith('broken')
        ? Promise.reject(new Error('load timed out'))
        : drawn(frame, theme)

    const result = await writeThumbnails(board, write, flaky)

    expect(Object.keys(result.stamps.light)).toEqual(['studio/home/hero'])
    expect(result.warnings.map(({ code, path }) => ({ code, path }))).toEqual([
      {
        code: 'thumbnail-failed',
        path: 'thumbnails/light/studio/home/broken.png',
      },
      {
        code: 'thumbnail-failed',
        path: 'thumbnails/dark/studio/home/broken.png',
      },
    ])
  })
})
