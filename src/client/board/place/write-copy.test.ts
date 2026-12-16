import { afterEach, describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import type { ElementTree, TreeElement } from '@/shared/records/elements'

import { createSelectionStore, select, selectElement } from '../selection'
import {
  copyElement,
  copyGroup,
  copyPlaced,
  cutElements,
  duplicateElements,
  forgetDuplicate,
  pasteHeldElements,
} from './write'
import {
  ANSWERED,
  COLUMN,
  HASH,
  HERO,
  mount,
  server,
  STACK,
} from './write-harness'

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
    const BY = { x: 30, y: 60 }

    it('sends a copy to the gap under the point and selects it, keeping the original', async () => {
      const container = await mount(STACK)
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
        BY,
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
      const container = await mount(STACK)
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
        BY,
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
      const container = await mount(STACK)
      const { sent, send } = server(200, {})
      const told: string[] = []

      const copied = await copyElement(
        container,
        'studio/home',
        [HERO],
        { x: 10, y: 10 },
        FIRST_DIV,
        BY,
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

    it('lands the copy where the drag drew it in a plain container, at the size it drew', async () => {
      const container = await mount(COLUMN)
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 6, hash: ANSWERED },
      })

      await copyElement(
        container,
        'studio/home',
        [HERO],
        { x: HERO.box.x + 80, y: HERO.box.y + 75 },
        FIRST_DIV,
        BY,
        {
          selection: createSelectionStore(),
          live: createLiveStore(),
          send,
          tree: treeOf(),
        },
      )

      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          parent: 3,
          before: null,
          element: { kind: 'copy', index: 4 },
          at: { left: 30, top: 60, width: 400, height: 40, pin: true },
        },
      ])
      // The original stands in the flow again, as an Alt drag holds it.
      expect(
        container
          .querySelector('iframe')
          ?.contentDocument?.querySelector('main > div')
          ?.getAttribute('style'),
      ).toBe('height:40px')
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

describe('duplicating elements on Ctrl+D', () => {
  const FIRST = { frame: HERO.ref, index: 4, hash: HASH }
  const SECOND = { ...FIRST, index: 5 }
  const MOVED = 'b'.repeat(64)

  afterEach(() => forgetDuplicate())

  /** Answers each insert with copies at `indexes`, and each later one at the next indexes along. */
  function copies(...answers: number[][]) {
    const sent: unknown[] = []
    const send: typeof fetch = async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)))
      const indexes = answers[sent.length - 1] ?? []
      return Response.json({
        ok: true,
        data: { ref: HERO.ref, index: indexes.at(-1), indexes, hash: ANSWERED },
      })
    }
    return { sent, send }
  }

  const deps = (send: typeof fetch) => ({
    selection: createSelectionStore(),
    live: createLiveStore(),
    send,
  })

  it('lands an in-flow copy after its original and a placed one at its own offsets, in one request', async () => {
    const { sent, send } = copies([6, 7])

    const copied = await duplicateElements(
      'studio/home',
      [
        { key: FIRST, placed: { left: 10, top: 20 } },
        { key: SECOND, placed: null },
      ],
      deps(send),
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
  })

  it('selects the copies it landed', async () => {
    const { send } = copies([6])
    const selection = createSelectionStore()

    await duplicateElements(
      'studio/home',
      [{ key: FIRST, placed: { left: 10, top: 20 } }],
      { ...deps(send), selection },
    )

    expect(selection.getState().element).toEqual({
      frame: HERO.ref,
      index: 6,
      hash: ANSWERED,
    })
  })

  it('repeats the offset the copy was moved by on the next Ctrl+D', async () => {
    const { sent, send } = copies([6], [7])
    await duplicateElements(
      'studio/home',
      [{ key: FIRST, placed: { left: 10, top: 20 } }],
      deps(send),
    )

    await duplicateElements(
      'studio/home',
      [
        {
          key: { ...FIRST, index: 6, hash: MOVED },
          placed: { left: 40, top: 25 },
        },
      ],
      deps(send),
    )

    expect(sent[1]).toMatchObject({
      element: { items: [{ index: 6, at: { left: 70, top: 30 } }] },
    })
  })

  it('repeats the step across the page for copies whose parents count it differently', async () => {
    const mirrored = { x: true, y: false }
    const { sent, send } = copies([6, 7], [8, 9])
    const flipped = { left: 60, top: 60, mirrored }
    await duplicateElements(
      'studio/home',
      [
        { key: FIRST, placed: flipped },
        { key: SECOND, placed: { left: 10, top: 20 } },
      ],
      deps(send),
    )

    // Both copies nudged 30 px right, which counts down from the flipped parent's far side.
    await duplicateElements(
      'studio/home',
      [
        {
          key: { ...FIRST, index: 6, hash: MOVED },
          placed: { ...flipped, left: 30 },
        },
        {
          key: { ...FIRST, index: 7, hash: MOVED },
          placed: { left: 40, top: 20 },
        },
      ],
      deps(send),
    )

    expect(sent[1]).toMatchObject({
      element: {
        items: [
          { index: 6, at: { left: 0, top: 60 } },
          { index: 7, at: { left: 70, top: 20 } },
        ],
      },
    })
  })

  it('keeps repeating that offset while the copies stay put', async () => {
    const { sent, send } = copies([6], [7], [8])
    await duplicateElements(
      'studio/home',
      [{ key: FIRST, placed: { left: 10, top: 20 } }],
      deps(send),
    )
    await duplicateElements(
      'studio/home',
      [{ key: { ...FIRST, index: 6 }, placed: { left: 40, top: 25 } }],
      deps(send),
    )

    await duplicateElements(
      'studio/home',
      [{ key: { ...FIRST, index: 7 }, placed: { left: 70, top: 30 } }],
      deps(send),
    )

    expect(sent[2]).toMatchObject({
      element: { items: [{ index: 7, at: { left: 100, top: 35 } }] },
    })
  })

  it('forgets the offset once the selection leaves the copies, so a later element at their index lands at its own', async () => {
    const { sent, send } = copies([6], [7])
    const selection = createSelectionStore()
    await duplicateElements(
      'studio/home',
      [{ key: FIRST, placed: { left: 10, top: 20 } }],
      { ...deps(send), selection },
    )
    // A delete selects the frame, and an Alt drag of another element lands its copy at 6.
    select(selection, 'studio/home', [HERO.ref])
    selectElement(selection, 'studio/home', { ...FIRST, index: 6, hash: MOVED })

    await duplicateElements(
      'studio/home',
      [
        {
          key: { ...FIRST, index: 6, hash: MOVED },
          placed: { left: 90, top: 60 },
        },
      ],
      { ...deps(send), selection },
    )

    expect(sent[1]).toMatchObject({
      element: { items: [{ index: 6, at: { left: 90, top: 60 } }] },
    })
  })

  it('keeps the offset through a move of the copies, which leaves them selected at new bytes', async () => {
    const { sent, send } = copies([6], [7])
    const selection = createSelectionStore()
    await duplicateElements(
      'studio/home',
      [{ key: FIRST, placed: { left: 10, top: 20 } }],
      { ...deps(send), selection },
    )
    selectElement(selection, 'studio/home', { ...FIRST, index: 6, hash: MOVED })

    await duplicateElements(
      'studio/home',
      [
        {
          key: { ...FIRST, index: 6, hash: MOVED },
          placed: { left: 40, top: 25 },
        },
      ],
      { ...deps(send), selection },
    )

    expect(sent[1]).toMatchObject({
      element: { items: [{ index: 6, at: { left: 70, top: 30 } }] },
    })
  })

  it('lands at the own offsets again once the selection is not the last copies', async () => {
    const { sent, send } = copies([6], [7])
    await duplicateElements(
      'studio/home',
      [{ key: FIRST, placed: { left: 10, top: 20 } }],
      deps(send),
    )

    await duplicateElements(
      'studio/home',
      [{ key: SECOND, placed: { left: 40, top: 25 } }],
      deps(send),
    )

    expect(sent[1]).toMatchObject({
      element: { items: [{ index: 5, at: { left: 40, top: 25 } }] },
    })
  })
})

