import { describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import type { Claim } from '@/shared/records/claims'

import { writeElement } from '../inspector/element/write'
import { elementRowKey, leftTabStore } from '../left-panel/tab-store'
import { createSelectionStore, selectElement } from '../selection'
import { unwrapElement, wrapSelection } from './write'
import { ANSWERED, HASH, HERO, mount, server } from './write-harness'

describe('wrapSelection', () => {
  const FIRST = { frame: HERO.ref, index: 4, hash: HASH }
  const SECOND = { frame: HERO.ref, index: 5, hash: HASH }
  const ROW_FLOW = {
    flow: { direction: 'row', gap: 16 },
    spot: { left: 10, top: 20 },
  } as const

  it('sends the elements with their flow and selects the container where it landed', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', FIRST)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 4, members: [5, 6], hash: ANSWERED },
    })

    const wrapped = await wrapSelection(
      'studio/home',
      [FIRST, SECOND],
      ROW_FLOW,
      {
        selection,
        live: createLiveStore(),
        send,
      },
    )

    expect(wrapped).toBe(true)
    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        indexes: [4, 5],
        flow: { direction: 'row', gap: 16 },
        spot: { left: 10, top: 20 },
      },
    ])
    expect(selection.getState().element).toEqual({
      frame: HERO.ref,
      index: 4,
      hash: ANSWERED,
    })
  })

  it('opens the Layers row of the container it selects', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', FIRST)
    const { send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 4, members: [5, 6], hash: ANSWERED },
    })

    await wrapSelection('studio/home', [FIRST, SECOND], ROW_FLOW, {
      selection,
      live: createLiveStore(),
      send,
    })

    expect(leftTabStore.getState().open['studio/home']).toContain(
      elementRowKey(HERO.ref, 4),
    )
  })

  it('sends an edit queued behind it to the member where it landed', async () => {
    const answers = [
      { ref: HERO.ref, index: 4, members: [5, 6], hash: ANSWERED },
      { ref: HERO.ref, index: 6, hash: 'e'.repeat(64) },
    ]
    const sent: unknown[] = []
    const send: typeof fetch = async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true, data: answers[sent.length - 1] })
    }
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
    }

    const wrapping = wrapSelection(
      'studio/home',
      [FIRST, SECOND],
      ROW_FLOW,
      deps,
    )
    const editing = writeElement(
      'studio/home',
      SECOND,
      { kind: 'style', property: 'opacity', value: '0.5' },
      { ...deps, catchUp: async () => {} },
    )
    await Promise.all([wrapping, editing])

    expect(sent[1]).toMatchObject({ index: 6, hash: ANSWERED })
  })

  it('holds an edit queued behind it until Layers reads the wrapped tree', async () => {
    const answers = [
      { ref: HERO.ref, index: 4, members: [5, 6], hash: ANSWERED },
      { ref: HERO.ref, index: 6, hash: 'e'.repeat(64) },
    ]
    const sent: unknown[] = []
    const send: typeof fetch = async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true, data: answers[sent.length - 1] })
    }
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
    }
    let caughtUp = () => {}
    const reading = new Promise<void>((resolve) => {
      caughtUp = resolve
    })
    let asked = () => {}
    const reached = new Promise<void>((resolve) => {
      asked = resolve
    })

    const wrapping = wrapSelection('studio/home', [FIRST, SECOND], ROW_FLOW, {
      ...deps,
      catchUp: () => {
        asked()
        return reading
      },
    })
    const editing = writeElement(
      'studio/home',
      SECOND,
      { kind: 'style', property: 'opacity', value: '0.5' },
      { ...deps, catchUp: async () => {} },
    )
    await reached
    // A window for the queued edit to send in, were the turn already free.
    await new Promise((resolve) => setTimeout(resolve, 20))
    const sentWhileReading = sent.length
    caughtUp()
    await Promise.all([wrapping, editing])

    expect(sentWhileReading).toBe(1)
    expect(sent).toHaveLength(2)
  })

  it('tells why and answers false when the server refuses it', async () => {
    const told: string[] = []
    const { send } = server(409, {
      ok: false,
      error: {
        code: 'invalid-address',
        message:
          'a wrap takes stated sibling elements of one parent, each named once',
      },
    })

    const wrapped = await wrapSelection(
      'studio/home',
      [FIRST, SECOND],
      ROW_FLOW,
      {
        selection: createSelectionStore(),
        live: createLiveStore(),
        send,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(wrapped).toBe(false)
    expect(told).toEqual([
      'A wrap takes stated sibling elements of one parent, each named once.',
    ])
  })
})

describe('unwrapElement', () => {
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
