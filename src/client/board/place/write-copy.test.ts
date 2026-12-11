import { describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import type { ElementTree, TreeElement } from '@/shared/records/elements'

import { createSelectionStore } from '../selection'
import { copyElement, copyGroup, copyPlaced } from './write'
import { ANSWERED, COLUMN, HASH, HERO, mount, server } from './write-harness'

describe('copying an element on an Alt drag', () => {
  const FIRST_DIV = { frame: HERO.ref, index: 4, hash: HASH }

  function row(
    index: number,
    parent: number | null,
    extra: Partial<TreeElement> = {},
  ): TreeElement {
    return {
      index,
      parent,
      tag: 'div',
      name: 'div',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
      ...extra,
    }
  }

  /** The column's main at 3 holding divs 4 and 5 under body at 2, the first changed by `first`. */
  const treeOf =
    (first: Partial<TreeElement> = {}, holder: Partial<TreeElement> = {}) =>
    async (ref: string, hash: string): Promise<ElementTree> => ({
      ref,
      hash,
      elements: [
        row(3, null, { tag: 'main', ...holder }),
        row(4, 3, first),
        row(5, 3),
      ],
    })

  describe('in the flow', () => {
    it('sends a copy to the gap under the point and selects it, keeping the original', async () => {
      const container = await mount(COLUMN)
      const selection = createSelectionStore()
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 6, hash: ANSWERED },
      })

      const copied = await copyElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 50, y: HERO.box.y + 70 },
        FIRST_DIV,
        { selection, live: createLiveStore(), send, tree: treeOf() },
      )

      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          parent: 3,
          before: null,
          element: { kind: 'copy', index: 4 },
        },
      ])
      expect(copied).toEqual({ frame: HERO.ref, index: 6, hash: ANSWERED })
      expect(selection.getState().element).toEqual(copied)
    })

    it('lands the copy right after the original released at its own place', async () => {
      const container = await mount(COLUMN)
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 5, hash: ANSWERED },
      })

      await copyElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 50, y: HERO.box.y + 30 },
        FIRST_DIV,
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          tree: treeOf(),
        },
      )

      expect(sent).toMatchObject([{ parent: 3, before: 5 }])
    })

    it('refuses a release outside its own frame, sending nothing', async () => {
      const container = await mount(COLUMN)
      const { sent, send } = server(200, {})
      const told: string[] = []

      const copied = await copyElement(
        container,
        'studio/home',
        [HERO],
        { x: 10, y: 10 },
        FIRST_DIV,
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          tree: treeOf(),
          notify: ({ title }) => told.push(title),
        },
      )

      expect([copied, sent, told]).toEqual([null, [], ['Nothing duplicated']])
    })
  })

  describe('placed', () => {
    it('sends a copy at the offsets the drag released at, in the original’s parent', async () => {
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 6, hash: ANSWERED },
      })

      await copyPlaced(
        'studio/home',
        FIRST_DIV,
        { left: 65, top: 10 },
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          tree: treeOf({ placed: true }),
        },
      )

      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          parent: 3,
          before: null,
          element: { kind: 'copy', index: 4 },
          at: { left: 65, top: 10 },
        },
      ])
    })

    it('copies a child of body into body', async () => {
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 6, hash: ANSWERED },
      })

      await copyPlaced(
        'studio/home',
        { ...FIRST_DIV, index: 3 },
        { left: 0, top: 0 },
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          tree: treeOf(),
        },
      )

      expect(sent).toMatchObject([{ parent: 2 }])
    })
  })

  it.each([
    ['a locked element', { locked: true }, {}],
    ['a part of a component copy', {}, { tag: 'x-card' }],
  ])('refuses %s, sending nothing', async (_case, first, holder) => {
    const { sent, send } = server(200, {})
    const told: string[] = []

    const copied = await copyPlaced(
      'studio/home',
      FIRST_DIV,
      { left: 0, top: 0 },
      {
        selection: createSelectionStore(),
        live: createLiveStore(),
        send,
        tree: treeOf(first, holder),
        notify: ({ title }) => told.push(title),
      },
    )

    expect([copied, sent, told]).toEqual([null, [], ['Nothing duplicated']])
  })

  describe('several at once', () => {
    const SECOND_DIV = { ...FIRST_DIV, index: 5 }

    it('sends every copy in one request and selects them all', async () => {
      const selection = createSelectionStore()
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 7, indexes: [6, 7], hash: ANSWERED },
      })

      const copied = await copyGroup(
        'studio/home',
        [{ key: FIRST_DIV, at: { left: 10, top: 20 } }, { key: SECOND_DIV }],
        { selection, live: createLiveStore(), send },
      )

      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          element: {
            kind: 'copies',
            items: [{ index: 4, at: { left: 10, top: 20 } }, { index: 5 }],
          },
        },
      ])
      expect(copied).toEqual([
        { frame: HERO.ref, index: 6, hash: ANSWERED },
        { frame: HERO.ref, index: 7, hash: ANSWERED },
      ])
      expect(selection.getState().elements).toEqual(copied)
    })

    it('tells why the board refused them, copying none', async () => {
      const told: string[] = []
      const { send } = server(409, {
        ok: false,
        error: { code: 'invalid-container', message: 'The element is locked.' },
      })

      const copied = await copyGroup('studio/home', [{ key: FIRST_DIV }], {
        selection: createSelectionStore(),
        live: createLiveStore(),
        send,
        notify: ({ title, description }) => told.push(title, description),
      })

      expect(copied).toBeNull()
      expect(told).toEqual(['Nothing duplicated', 'The element is locked.'])
    })
  })
})
