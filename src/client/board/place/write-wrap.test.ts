import { describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'

import { writeElement } from '../inspector/element/write'
import { elementRowKey, leftTabStore } from '../left-panel/tab-store'
import { createSelectionStore, selectElement } from '../selection'
import { wrapSelection } from './write'
import { ANSWERED, HASH, HERO, server } from './write-harness'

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
