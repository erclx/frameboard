import { afterEach, describe, expect, it } from 'vitest'

import type { RenderFrame } from '@/server/capture/render'
import type { ClipboardFile, ClipboardFiles } from '@/server/clipboard/files'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { clipboardRoutes } from './clipboard'

const TOKEN = 'a'.repeat(64)

describe('POST /api/frames/clipboard', () => {
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  function setup(clipboard: ClipboardFiles | null) {
    board = writeBoard({
      'studio/home/hero.html': '<p>Hello</p>',
      'studio/home/about.html': '<p>About</p>',
      'studio/home/layout.json': JSON.stringify({
        version: 1,
        frames: {
          hero: { x: 0, y: 0, width: 400, height: 300, order: 0 },
          about: { x: 900, y: 0, width: 400, height: 300, order: 1 },
        },
        sections: {
          flow: { x: -40, y: -40, width: 500, height: 400, order: 0 },
          signup: { x: 860, y: -40, width: 500, height: 400, order: 1 },
          empty: { x: 3000, y: 0, width: 500, height: 400, order: 2 },
        },
      }),
    })
    const renders: string[] = []
    const render: RenderFrame = async (frame, theme, scale) => {
      renders.push(`${frame.ref} ${theme} ${scale}`)
      return Buffer.from(frame.ref)
    }
    const routes = clipboardRoutes(
      board.root,
      {
        token: () => TOKEN,
        key: 'b'.repeat(64),
        cookieName: 'frameboard-key-111111111111',
        isOwnOrigin: () => false,
      },
      render,
      async ({ section, frames }, theme, flipped) => {
        renders.push(`${section.name} ${theme} ${[...flipped]}`)
        return Buffer.from(frames.map((frame) => frame.ref).join())
      },
      clipboard,
    )
    const post = (body: unknown, token: string | null = TOKEN) =>
      routes.request('/api/frames/clipboard', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      })
    return { post, renders }
  }

  function recordingClipboard() {
    const written: ClipboardFile[][] = []
    const clipboard: ClipboardFiles = {
      backend: 'wsl',
      write: async (files) => {
        written.push(files)
      },
    }
    return { clipboard, written }
  }

  it('renders each frame at 2x and puts them on the clipboard as one list', async () => {
    const { clipboard, written } = recordingClipboard()
    const { post, renders } = setup(clipboard)

    const response = await post({
      refs: ['home/hero', 'home/about'],
      theme: 'dark',
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true,
      data: { copied: 2, backend: 'wsl' },
    })
    expect(renders).toEqual([
      'studio/home/hero dark 2',
      'studio/home/about dark 2',
    ])
    expect(written.map((files) => files.map((file) => file.name))).toEqual([
      ['hero', 'about'],
    ])
  })

  it('renders a ref named in themes in its own theme and the rest in theme', async () => {
    const { clipboard } = recordingClipboard()
    const { post, renders } = setup(clipboard)

    const response = await post({
      refs: ['home/hero', 'home/about'],
      theme: 'light',
      themes: { 'home/about': 'dark', 'home/elsewhere': 'dark' },
    })

    expect(response.status).toBe(200)
    expect(renders).toEqual([
      'studio/home/hero light 2',
      'studio/home/about dark 2',
    ])
  })

  it('puts one image of each section on the clipboard as one list', async () => {
    const { clipboard, written } = recordingClipboard()
    const { post, renders } = setup(clipboard)

    const response = await post({
      page: 'studio/home',
      sections: ['flow', 'signup'],
      theme: 'dark',
      themes: { 'studio/home/about': 'light' },
    })

    expect(await response.json()).toEqual({
      ok: true,
      data: { copied: 2, backend: 'wsl' },
    })
    expect(renders).toEqual([
      'flow dark studio/home/about',
      'signup dark studio/home/about',
    ])
    expect(
      written.map((files) =>
        files.map(({ name, bytes }) => [name, String(bytes)]),
      ),
    ).toEqual([
      [
        ['flow', 'studio/home/hero'],
        ['signup', 'studio/home/about'],
      ],
    ])
  })

  it.each([
    ['an unknown section', 'gone', 'section-not-found'],
    ['a section holding no visible frame', 'empty', 'frame-not-found'],
  ])('answers 404 for %s, writing nothing', async (_case, name, code) => {
    const { clipboard, written } = recordingClipboard()
    const { post } = setup(clipboard)

    const response = await post({
      page: 'studio/home',
      sections: ['flow', name],
      theme: 'light',
    })

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ error: { code } })
    expect(written).toEqual([])
  })

  it('refuses a request without the board key before rendering', async () => {
    const { clipboard, written } = recordingClipboard()
    const { post, renders } = setup(clipboard)

    const response = await post({ refs: ['home/hero'], theme: 'light' }, null)

    expect(response.status).toBe(401)
    expect([renders, written]).toEqual([[], []])
  })

  it.each([
    ['no refs', { refs: [], theme: 'light' }],
    ['no sections', { page: 'home', sections: [], theme: 'light' }],
    ['sections of no page', { sections: ['flow'], theme: 'light' }],
    [
      'a theme other than light or dark',
      { refs: ['home/hero'], theme: 'both' },
    ],
    [
      'a per-frame theme other than light or dark',
      { refs: ['home/hero'], theme: 'light', themes: { 'home/hero': 'both' } },
    ],
  ])('refuses usage for %s', async (_case, body) => {
    const { clipboard } = recordingClipboard()
    const { post } = setup(clipboard)

    const response = await post(body)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
  })

  it('refuses clipboard-unsupported with no backend, rendering nothing', async () => {
    const { post, renders } = setup(null)

    const response = await post({ refs: ['home/hero'], theme: 'light' })

    expect(response.status).toBe(501)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'clipboard-unsupported' },
    })
    expect(renders).toEqual([])
  })

  it('answers 404 for an unknown frame, writing nothing', async () => {
    const { clipboard, written } = recordingClipboard()
    const { post } = setup(clipboard)

    const response = await post({
      refs: ['home/hero', 'home/missing'],
      theme: 'light',
    })

    expect(response.status).toBe(404)
    expect(written).toEqual([])
  })
})
