import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { RenderFilmstrip } from '@/server/capture/images'
import type { RenderFrame } from '@/server/capture/render'
import type { RenderSection } from '@/server/capture/section-image'
import { contentHash } from '@/server/edit/address'
import { FrameboardError } from '@/shared/errors'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { pngRoutes, sectionPngRoutes } from './png'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

describe('GET /api/frames/png', () => {
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  function get(
    query: string,
    render: RenderFrame,
    filmstrip: RenderFilmstrip = async () => {
      throw new Error('No filmstrip was asked for.')
    },
  ) {
    board = writeBoard({ 'studio/home/hero.html': '<p>Hello</p>' })
    return pngRoutes(board.root, render, filmstrip).request(
      `/api/frames/png?${query}`,
    )
  }

  it('answers the rendered bytes as image/png', async () => {
    const asked: string[] = []
    const response = await get(
      'ref=home/hero&theme=dark',
      async (frame, theme) => {
        asked.push(
          `${frame.ref} ${theme} ${frame.box.width}x${frame.box.height}`,
        )
        return PNG
      },
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG)
    expect(asked).toEqual(['studio/home/hero dark 1440x900'])
  })

  describe('device', () => {
    function getPhone(query: string, render: RenderFrame) {
      board = writeBoard({
        'studio/home/hero.html': '<p>Hello</p>',
        'studio/home/layout.json': JSON.stringify({
          version: 1,
          frames: {
            hero: {
              x: 0,
              y: 0,
              width: 402,
              height: 874,
              order: 0,
              device: 'phone',
            },
          },
        }),
      })
      return pngRoutes(board.root, render, async () => PNG).request(
        `/api/frames/png?${query}`,
      )
    }

    it('renders a frame in its device when asked', async () => {
      const asked: unknown[] = []

      await getPhone('ref=home/hero&theme=light&device=1', async (frame) => {
        asked.push(frame.device)
        return PNG
      })

      expect(asked).toEqual(['phone'])
    })

    it('renders a desktop-wide frame shown with its device in a laptop', async () => {
      board = writeBoard({
        'studio/home/hero.html': '<p>Hello</p>',
        'studio/home/layout.json': JSON.stringify({
          version: 1,
          frames: {
            hero: {
              x: 0,
              y: 0,
              width: 1440,
              height: 900,
              order: 0,
              showDevice: true,
            },
          },
        }),
      })
      const asked: unknown[] = []

      await pngRoutes(
        board.root,
        async (frame) => {
          asked.push(frame.device)
          return PNG
        },
        async () => PNG,
      ).request('/api/frames/png?ref=home/hero&theme=light&device=1')

      expect(asked).toEqual(['laptop'])
    })

    it('renders the bare frame when not asked', async () => {
      const asked: unknown[] = []

      await getPhone('ref=home/hero&theme=light', async (frame) => {
        asked.push(frame.device)
        return PNG
      })

      expect(asked).toEqual([undefined])
    })

    it('renders a frame holding no device bare when asked', async () => {
      const asked: unknown[] = []

      await get('ref=home/hero&theme=light&device=1', async (frame) => {
        asked.push(frame.device)
        return PNG
      })

      expect(asked).toEqual([undefined])
    })

    it('refuses device=1 beside a filmstrip as usage', async () => {
      const response = await getPhone(
        'ref=home/hero&theme=light&device=1&filmstrip=3',
        async () => PNG,
      )

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
    })

    it.each(['true', '0', ''])('refuses device=%s as usage', async (value) => {
      const response = await getPhone(
        `ref=home/hero&theme=light&device=${value}`,
        async () => PNG,
      )

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
    })
  })

  it('answers 404 with the envelope for an unknown frame', async () => {
    const response = await get('ref=home/missing&theme=light', async () => PNG)

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'frame-not-found' },
    })
  })

  it('answers 422 for a frame missing a font', async () => {
    const response = await get('ref=home/hero&theme=light', async () => {
      throw new FrameboardError('font-missing', 'No Brand.', {
        family: 'Brand',
      })
    })

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      error: { code: 'font-missing', details: { family: 'Brand' } },
    })
  })

  it('answers 422 for a frame whose image did not load', async () => {
    const response = await get('ref=home/hero&theme=light', async () => {
      throw new FrameboardError('image-missing', 'No photo.', {
        ref: 'home/hero',
        src: 'assets/photo.webp',
        element: 3,
      })
    })

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      error: {
        code: 'image-missing',
        details: { src: 'assets/photo.webp', element: 3 },
      },
    })
  })

  it('answers 503 when no browser launches', async () => {
    const response = await get('ref=home/hero&theme=light', async () => {
      throw new FrameboardError('browser-not-found', 'No browser.')
    })

    expect(response.status).toBe(503)
  })

  it('answers 400 for a theme other than light or dark', async () => {
    const response = await get('ref=home/hero&theme=both', async () => PNG)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
  })
  it('passes the scale asked for to the render', async () => {
    const scales: (number | undefined)[] = []
    const response = await get(
      'ref=home/hero&theme=light&scale=3',
      async (_frame, _theme, scale) => {
        scales.push(scale)
        return PNG
      },
    )

    expect(response.status).toBe(200)
    expect(scales).toEqual([3])
  })

  it('renders at 2x when no scale is asked for', async () => {
    const scales: (number | undefined)[] = []
    await get('ref=home/hero&theme=light', async (_frame, _theme, scale) => {
      scales.push(scale)
      return PNG
    })

    expect(scales).toEqual([2])
  })

  it.each(['0', '4', '1.5', '2x', 'x', ''])(
    'answers 400 usage for a scale of %j',
    async (scale) => {
      const response = await get(
        `ref=home/hero&theme=light&scale=${scale}`,
        async () => PNG,
      )

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
    },
  )

  it('answers 422 for a frame too large at its scale', async () => {
    const response = await get(
      'ref=home/hero&theme=light&scale=3',
      async () => {
        throw new FrameboardError('capture-too-large', 'Too large.')
      },
    )

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      error: { code: 'capture-too-large' },
    })
  })

  describe('with an element', () => {
    // The SHA-256 of `<p>Hello</p>`, the hero frame `get` writes.
    const HASH = contentHash('<p>Hello</p>')

    it('renders the element the index names when the hash matches the file', async () => {
      const asked: unknown[] = []
      const response = await get(
        `ref=home/hero&theme=light&element=3&hash=${HASH}`,
        async (frame) => {
          asked.push(frame.element)
          return PNG
        },
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/png')
      expect(asked).toEqual([3])
    })

    it('passes no element when none is asked for', async () => {
      const asked: unknown[] = []

      await get('ref=home/hero&theme=light', async (frame) => {
        asked.push('element' in frame)
        return PNG
      })

      expect(asked).toEqual([false])
    })

    it('answers 409 stale-address for a hash the file no longer has, rendering nothing', async () => {
      let rendered = false
      const response = await get(
        `ref=home/hero&theme=light&element=3&hash=${contentHash('<p>Old</p>')}`,
        async () => {
          rendered = true
          return PNG
        },
      )

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'stale-address' },
      })
      expect(rendered).toBe(false)
    })

    it('answers 409 stale-address for a file that changed during the render', async () => {
      const response = await get(
        `ref=home/hero&theme=light&element=3&hash=${HASH}`,
        async () => {
          writeFileSync(join(board.root, 'studio/home/hero.html'), '<p>New</p>')
          return PNG
        },
      )

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        error: { code: 'stale-address' },
      })
    })

    it('answers 422 invalid-address for an element the render cannot shoot', async () => {
      const response = await get(
        `ref=home/hero&theme=light&element=9&hash=${HASH}`,
        async () => {
          throw new FrameboardError('invalid-address', 'No element 9.', {
            index: 9,
          })
        },
      )

      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({
        error: { code: 'invalid-address', details: { index: 9 } },
      })
    })

    it.each([
      ['an element with no hash', 'element=3'],
      ['a hash with no element', `hash=${HASH}`],
      ['an element beside a filmstrip', `element=3&hash=${HASH}&filmstrip=3`],
      ['an element beside a device', `element=3&hash=${HASH}&device=1`],
      ['a negative index', `element=-1&hash=${HASH}`],
      ['a fractional index', `element=1.5&hash=${HASH}`],
      ['an empty index', `element=&hash=${HASH}`],
      ['an empty hash', 'element=3&hash='],
    ])('answers 400 usage for %s', async (_case, query) => {
      const response = await get(
        `ref=home/hero&theme=light&${query}`,
        async () => PNG,
        async () => PNG,
      )

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
    })

    it('names the three forms in the usage message', async () => {
      const response = await get(
        `ref=home/hero&theme=light&element=3&hash=${HASH}&device=1`,
        async () => PNG,
      )

      const { error } = await response.json()
      expect(error.message).toContain('&filmstrip=<n>')
      expect(error.message).toContain('&device=1')
      expect(error.message).toContain('&element=<index>&hash=<hash>')
    })
  })

  describe('with a filmstrip', () => {
    const still: RenderFrame = async () => {
      throw new Error('A filmstrip never renders the frame at rest.')
    }

    it('answers the strip the filmstrip renderer drew, at the count and scale asked', async () => {
      const asked: string[] = []
      const response = await get(
        'ref=home/hero&theme=dark&scale=1&filmstrip=5',
        still,
        async (frame, theme, scale, count) => {
          asked.push(`${frame.ref} ${theme} ${scale}x ${count}`)
          return PNG
        },
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/png')
      expect(asked).toEqual(['studio/home/hero dark 1x 5'])
    })

    it.each(['1', '0', '2.5', '-3', 'five', ''])(
      'answers 400 usage for a count of %j',
      async (count) => {
        const response = await get(
          `ref=home/hero&theme=light&filmstrip=${count}`,
          still,
        )

        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({
          error: { code: 'usage' },
        })
      },
    )

    it('answers 422 motion-missing for a still frame', async () => {
      const response = await get(
        'ref=home/hero&theme=light&filmstrip=3',
        still,
        async () => {
          throw new FrameboardError('motion-missing', 'Nothing moves.')
        },
      )

      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({
        error: { code: 'motion-missing' },
      })
    })

    it('answers 422 motion-unbounded for a frame that never ends', async () => {
      const response = await get(
        'ref=home/hero&theme=light&filmstrip=3',
        still,
        async () => {
          throw new FrameboardError('motion-unbounded', 'It spins forever.')
        },
      )

      expect(response.status).toBe(422)
    })
  })
})

