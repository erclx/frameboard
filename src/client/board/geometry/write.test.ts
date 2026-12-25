import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  createLiveStore,
  liveStore,
  receiveBoard,
  receiveClaims,
} from '@/client/live/store'
import { boardOf, frameOf, pageOf } from '@/test/board'

import { dropWaiting } from '../claims/waiting'
import { endPreview, previewOf, setPreview } from '../preview/store'
import {
  dropPending,
  dropPendingSections,
  followPending,
  holdBoxes,
  withDrawn,
  withPending,
  withPendingSections,
  writeBoxes,
} from './write'

const HERO = frameOf('hero', { box: { x: 0, y: 0, width: 390, height: 844 } })
const MOVED = { x: 40, y: 0, width: 390, height: 844 }

function answering(status: number, body: unknown): typeof fetch {
  return async () => Response.json(body, { status })
}

function drawnBox() {
  return withPending([HERO])[0]?.box
}

describe('writeBoxes', () => {
  let stop = () => {}

  beforeEach(() => {
    liveStore.setState({ canWrite: true })
  })

  afterEach(() => {
    stop()
  })

  it('posts frame names with the boxes the edit started from', async () => {
    let body: unknown = null
    const send: typeof fetch = async (_path, init) => {
      body = JSON.parse(String(init?.body))
      return Response.json({ ok: true, data: { frames: [] } })
    }

    await writeBoxes(
      'studio/home',
      { [HERO.ref]: MOVED },
      { [HERO.ref]: HERO.box },
      send,
    )

    expect(body).toEqual({
      page: 'studio/home',
      boxes: { hero: MOVED },
      expected: { hero: HERO.box },
    })
  })

  it('posts a section box beside its frames in the one write', async () => {
    let body: unknown = null
    const send: typeof fetch = async (_path, init) => {
      body = JSON.parse(String(init?.body))
      return Response.json({ ok: true, data: { frames: [] } })
    }
    const flow = { x: 0, y: 0, width: 800, height: 900 }

    await writeBoxes(
      'studio/home',
      { [HERO.ref]: MOVED },
      { [HERO.ref]: HERO.box },
      send,
      {
        boxes: { flow: { ...flow, x: 40 } },
        expected: { flow },
      },
    )

    expect(body).toEqual({
      page: 'studio/home',
      boxes: { hero: MOVED },
      expected: { hero: HERO.box },
      sections: { flow: { ...flow, x: 40 } },
      expectedSections: { flow },
    })
  })

  it('posts a section resize that carries no frame', async () => {
    let sent = 0
    const send: typeof fetch = async () => {
      sent += 1
      return Response.json({ ok: true, data: { frames: [] } })
    }
    const flow = { x: 0, y: 0, width: 800, height: 900 }

    await writeBoxes('studio/home', {}, {}, send, {
      boxes: { flow: { ...flow, width: 900 } },
      expected: { flow },
    })

    expect(sent).toBe(1)
  })

  it('holds the new box after the write lands, until a board carries it', async () => {
    const live = createLiveStore()
    stop = followPending(live)

    await writeBoxes(
      'studio/home',
      { [HERO.ref]: MOVED },
      { [HERO.ref]: HERO.box },
      answering(200, { ok: true, data: { frames: [] } }),
    )
    const held = drawnBox()
    receiveBoard(live, boardOf(pageOf([{ ...HERO, box: MOVED }])))

    expect(held).toEqual(MOVED)
    expect(withPending([HERO])[0]).toBe(HERO)
  })

  it('keeps the new box through a board that still carries the old one', async () => {
    const live = createLiveStore()
    stop = followPending(live)
    let release = () => {}
    const send: typeof fetch = () =>
      new Promise((resolve) => {
        release = () =>
          resolve(Response.json({ ok: true, data: { frames: [] } }))
      })

    const written = writeBoxes(
      'studio/home',
      { [HERO.ref]: MOVED },
      { [HERO.ref]: HERO.box },
      send,
    )
    receiveBoard(live, boardOf(pageOf([HERO])))

    expect(drawnBox()).toEqual(MOVED)
    release()
    await written
    receiveBoard(live, boardOf(pageOf([{ ...HERO, box: MOVED }])))
  })

  it('drops the new box when the server refuses it', async () => {
    const landed = await writeBoxes(
      'studio/home',
      { [HERO.ref]: MOVED },
      { [HERO.ref]: HERO.box },
      answering(409, {
        ok: false,
        error: { code: 'stale-layout', message: 'Moved since.' },
      }),
    )

    expect(landed).toBe(false)
    expect(drawnBox()).toEqual(HERO.box)
  })

  describe("a section's box", () => {
    const FLOW = {
      name: 'flow',
      box: { x: 0, y: 0, width: 800, height: 900 },
      order: 0,
      tone: null,
      frames: [],
    }
    const to = { ...FLOW.box, x: 40 }
    const drawnSection = (page = 'studio/home') =>
      withPendingSections(page, [FLOW])[0]?.box
    const moving = (send: typeof fetch) =>
      writeBoxes('studio/home', {}, {}, send, {
        boxes: { flow: to },
        expected: { flow: FLOW.box },
      })

    afterEach(() => {
      dropPendingSections()
    })

    it('holds after the write lands, until a board carries it', async () => {
      const live = createLiveStore()
      stop = followPending(live)
      await moving(answering(200, { ok: true, data: { frames: [] } }))
      const held = drawnSection()

      receiveBoard(
        live,
        boardOf({ ...pageOf([]), sections: [{ ...FLOW, box: to }] }),
      )

      expect([held, drawnSection()]).toEqual([to, FLOW.box])
    })

    it('holds on its own page alone', async () => {
      await moving(answering(200, { ok: true, data: { frames: [] } }))

      expect(drawnSection('studio/docs')).toEqual(FLOW.box)
    })

    it('goes back when the server refuses it', async () => {
      await moving(
        answering(409, {
          ok: false,
          error: { code: 'stale-layout', message: 'Moved since.' },
        }),
      )

      expect(drawnSection()).toEqual(FLOW.box)
    })

    it('goes back when an undo rewrites it', () => {
      holdBoxes({}, { page: 'studio/home', boxes: { flow: to } })
      const held = drawnSection()

      dropPendingSections()

      expect([held, drawnSection()]).toEqual([to, FLOW.box])
    })
  })

  describe('on a frame another session holds', () => {
    const RESIZED = { x: 40, y: 0, width: 500, height: 844 }
    let bodies: unknown[]
    const send: typeof fetch = async (_path, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true, data: { frames: [] } })
    }

    beforeEach(() => {
      bodies = []
      liveStore.setState({ connected: true })
      receiveClaims(liveStore, [
        {
          frame: HERO.ref,
          session: 'sess-a',
          agent: 'claude',
          tag: 'claude · visual-style',
          claimedAt: '2026-10-19T10:00:00.000Z',
          expiresAt: '2099-10-19T10:05:00.000Z',
        },
      ])
    })

    afterEach(() => {
      dropWaiting()
      receiveClaims(liveStore, [])
    })

    it('keeps the new box on screen and sends nothing while the claim holds', async () => {
      const written = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
      )
      await Promise.resolve()

      expect(drawnBox()).toEqual(MOVED)
      expect(bodies).toEqual([])
      dropWaiting()
      await written
    })

    it('sends once the claim drops, with the box the edit started from', async () => {
      const written = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
      )

      receiveClaims(liveStore, [])

      expect(await written).toBe(true)
      expect(bodies).toEqual([
        {
          page: 'studio/home',
          boxes: { hero: MOVED },
          expected: { hero: HERO.box },
        },
      ])
    })

    it('sends only the newer of two waiting edits, with the older one’s starting box', async () => {
      const older = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
      )
      // The resize starts from the move's box, which only the board draws.
      const newer = writeBoxes(
        'studio/home',
        { [HERO.ref]: RESIZED },
        { [HERO.ref]: MOVED },
        send,
      )

      expect(await older).toBe(false)
      receiveClaims(liveStore, [])
      expect(await newer).toBe(true)
      expect(bodies).toEqual([
        {
          page: 'studio/home',
          boxes: { hero: RESIZED },
          expected: { hero: HERO.box },
        },
      ])
    })

    it('carries a waiting arrange’s other frame into a newer nudge of one of them', async () => {
      const ABOUT = 'studio/home/about'
      const aboutBox = { x: 1520, y: 0, width: 390, height: 844 }
      const aboutArranged = { ...aboutBox, y: 56 }
      const older = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED, [ABOUT]: aboutArranged },
        { [HERO.ref]: HERO.box, [ABOUT]: aboutBox },
        send,
      )
      // The nudge starts from the arranged box the board draws for the about frame.
      const newer = writeBoxes(
        'studio/home',
        { [ABOUT]: { ...aboutArranged, x: 1530 } },
        { [ABOUT]: aboutArranged },
        send,
      )

      expect(await older).toBe(false)
      receiveClaims(liveStore, [])
      expect(await newer).toBe(true)
      expect(bodies).toEqual([
        {
          page: 'studio/home',
          boxes: { about: { ...aboutArranged, x: 1530 }, hero: MOVED },
          expected: { about: aboutBox, hero: HERO.box },
        },
      ])
    })

    it('carries a waiting section move’s box into a newer edit of one of its frames', async () => {
      const flow = { x: -40, y: -200, width: 900, height: 1200 }
      const flowMoved = { ...flow, x: 0 }
      const older = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
        { boxes: { flow: flowMoved }, expected: { flow } },
      )
      // The nudge starts from the moved box the board draws for hero.
      const newer = writeBoxes(
        'studio/home',
        { [HERO.ref]: { ...MOVED, x: 50 } },
        { [HERO.ref]: MOVED },
        send,
      )

      expect(await older).toBe(false)
      receiveClaims(liveStore, [])
      expect(await newer).toBe(true)
      expect(bodies).toEqual([
        {
          page: 'studio/home',
          boxes: { hero: { ...MOVED, x: 50 } },
          expected: { hero: HERO.box },
          sections: { flow: flowMoved },
          expectedSections: { flow },
        },
      ])
    })

    it('sends a newer move of a waiting section with the box the first started from', async () => {
      const flow = { x: -40, y: -200, width: 900, height: 1200 }
      const older = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
        { boxes: { flow: { ...flow, x: 0 } }, expected: { flow } },
      )
      // The nudge starts from the moved boxes the board draws for both.
      const newer = writeBoxes(
        'studio/home',
        { [HERO.ref]: { ...MOVED, x: 50 } },
        { [HERO.ref]: MOVED },
        send,
        {
          boxes: { flow: { ...flow, x: 10 } },
          expected: { flow: { ...flow, x: 0 } },
        },
      )

      receiveClaims(liveStore, [])
      expect([await older, await newer]).toEqual([false, true])
      expect(bodies).toMatchObject([
        {
          sections: { flow: { ...flow, x: 10 } },
          expectedSections: { flow },
        },
      ])
    })

    it('takes a waiting section move into a resize of that section, which names no frame', async () => {
      const flow = { x: -40, y: -200, width: 900, height: 1200 }
      const flowMoved = { ...flow, x: 0 }
      const older = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
        { boxes: { flow: flowMoved }, expected: { flow } },
      )
      // The corner drag starts from the moved box the board draws.
      const newer = writeBoxes('studio/home', {}, {}, send, {
        boxes: { flow: { ...flowMoved, width: 1000 } },
        expected: { flow: flowMoved },
      })
      const waited = bodies.length

      receiveClaims(liveStore, [])

      expect([waited, await older, await newer]).toEqual([0, false, true])
      expect(bodies).toEqual([
        {
          page: 'studio/home',
          boxes: { hero: MOVED },
          expected: { hero: HERO.box },
          sections: { flow: { ...flowMoved, width: 1000 } },
          expectedSections: { flow },
        },
      ])
    })

    it('leaves a waiting move of the same-named section on another page alone', async () => {
      const flow = { x: -40, y: -200, width: 900, height: 1200 }
      const waiting = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
        { boxes: { flow: { ...flow, x: 0 } }, expected: { flow } },
      )

      await writeBoxes('studio/docs', {}, {}, send, {
        boxes: { flow: { ...flow, width: 1000 } },
        expected: { flow },
      })

      expect(bodies).toEqual([
        {
          page: 'studio/docs',
          boxes: {},
          expected: {},
          sections: { flow: { ...flow, width: 1000 } },
          expectedSections: { flow },
        },
      ])
      dropWaiting()
      await waiting
    })

    it('drops the new box and sends nothing when the wait is cancelled', async () => {
      const written = writeBoxes(
        'studio/home',
        { [HERO.ref]: MOVED },
        { [HERO.ref]: HERO.box },
        send,
      )

      dropWaiting()

      expect(await written).toBe(false)
      expect(drawnBox()).toEqual(HERO.box)
      expect(bodies).toEqual([])
    })
  })
})

describe('a previewed frame', () => {
  afterEach(() => {
    endPreview([HERO.ref])
  })

  it('hands a write its stored box, never the previewed width', () => {
    setPreview([HERO.ref], 1440)

    expect(withPending([HERO])[0]?.box).toEqual(HERO.box)
    expect(withDrawn([HERO])[0]?.box).toEqual({ ...HERO.box, width: 1440 })
  })

  it('leaves its preview when a write of its box goes out', async () => {
    liveStore.setState({ canWrite: true })
    setPreview([HERO.ref], 1440)

    await writeBoxes(
      'studio/home',
      { [HERO.ref]: MOVED },
      { [HERO.ref]: HERO.box },
      answering(200, { ok: true, data: { frames: [] } }),
    )

    expect(previewOf(HERO.ref)).toBeUndefined()
  })

  it('leaves its preview when a nudge holds its box', () => {
    setPreview([HERO.ref], 1440)

    holdBoxes({ [HERO.ref]: MOVED })
    dropPending([HERO.ref])

    expect(previewOf(HERO.ref)).toBeUndefined()
  })
})
