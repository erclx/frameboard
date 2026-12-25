import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  clipboardBackend,
  copyFrameImage,
  copyFramesToClipboard,
  copySectionImage,
  copySectionsToClipboard,
  copyStitchedImage,
  readClipboardBackend,
  stitchLayout,
} from './copy-image'

describe('copyFrameImage', () => {
  it('starts the clipboard write before the image arrives, inside the key press', () => {
    const items: ClipboardItem[][] = []
    const clipboard = {
      write: async (data: ClipboardItem[]) => {
        items.push(data)
        // No board serves the image here, so the pending value refuses.
        await data[0]?.getType('image/png').catch(() => null)
      },
    }

    void copyFrameImage('studio/home/hero', 'dark', clipboard)

    expect(items).toHaveLength(1)
    expect(items[0]?.[0]?.types).toEqual(['image/png'])
  })
})

describe('copySectionImage', () => {
  const FLOW = {
    page: 'studio/home',
    name: 'flow',
    flipped: ['studio/home/hero', 'studio/home/about'],
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** A clipboard reading each item as the browser does, and rewording a failed one. */
  const clipboard = {
    write: async (data: ClipboardItem[]) => {
      await data[0]?.getType('image/png').catch(() => {
        throw new Error('The clipboard failed.')
      })
    },
  }

  it('starts the clipboard write before the image arrives, inside the key press', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    const items: ClipboardItem[][] = []

    void copySectionImage(FLOW, 'dark', {
      write: async (data) => void items.push(data),
    })

    expect(items[0]?.[0]?.types).toEqual(['image/png'])
  })

  it('asks for the section in its theme, naming each flipped frame', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (path: string) => {
      asked.push(path)
      return new Response(new Blob(['png'], { type: 'image/png' }))
    })

    await copySectionImage(FLOW, 'dark', clipboard)

    const { pathname, searchParams } = new URL(asked[0] ?? '', 'http://board')
    expect([pathname, [...searchParams]]).toEqual([
      '/api/sections/png',
      [
        ['page', 'studio/home'],
        ['section', 'flow'],
        ['theme', 'dark'],
        ['flipped', 'studio/home/hero'],
        ['flipped', 'studio/home/about'],
      ],
    ])
  })

  it("rejects with the server's refusal over the clipboard's", async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json(
        {
          ok: false,
          error: { code: 'capture-too-large', message: 'Too wide.' },
        },
        { status: 422 },
      ),
    )

    await expect(copySectionImage(FLOW, 'dark', clipboard)).rejects.toThrow(
      'Too wide.',
    )
  })
})

describe('stitchLayout', () => {
  it('lays the frames out at 2x from the top-left frame, keeping their gaps', () => {
    const layout = stitchLayout([
      { x: 100, y: 50, width: 375, height: 812 },
      { x: 515, y: 50, width: 375, height: 600 },
      { x: 100, y: 902, width: 790, height: 100 },
    ])

    expect(layout).toEqual({
      width: 1580,
      height: 1904,
      places: [
        { x: 0, y: 0, width: 750, height: 1624 },
        { x: 830, y: 0, width: 750, height: 1200 },
        { x: 0, y: 1704, width: 1580, height: 200 },
      ],
    })
  })

  it('scales down so the wider side fits a canvas', () => {
    const layout = stitchLayout([
      { x: 0, y: 0, width: 16384, height: 100 },
      { x: 16384, y: 0, width: 16384, height: 100 },
    ])

    expect(layout).toEqual({
      width: 16384,
      height: 50,
      places: [
        { x: 0, y: 0, width: 8192, height: 50 },
        { x: 8192, y: 0, width: 8192, height: 50 },
      ],
    })
  })
})

describe('copySectionsToClipboard', () => {
  it('posts the page, its sections, and the frames shown in another theme', async () => {
    const sent: unknown[] = []
    const send = (async (path: string, init?: RequestInit) => {
      sent.push([path, JSON.parse(String(init?.body))])
      return Response.json({ ok: true, data: { copied: 2, backend: 'wsl' } })
    }) as typeof fetch

    await copySectionsToClipboard(
      'studio/home',
      ['flow', 'signup'],
      'light',
      { 'studio/home/about': 'dark' },
      send,
    )

    expect(sent).toEqual([
      [
        '/api/frames/clipboard',
        {
          page: 'studio/home',
          sections: ['flow', 'signup'],
          theme: 'light',
          themes: { 'studio/home/about': 'dark' },
        },
      ],
    ])
  })
})

describe('copyFramesToClipboard', () => {
  it('posts the refs and theme to the clipboard route and resolves its data', async () => {
    const sent: { path: string; body: unknown }[] = []
    const send = (async (path: string, init?: RequestInit) => {
      sent.push({ path, body: JSON.parse(String(init?.body)) })
      return Response.json({ ok: true, data: { copied: 2, backend: 'wsl' } })
    }) as typeof fetch

    const copied = await copyFramesToClipboard(
      ['studio/home/hero', 'studio/home/about'],
      'light',
      {},
      send,
    )

    expect(sent).toEqual([
      {
        path: '/api/frames/clipboard',
        body: {
          refs: ['studio/home/hero', 'studio/home/about'],
          theme: 'light',
        },
      },
    ])
    expect(copied).toEqual({ copied: 2, backend: 'wsl' })
  })

  it('posts the per-frame themes beside the board theme', async () => {
    const sent: unknown[] = []
    const send = (async (_path: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true, data: { copied: 2, backend: 'wsl' } })
    }) as typeof fetch

    await copyFramesToClipboard(
      ['studio/home/hero', 'studio/home/about'],
      'light',
      { 'studio/home/about': 'dark' },
      send,
    )

    expect(sent).toEqual([
      {
        refs: ['studio/home/hero', 'studio/home/about'],
        theme: 'light',
        themes: { 'studio/home/about': 'dark' },
      },
    ])
  })

  it('rejects with the refusal the route answers', async () => {
    const send = (async () =>
      Response.json(
        {
          ok: false,
          error: { code: 'clipboard-unsupported', message: 'No backend.' },
        },
        { status: 501 },
      )) as typeof fetch

    await expect(
      copyFramesToClipboard(['studio/home/hero'], 'dark', {}, send),
    ).rejects.toMatchObject({ code: 'clipboard-unsupported' })
  })
})

describe('copyStitchedImage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches each frame in its own theme, falling back to the board theme', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const query = new URL(String(input), location.href).searchParams
      requested.push(`${query.get('ref')} ${query.get('theme')}`)
      return new Response(null, { status: 404 })
    })
    const clipboard = {
      write: async (data: ClipboardItem[]) => {
        // No board serves the images here, so the composition refuses.
        await data[0]?.getType('image/png').catch(() => null)
      },
    }
    const box = { x: 0, y: 0, width: 10, height: 10 }

    await copyStitchedImage(
      [
        { ref: 'studio/home/hero', box },
        { ref: 'studio/home/about', box, theme: 'dark' },
      ],
      'light',
      'white',
      clipboard,
    )

    expect(requested).toEqual([
      'studio/home/hero light',
      'studio/home/about dark',
    ])
  })
})

describe('readClipboardBackend', () => {
  it('asks no health route in a published copy and leaves no backend', async () => {
    const marker = document.createElement('meta')
    marker.name = 'frameboard-static'
    document.head.append(marker)
    const asked: string[] = []
    const send = (async (url: string) => {
      asked.push(url)
      return Response.json({ clipboard: 'wsl' })
    }) as typeof fetch

    await readClipboardBackend(send)

    expect(asked).toEqual([])
    expect(clipboardBackend()).toBeNull()
    marker.remove()
  })
})
