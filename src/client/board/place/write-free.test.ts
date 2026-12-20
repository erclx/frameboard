import { afterEach, describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import type { TreeElement } from '@/shared/records/elements'

import { type TreeEntry, trees } from '../element/tree'
import { carriedFrom } from '../inspector/element/write'
import { createSelectionStore, selectElement } from '../selection'
import { placeFree } from './write'
import { ANSWERED, HASH, HERO, server } from './write-harness'

describe('placeFree', () => {
  const KEY = { frame: HERO.ref, index: 4, hash: HASH }

  it('sends the spot from the hash it was selected at, then selects it at the bytes written', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 4, hash: ANSWERED, sized: [] },
    })

    const placed = await placeFree(
      'studio/home',
      KEY,
      { left: 12, top: 8, width: 100 },
      { selection, live: createLiveStore(), send },
    )

    expect(placed).toBe(true)
    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        index: 4,
        spot: { left: 12, top: 8, width: 100 },
      },
    ])
    expect(selection.getState().element).toEqual({
      ...KEY,
      hash: ANSWERED,
    })
  })

  it('records which element it landed, so its outline and name hold', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const landed = { ...KEY, hash: 'f'.repeat(64) }
    const { send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 4, hash: landed.hash, sized: [] },
    })

    await placeFree(
      'studio/home',
      KEY,
      { left: 0, top: 0 },
      { selection, live: createLiveStore(), send },
    )

    expect(carriedFrom(landed)).toEqual(KEY)
  })

  it('sends a null spot to put the element back in the flow', async () => {
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 4, hash: ANSWERED, sized: [] },
    })

    await placeFree('studio/home', KEY, null, {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
    })

    expect(sent).toEqual([{ ref: HERO.ref, hash: HASH, index: 4, spot: null }])
  })

  it('drops back in flow a size the placement wrote while the element still holds it', async () => {
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
    }
    const placing = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 7, hash: ANSWERED, sized: ['width'] },
    })
    await placeFree(
      'studio/home',
      { ...KEY, index: 7 },
      { left: 0, top: 0, width: 120, height: 40 },
      { ...deps, send: placing.send },
    )
    const back = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 7, hash: HASH, sized: [] },
    })

    await placeFree('studio/home', { ...KEY, index: 7, hash: ANSWERED }, null, {
      ...deps,
      send: back.send,
      inline: { width: '120px', height: '40px' },
    })

    expect(back.sent).toMatchObject([{ spot: null, drop: ['width'] }])
  })

  it('keeps back in flow a size changed since the placement wrote it', async () => {
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
    }
    const placing = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 8, hash: ANSWERED, sized: ['width'] },
    })
    await placeFree(
      'studio/home',
      { ...KEY, index: 8 },
      { left: 0, top: 0, width: 120 },
      { ...deps, send: placing.send },
    )
    const back = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 8, hash: HASH, sized: [] },
    })

    await placeFree('studio/home', { ...KEY, index: 8, hash: ANSWERED }, null, {
      ...deps,
      send: back.send,
      inline: { width: '200px', height: '' },
    })

    expect(back.sent).toEqual([
      { ref: HERO.ref, hash: ANSWERED, index: 8, spot: null },
    ])
  })

  it('sends back in flow the parent sizes and the nowrap the placement froze', async () => {
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
    }
    const placing = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 9, hash: ANSWERED, sized: [] },
    })
    await placeFree(
      'studio/home',
      { ...KEY, index: 9 },
      {
        left: 0,
        top: 0,
        line: 'nowrap',
        parent: { width: 274.768, height: 161 },
      },
      { ...deps, send: placing.send },
    )
    const back = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 9, hash: HASH, sized: [] },
    })

    await placeFree('studio/home', { ...KEY, index: 9, hash: ANSWERED }, null, {
      ...deps,
      send: back.send,
    })

    expect(back.sent).toMatchObject([
      {
        spot: null,
        release: {
          parent: { width: '274.77px', height: '161px' },
          line: 'nowrap',
        },
      },
    ])
  })

  it('sends no release once the element is back in flow', async () => {
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
    }
    const placing = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 10, hash: ANSWERED, sized: [] },
    })
    await placeFree(
      'studio/home',
      { ...KEY, index: 10 },
      { left: 0, top: 0, parent: { height: 40 } },
      { ...deps, send: placing.send },
    )
    const back = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 10, hash: HASH, sized: [] },
    })
    const key = { ...KEY, index: 10, hash: ANSWERED }
    await placeFree('studio/home', key, null, { ...deps, send: back.send })

    await placeFree('studio/home', key, null, { ...deps, send: back.send })

    expect(back.sent[1]).not.toHaveProperty('release')
  })

  describe('for an element no page could read a place for', () => {
    const treeRow = (
      row: Partial<TreeElement> & { index: number },
    ): TreeElement => ({
      parent: null,
      tag: 'div',
      name: 'div',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
      ...row,
    })

    afterEach(() => {
      trees.store.setState({ byRef: {} })
    })

    async function refusedOver(elements: TreeElement[]) {
      trees.store.setState({
        byRef: {
          [HERO.ref]: {
            status: 'ready',
            version: 0,
            tree: { ref: HERO.ref, hash: HASH, elements },
          } satisfies TreeEntry & { version: number },
        },
      })
      const { sent, send } = server(200, {})
      const notes: { title: string; description: string }[] = []
      const placed = await placeFree(
        'studio/home',
        KEY,
        { left: 0, top: 0 },
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          notify: (refusal) => void notes.push(refusal),
          placeable: false,
        },
      )
      return { placed, sent, notes }
    }

    it('sends nothing and names the hidden element holding it', async () => {
      const refused = await refusedOver([
        treeRow({ index: 3, name: 'Card', hidden: true }),
        treeRow({ index: 4, parent: 3, name: 'Caption' }),
      ])

      expect(refused).toMatchObject({
        placed: false,
        sent: [],
        notes: [
          {
            title: 'Nothing placed',
            description: expect.stringContaining('Show Card first'),
          },
        ],
      })
    })

    it('says what to show first where the tree marks nothing hidden', async () => {
      const { notes } = await refusedOver([])

      expect(notes[0]?.description).toContain('Show that first')
    })
  })

  it('shows a refusal and keeps the element selected', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const notes: string[] = []
    const { send } = server(409, {
      ok: false,
      error: {
        code: 'reanchors-descendant',
        message: 'a positioned <div> would move the <i> anchored above it',
      },
    })

    const placed = await placeFree(
      'studio/home',
      KEY,
      { left: 0, top: 0 },
      {
        selection,
        live: createLiveStore(),
        send,
        notify: (refusal) => void notes.push(refusal.title),
      },
    )

    expect([placed, notes, selection.getState().element]).toEqual([
      false,
      ['Nothing placed'],
      KEY,
    ])
  })
})