describe('GET /api/sections/png', () => {
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  const frame = (x: number, more: object = {}) => ({
    x,
    y: 0,
    width: 400,
    height: 300,
    order: 0,
    ...more,
  })

  function get(query: string, render: RenderSection = async () => PNG) {
    board = writeBoard({
      'studio/home/hero.html': '<p>Hello</p>',
      'studio/home/about.html': '<p>About</p>',
      'studio/home/secret.html': '<p>Hidden</p>',
      'studio/home/layout.json': JSON.stringify({
        version: 1,
        frames: {
          hero: frame(0),
          about: frame(500),
          secret: frame(2000, { hidden: true }),
        },
        sections: {
          flow: { x: 0, y: 0, width: 1000, height: 400, order: 0 },
          kept: { x: 2000, y: 0, width: 500, height: 400, order: 1 },
        },
      }),
    })
    return sectionPngRoutes(board.root, render).request(
      `/api/sections/png?${query}`,
    )
  }

  it('answers the section rendered with its frames and the flipped ones', async () => {
    const asked: unknown[] = []
    const response = await get(
      'page=studio/home&section=flow&theme=dark&flipped=studio/home/hero&flipped=studio/home/about',
      async ({ page, section, frames }, theme, flipped) => {
        asked.push(page.ref, section.name, frames.length, theme, [...flipped])
        return PNG
      },
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG)
    expect(asked).toEqual([
      'studio/home',
      'flow',
      2,
      'dark',
      ['studio/home/hero', 'studio/home/about'],
    ])
  })

  it.each([
    { query: 'page=home&section=gone&theme=light', code: 'section-not-found' },
    { query: 'page=gone&section=flow&theme=light', code: 'page-not-found' },
    { query: 'page=home&section=kept&theme=light', code: 'frame-not-found' },
  ])('answers 404 $code for $query', async ({ query, code }) => {
    const response = await get(query)

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ ok: false, error: { code } })
  })

  it.each([
    'section=flow&theme=light',
    'page=home&theme=light',
    'page=home&section=flow&theme=both',
  ])('answers 400 usage for %s', async (query) => {
    const response = await get(query)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
  })

  it('answers 422 for a section too large at 1x', async () => {
    const response = await get(
      'page=home&section=flow&theme=light',
      async () => {
        throw new FrameboardError('capture-too-large', 'Too large.')
      },
    )

    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      error: { code: 'capture-too-large', message: 'Too large.' },
    })
  })
})