describe('cutting and pasting elements', () => {
  const FIRST = { frame: HERO.ref, index: 4, hash: HASH }

  /** The column's main at 3 holding divs 4 and 5 under body at 2. */
  const TREE: ElementTree = {
    ref: HERO.ref,
    hash: HASH,
    body: 2,
    elements: [3, 4, 5].map((index) => ({
      index,
      parent: index === 3 ? null : 3,
      tag: index === 3 ? 'main' : 'div',
      name: 'div',
      textOnly: false,
      layout: 'block' as const,
      round: false,
      placed: false,
    })),
  }

  /** Answers a tree read with `TREE` and each write with `answer`, keeping each write's body. */
  function board(answer: unknown) {
    const sent: unknown[] = []
    const send: typeof fetch = async (url, init) => {
      if (String(url).startsWith('/api/frames/elements')) {
        return Response.json({ ok: true, data: TREE })
      }
      sent.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true, data: answer })
    }
    return { sent, send }
  }

  const PASTED = { ref: HERO.ref, index: 7, indexes: [6, 7], hash: ANSWERED }

  it('pastes right after the selected element and selects what landed', async () => {
    const { sent, send } = board(PASTED)
    const selection = createSelectionStore()

    await pasteHeldElements(
      'studio/home',
      { frame: HERO.ref, element: FIRST },
      { selection, live: createLiveStore(), send, tree: async () => TREE },
    )

    expect(sent).toEqual([
      { into: { ref: HERO.ref, hash: HASH, parent: 3, before: 5 } },
    ])
    expect(selection.getState().elements).toEqual([
      { frame: HERO.ref, index: 6, hash: ANSWERED },
      { frame: HERO.ref, index: 7, hash: ANSWERED },
    ])
  })

  it('pastes last in the body of the selected frame, at the bytes it holds now', async () => {
    const { sent, send } = board(PASTED)

    await pasteHeldElements(
      'studio/home',
      { frame: HERO.ref, element: null },
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      { into: { ref: HERO.ref, hash: HASH, parent: 2, before: null } },
    ])
  })

  it('refuses a paste into a frame another session holds, sending nothing', async () => {
    const { sent, send } = board(PASTED)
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
    const told: string[] = []

    const pasted = await pasteHeldElements(
      'studio/home',
      { frame: HERO.ref, element: FIRST },
      {
        selection: createSelectionStore(),
        live,
        send,
        tree: async () => TREE,
        notify: ({ title, description }) => told.push(title, description),
      },
    )

    expect([pasted, sent]).toEqual([null, []])
    expect(told).toEqual([
      'Nothing pasted',
      'claude · studio is editing hero, so nothing was written.',
    ])
  })

  it('cuts every selected element in one request and selects their frame', async () => {
    const { sent, send } = board({
      held: 2,
      kind: 'elements',
      ref: HERO.ref,
      hash: ANSWERED,
    })
    const selection = createSelectionStore()

    const held = await cutElements(
      'studio/home',
      [FIRST, { ...FIRST, index: 5 }],
      { selection, live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      {
        elements: [
          { ref: HERO.ref, hash: HASH, index: 4 },
          { ref: HERO.ref, hash: HASH, index: 5 },
        ],
      },
    ])
    expect(held).toMatchObject({ held: 2, kind: 'elements' })
    expect(selection.getState().frames).toEqual([HERO.ref])
  })
})
