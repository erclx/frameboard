import { describe, expect, it, vi } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import { frameOf } from '@/test/board'
import { COPY_TAGS } from '@/test/frame-bridge'

import { writeElement } from '../inspector/element/write'
import { createModeStore } from '../mode'
import { placeElement } from '../place/write'
import { ANSWERED, HERO as SHOWN, mount, server } from '../place/write-harness'
import { createSelectionStore, select, selectElement } from '../selection'
import { mainSurfaceUrl, placeCopy, writePart } from './calls'

const HERO = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})

describe('placeCopy', () => {
  it('places a copy at the center of the selected frame’s part in view', async () => {
    const selection = createSelectionStore()
    select(selection, 'studio/home', [HERO.ref])
    const place = vi.fn(async () => null)

    await placeCopy('fb-button', {
      selection,
      place,
      inView: () => ({
        frame: HERO,
        part: { x: 100, y: 50, width: 200, height: 100 },
      }),
      notify: () => {},
    })

    expect(place).toHaveBeenCalledWith(
      document,
      'studio/home',
      [HERO],
      { x: 200, y: 100 },
      'component',
      { component: 'fb-button' },
    )
  })

  it('places nothing and says why while no frame is selected', async () => {
    const place = vi.fn(async () => null)
    const notify = vi.fn()

    await placeCopy('fb-button', {
      selection: createSelectionStore(),
      place,
      inView: () => null,
      notify,
    })

    expect(place).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledOnce()
  })

  it('places nothing while the selected frame is out of view', async () => {
    const selection = createSelectionStore()
    select(selection, 'studio/home', [HERO.ref])
    const place = vi.fn(async () => null)

    await placeCopy('fb-button', {
      selection,
      place,
      inView: () => null,
      notify: () => {},
    })

    expect(place).not.toHaveBeenCalled()
  })
})

describe('where a copy from Assets lands', () => {
  /** Places a copy in a 400 by 300 frame showing `body`, at a canvas zoom, answering what it sends. */
  async function placedIn(body: string, zoom = 1) {
    await mount(`${body}${COPY_TAGS}`)
    const selection = createSelectionStore()
    select(selection, 'studio/home', [SHOWN.ref])
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: SHOWN.ref, index: 3, hash: ANSWERED },
    })
    await placeCopy('fb-card', {
      selection,
      inView: () => ({ frame: SHOWN, part: SHOWN.box }),
      place: (container, page, frames, at, kind, deps) =>
        placeElement(container, page, frames, at, kind, {
          ...deps,
          selection,
          mode: createModeStore(1280),
          live: createLiveStore(),
          zoom: () => zoom,
          send,
        }),
    })
    return sent[0]
  }

  const FIRST =
    '<fb-card style="position:absolute;left:160px;top:130px;display:block"></fb-card>'

  it('takes the middle of a plain frame, out of the flow', async () => {
    expect(await placedIn('')).toMatchObject({
      parent: 2,
      before: null,
      at: { left: 160, top: 130, orFlow: true },
    })
  })

  it.each([
    ['100%', 1, { left: 176, top: 146 }],
    ['50%', 0.5, { left: 192, top: 162 }],
  ])(
    'lands a second copy 16 screen pixels past the first at %s',
    async (_case, zoom, at) => {
      expect(await placedIn(FIRST, zoom)).toMatchObject({ parent: 2, at })
    },
  )

  it('joins the flow of a flex frame', async () => {
    const sent = await placedIn(
      '<style data-frameboard>body{display:flex}</style>',
    )

    expect(sent).toMatchObject({ parent: 2 })
    expect(sent).not.toHaveProperty('at')
  })
})

describe('writePart', () => {
  const COPY = { frame: HERO.ref, index: 5, hash: 'a'.repeat(64) }
  const RED = { kind: 'style', property: 'color', value: 'red' } as const

  /** A server answering each write with the element one index on, as a new `<style>` ahead of it leaves it. */
  function shifting() {
    const sent: { url: string; body: Record<string, unknown> }[] = []
    const send: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body))
      sent.push({ url: String(url), body })
      return Response.json({
        ok: true,
        data: { ref: HERO.ref, index: body.index + 1, hash: 'b'.repeat(64) },
      })
    }
    return { sent, send }
  }

  it('sends the part and carries the selected copy to where it moved', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', COPY)
    const { sent, send } = shifting()

    const written = await writePart('studio/home', COPY, 'label', RED, {
      selection,
      send,
    })

    expect(written).toBe(true)
    expect(sent).toEqual([
      {
        url: '/api/components/part',
        body: {
          ref: HERO.ref,
          index: 5,
          hash: 'a'.repeat(64),
          part: 'label',
          change: RED,
        },
      },
    ])
    expect(selection.getState().element).toEqual({
      frame: HERO.ref,
      index: 6,
      hash: 'b'.repeat(64),
    })
  })

  it('sends a second write of the copy to where the first moved it', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', COPY)
    const { sent, send } = shifting()

    await Promise.all([
      writePart('studio/home', COPY, 'label', RED, { selection, send }),
      writePart('studio/home', COPY, 'icon', RED, { selection, send }),
    ])

    expect(sent[1]?.body).toMatchObject({ index: 6, hash: 'b'.repeat(64) })
  })

  it('leaves another element’s write behind it on the bytes it read, for the server to find', async () => {
    const selection = createSelectionStore()
    const { sent, send } = shifting()

    await Promise.all([
      writePart('studio/home', COPY, 'label', RED, { selection, send }),
      writeElement('studio/home', { ...COPY, index: 7 }, RED, {
        selection,
        send,
      }),
    ])

    expect(sent[1]?.body).toMatchObject({ index: 7, hash: 'a'.repeat(64) })
  })
})

describe('mainSurfaceUrl', () => {
  it('asks the frame port for the main as its surface, encoding the project', () => {
    expect(
      mainSurfaceUrl('http://localhost:4000', 'my site', 'fb-chip', 'dark', 3),
    ).toBe(
      'http://localhost:4000/frames/my%20site/assets/components/fb-chip.html?main=1&theme=dark&v=3',
    )
  })

  it('answers null until the frame origin settles', () => {
    expect(mainSurfaceUrl(null, 'site', 'fb-chip', 'light')).toBeNull()
  })
})
