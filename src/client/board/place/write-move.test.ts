import { describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import { COPY_TAGS } from '@/test/frame-bridge'

import { createSelectionStore } from '../selection'
import { moveElement } from './write'
import { ANSWERED, HASH, HERO, mount, server, STACK } from './write-harness'

describe('moveElement', () => {
  /** The first of the column's two divs, as the selection holds it. */
  const FIRST_DIV = { frame: HERO.ref, index: 4, hash: HASH }
  const BY = { x: 30, y: 60 }

  it('sends the element and the gap under the point, then selects it where it landed', async () => {
    const container = await mount(STACK)
    const selection = createSelectionStore()
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    // Past the second div's middle, so the gap is the column's end.
    const moved = await moveElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 70 },
      FIRST_DIV,
      BY,
      { selection, live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 4, parent: 3, before: null },
    ])
    expect(moved).toEqual({ frame: HERO.ref, index: 5, hash: ANSWERED })
    expect(selection.getState().element).toEqual(moved)
  })

  it('sends nothing for the gap the element already sits in', async () => {
    const container = await mount(STACK)
    const { sent, send } = server(200, {})

    // Past the first div's middle, ahead of the second: the gap it closes.
    const moved = await moveElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      FIRST_DIV,
      BY,
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
  })

  it('sends nothing released over bare canvas', async () => {
    const container = await mount(STACK)
    const { sent, send } = server(200, {})

    const moved = await moveElement(
      container,
      'studio/home',
      [HERO],
      { x: 10, y: 10 },
      FIRST_DIV,
      BY,
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
  })

  it('refuses a frame another session holds and sends nothing', async () => {
    const container = await mount(STACK)
    const live = createLiveStore()
    live.setState({
      claims: {
        [HERO.ref]: {
          frame: HERO.ref,
          session: 'sess-a',
          agent: 'claude',
          tag: 'claude · studio',
          claimedAt: '2026-10-15T00:00:00.000Z',
          expiresAt: '2026-10-15T01:00:00.000Z',
        },
      },
    })
    const { sent, send } = server(200, {})
    const told: string[] = []

    const moved = await moveElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 70 },
      FIRST_DIV,
      BY,
      {
        selection: createSelectionStore(),
        live,
        send,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual([
      'claude · studio is editing hero, so nothing was written.',
    ])
  })

  describe('in a plain container', () => {
    /** Main 3 holds a padded card 4 of two rows, 5 and 6. */
    const CARD =
      '<main><section style="position:relative;margin:20px;padding:10px;width:200px"><div style="width:80px;height:40px"></div><div style="height:40px"></div></section></main>'
    const ROW_KEY = { frame: HERO.ref, index: 5, hash: HASH }
    const deps = () => ({
      selection: createSelectionStore(),
      live: createLiveStore(),
    })

    it('places the element where it was dropped in the parent it has, in one request', async () => {
      const container = await mount(CARD)
      const { sent, urls, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 5, hash: ANSWERED, sized: [] },
      })
      const selection = createSelectionStore()

      const moved = await moveElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 100, y: HERO.box.y + 70 },
        ROW_KEY,
        BY,
        { ...deps(), selection, send },
      )

      // Its place in the card's padding box is 10, 10.
      expect(urls).toEqual(['/api/frames/place'])
      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          index: 5,
          spot: { left: 40, top: 70, width: 80, height: 40, pin: true },
        },
      ])
      expect(moved).toEqual({ ...ROW_KEY, hash: ANSWERED })
    })

    it('moves and places a child dropped outside its parent in one request', async () => {
      const container = await mount(CARD)
      const { sent, urls, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 6, hash: ANSWERED },
      })

      await moveElement(
        container,
        'studio/home',
        [HERO],
        // On the body past the card, whose own parent ends with it.
        { x: HERO.box.x + 300, y: HERO.box.y + 250 },
        ROW_KEY,
        { x: 250, y: 200 },
        { ...deps(), send },
      )

      expect(urls).toEqual(['/api/frames/move'])
      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          index: 5,
          parent: 2,
          before: null,
          spot: { left: 280, top: 230, width: 80, height: 40, pin: true },
        },
      ])
    })

    it('joins the gap of a flex container it is dropped in', async () => {
      const container = await mount(
        `${CARD}<footer style="display:flex;height:60px"><div style="width:100px"></div></footer>`,
      )
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 7, hash: ANSWERED },
      })
      const footer = container
        .querySelector('iframe')
        ?.contentDocument?.querySelector('footer')
        ?.getBoundingClientRect()

      await moveElement(
        container,
        'studio/home',
        [HERO],
        {
          x: HERO.box.x + 200,
          y: HERO.box.y + (footer?.top ?? 0) + 10,
        },
        ROW_KEY,
        { x: 100, y: 100 },
        { ...deps(), send },
      )

      expect(sent).toEqual([
        { ref: HERO.ref, hash: HASH, index: 5, parent: 7, before: null },
      ])
    })

    it('reorders one that cannot stand out of the flow, rather than placing it', async () => {
      const container = await mount(
        '<main><div style="display:contents"><p>a</p></div><div style="height:40px"></div></main>',
      )
      const { sent, urls, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 5, hash: ANSWERED },
      })

      await moveElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 100, y: HERO.box.y + 250 },
        { ...ROW_KEY, index: 4 },
        { x: 0, y: 200 },
        { ...deps(), send },
      )

      expect(urls).toEqual(['/api/frames/move'])
      expect(sent).toEqual([
        { ref: HERO.ref, hash: HASH, index: 4, parent: 2, before: null },
      ])
    })

    it('places a component copy where it was dropped, at no size of its own', async () => {
      const container = await mount(`<fb-card></fb-card>${COPY_TAGS}`)
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 3, hash: ANSWERED, sized: [] },
      })

      await moveElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 260, y: HERO.box.y + 260 },
        { ...ROW_KEY, index: 3 },
        { x: 240, y: 240 },
        { ...deps(), send },
      )

      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          index: 3,
          spot: { left: 240, top: 240, pin: true },
        },
      ])
    })

    it.each([
      ['dropped back on its own place', HASH, { x: 0, y: 0 }, []],
      [
        'whose page reloaded to other bytes during the drag',
        'b'.repeat(64),
        { x: 30, y: 60 },
        ['The frame changed during the drag, so nothing was written.'],
      ],
    ])('sends nothing for one %s', async (_case, hash, by, refusals) => {
      const container = await mount(CARD)
      const { sent, send } = server(200, {})
      const told: string[] = []

      const moved = await moveElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 100, y: HERO.box.y + 70 },
        { ...ROW_KEY, hash },
        by,
        {
          ...deps(),
          send,
          notify: ({ description }) => told.push(description),
        },
      )

      expect([moved, sent, told]).toEqual([null, [], refusals])
    })
  })
})
