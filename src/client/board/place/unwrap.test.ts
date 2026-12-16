import { afterEach, describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import type { Claim } from '@/shared/records/claims'

import { trees } from '../element/tree'
import { createSelectionStore, selectElement } from '../selection'
import { unwrapElement } from './unwrap'
import { ANSWERED, HASH, HERO, mount, server } from './write-harness'

describe('unwrapElement', () => {
  afterEach(() => {
    trees.store.setState({ byRef: {} })
  })

  const CONTAINER = { frame: HERO.ref, index: 4, hash: HASH }

  it('sends the container and selects its former children where they landed', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', CONTAINER)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, children: [4, 5], hash: ANSWERED },
    })

    const unwrapped = await unwrapElement('studio/home', CONTAINER, {
      selection,
      live: createLiveStore(),
      send,
      catchUp: async () => {},
    })

    expect(unwrapped).toBe(true)
    expect(sent).toEqual([{ ref: HERO.ref, hash: HASH, index: 4 }])
    expect(selection.getState().elements).toEqual([
      { frame: HERO.ref, index: 4, hash: ANSWERED },
      { frame: HERO.ref, index: 5, hash: ANSWERED },
    ])
  })

  describe('in a live frame', () => {
    const ROW =
      '<div style="width:40px;height:30px"></div><div style="width:50px;height:30px"></div>'
    const FREE = `<section style="position:absolute;left:60px;top:120px;display:flex">${ROW}</section>`

    /** What removing the container at `index` of a frame showing `body` sends. */
    async function sentFor(body: string, index: number) {
      await mount(body)
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, children: [4, 5], hash: ANSWERED },
      })
      await unwrapElement(
        'studio/home',
        { ...CONTAINER, index },
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          catchUp: async () => {},
        },
      )
      return sent[0]
    }

    it('sends where each child of a placed container drew', async () => {
      expect(await sentFor(FREE, 3)).toEqual({
        ref: HERO.ref,
        hash: HASH,
        index: 3,
        places: [
          { index: 4, left: 60, top: 120, width: 40, height: 30, pin: true },
          { index: 5, left: 100, top: 120, width: 50, height: 30, pin: true },
        ],
      })
    })

    it.each([
      ['one in the flow', `<section>${ROW}</section>`, 3],
      [
        'a placed one in a flex parent',
        `<main style="display:flex;position:relative">${FREE}</main>`,
        4,
      ],
    ])('sends no places for %s', async (_case, body, index) => {
      expect(await sentFor(body, index)).toEqual({
        ref: HERO.ref,
        hash: HASH,
        index,
      })
    })
  })

  it('keeps a placed container whose frame draws no page to read, and says so', async () => {
    trees.store.setState({
      byRef: {
        [HERO.ref]: {
          status: 'ready',
          version: 0,
          tree: {
            ref: HERO.ref,
            hash: HASH,
            elements: [
              {
                index: 4,
                parent: null,
                tag: 'div',
                name: 'Card',
                textOnly: false,
                layout: 'block',
                round: false,
                placed: true,
              },
            ],
          },
        },
      },
    })
    const told: string[] = []
    const { sent, send } = server(200, {})

    const unwrapped = await unwrapElement('studio/home', CONTAINER, {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      notify: ({ description }) => told.push(description),
    })

    expect([unwrapped, sent]).toEqual([false, []])
    expect(told).toEqual([
      'The frame is not drawn yet, so nothing was written. Bring it into view and try again.',
    ])
  })

  it('sends nothing for a frame an agent holds and says who holds it', async () => {
    const told: string[] = []
    const live = createLiveStore()
    live.setState({
      claims: {
        [HERO.ref]: {
          frame: HERO.ref,
          session: 's-1',
          agent: 'claude',
          tag: 'claude · s-1',
          claimedAt: '2026-10-19T10:00:00.000Z',
          expiresAt: '2999-01-01T00:00:00.000Z',
        } satisfies Claim,
      },
    })
    const { sent, send } = server(200, {})

    const unwrapped = await unwrapElement('studio/home', CONTAINER, {
      selection: createSelectionStore(),
      live,
      send,
      notify: ({ description }) => told.push(description),
    })

    expect([unwrapped, sent]).toEqual([false, []])
    expect(told).toEqual([
      'claude · s-1 is editing hero, so nothing was written.',
    ])
  })

  it('tells why and answers false when the server refuses it', async () => {
    const told: string[] = []
    const { send } = server(409, {
      ok: false,
      error: {
        code: 'invalid-container',
        message:
          'a component copy stays closed to hand edits, so nothing was written',
      },
    })

    const unwrapped = await unwrapElement('studio/home', CONTAINER, {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      notify: ({ description }) => told.push(description),
    })

    expect(unwrapped).toBe(false)
    expect(told).toEqual([
      'A component copy stays closed to hand edits, so nothing was written.',
    ])
  })
})
