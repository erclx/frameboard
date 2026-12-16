import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import { COPY_TAGS } from '@/test/frame-bridge'

import { trees } from '../element/tree'
import { createSelectionStore } from '../selection'
import { crossElements } from './cross'
import { moveElement } from './write'
import {
  ABOUT,
  ABOUT_HASH,
  ANSWERED,
  bareLayer,
  COLUMN,
  HASH,
  HERO,
  mount,
  mountBeside,
  ROW,
  server,
  STACK,
} from './write-harness'

const PAGE = 'studio/home'
const FRAMES = [HERO, ABOUT]
const LANDED = 'f'.repeat(64)
const FIRST = { frame: HERO.ref, index: 4, hash: HASH }
const SECOND = { frame: HERO.ref, index: 5, hash: HASH }
/** Over the second frame, past everything it holds. */
const OVER = { x: ABOUT.box.x + 200, y: ABOUT.box.y + 250 }

/** A board answering a move into the second frame at `indexes`. */
function moved(...indexes: number[]) {
  return server(200, {
    ok: true,
    data: {
      ref: HERO.ref,
      index: indexes.at(-1),
      hash: ANSWERED,
      to: { ref: ABOUT.ref, hash: LANDED, indexes },
    },
  })
}

describe('crossElements', () => {
  let container: HTMLDivElement

  beforeEach(async () => {
    container = await mount(COLUMN)
  })

  afterEach(() => {
    trees.store.setState({ byRef: {} })
  })

  /** The second frame's page, its body the container at index 2. */
  const beside = (body: string) => mountBeside(container, body)

  it('sends one element at its spot in the frame it was let go over, then selects it there', async () => {
    await beside('')
    const selection = createSelectionStore()
    const { sent, send } = moved(3)

    const landed = await crossElements(
      container,
      PAGE,
      FRAMES,
      OVER,
      [
        {
          key: FIRST,
          box: { x: OVER.x - 20, y: OVER.y - 10, width: 40, height: 20 },
        },
      ],
      { selection, live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        index: 4,
        parent: 2,
        before: null,
        to: {
          ref: ABOUT.ref,
          hash: ABOUT_HASH,
          at: { left: 180, top: 240, orFlow: true },
        },
      },
    ])
    expect(landed).toEqual([{ frame: ABOUT.ref, index: 3, hash: LANDED }])
    expect(selection.getState().element).toEqual(landed?.[0])
  })

  it('lands a placed copy whose main draws past its tag where the drag drew it', async () => {
    container.remove()
    container = await mount(
      `<fb-old style="position:absolute;left:10px;top:20px;display:block"></fb-old>${COPY_TAGS}`,
    )
    await beside('')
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
                index: 3,
                parent: null,
                tag: 'fb-old',
                name: 'fb-old',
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
    const { sent, send } = moved(3)

    await crossElements(
      container,
      PAGE,
      FRAMES,
      { x: ABOUT.box.x + 200, y: ABOUT.box.y + 250 },
      [
        {
          key: { ...FIRST, index: 3 },
          // Its main draws 40 by 60 past the tag, so the box says 50 by 80.
          box: {
            x: HERO.box.x + 50,
            y: HERO.box.y + 80,
            width: 80,
            height: 40,
          },
        },
      ],
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(sent).toMatchObject([
      { to: { at: { left: HERO.box.x + 10 - ABOUT.box.x, top: 20 } } },
    ])
  })

  it('sends several in one request and selects them all', async () => {
    await beside('')
    const selection = createSelectionStore()
    const { sent, send } = moved(3, 4)
    const box = { x: OVER.x, y: OVER.y, width: 10, height: 10 }

    await crossElements(
      container,
      PAGE,
      FRAMES,
      OVER,
      [
        { key: FIRST, box },
        { key: SECOND, box: { ...box, x: OVER.x + 30 } },
      ],
      { selection, live: createLiveStore(), send },
    )

    expect(sent).toMatchObject([
      {
        items: [
          { index: 4, at: { left: 200, top: 250 } },
          { index: 5, at: { left: 230, top: 250 } },
        ],
        to: { ref: ABOUT.ref, hash: ABOUT_HASH },
      },
    ])
    expect(selection.getState().elements?.map(({ index }) => index)).toEqual([
      3, 4,
    ])
  })

  it('joins the gap of a flex container with no offsets', async () => {
    await beside(ROW.replace('display:flex', 'display:flex;height:300px'))
    const { sent, send } = moved(6)

    await crossElements(
      container,
      PAGE,
      FRAMES,
      { x: ABOUT.box.x + 300, y: ABOUT.box.y + 20 },
      [{ key: FIRST, box: { x: 0, y: 0, width: 10, height: 10 } }],
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(sent).toMatchObject([
      { parent: 3, before: null, to: { ref: ABOUT.ref, hash: ABOUT_HASH } },
    ])
    expect(sent[0]).not.toHaveProperty('to.at')
  })

  it.each([
    ['it leaves', HERO.ref],
    ['it enters', ABOUT.ref],
  ])('refuses while another session holds the frame %s', async (_case, ref) => {
    await beside('')
    const live = createLiveStore()
    live.setState({
      claims: {
        [ref]: {
          frame: ref,
          session: 'sess-a',
          agent: 'claude',
          tag: 'claude · studio',
          claimedAt: '2026-10-15T00:00:00.000Z',
          expiresAt: '2026-10-15T01:00:00.000Z',
        },
      },
    })
    const { sent, send } = moved(3)
    const told: string[] = []

    const landed = await crossElements(
      container,
      PAGE,
      FRAMES,
      OVER,
      [{ key: FIRST, box: null }],
      {
        selection: createSelectionStore(),
        live,
        send,
        notify: ({ title }) => told.push(title),
      },
    )

    expect(landed).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual(['Nothing moved'])
  })

  it('tells why when no live page is under the point', async () => {
    const told: string[] = []

    const landed = await crossElements(
      bareLayer(),
      PAGE,
      FRAMES,
      OVER,
      [{ key: FIRST, box: null }],
      { notify: ({ title }) => told.push(title) },
    )

    expect(landed).toBeNull()
    expect(told).toEqual(['Nothing moved'])
  })

  it("keeps the selection and tells the board's refusal", async () => {
    await beside('')
    const selection = createSelectionStore()
    const { send } = server(423, {
      ok: false,
      error: { code: 'frame-locked', message: 'About is locked.' },
    })
    const told: string[] = []

    const landed = await crossElements(
      container,
      PAGE,
      FRAMES,
      OVER,
      [{ key: FIRST, box: null }],
      {
        selection,
        live: createLiveStore(),
        send,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(landed).toBeNull()
    expect(selection.getState().element ?? null).toBeNull()
    expect(told).toEqual(['About is locked.'])
  })

  it('carries an element in the flow into the gap under the drop', async () => {
    await beside(STACK)
    const selection = createSelectionStore()
    const { sent, send } = moved(5)

    // Past the first div's middle, ahead of the second.
    const landed = await moveElement(
      container,
      PAGE,
      FRAMES,
      { x: ABOUT.box.x + 50, y: ABOUT.box.y + 30 },
      FIRST,
      { x: 500, y: 0 },
      { selection, live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        index: 4,
        parent: 3,
        before: 5,
        to: { ref: ABOUT.ref, hash: ABOUT_HASH },
      },
    ])
    expect(landed).toEqual({ frame: ABOUT.ref, index: 5, hash: LANDED })
  })

  it('lands an element in the flow where the drag drew it in a plain frame', async () => {
    await beside(COLUMN)
    const { sent, send } = moved(5)

    await moveElement(
      container,
      PAGE,
      FRAMES,
      { x: ABOUT.box.x + 50, y: ABOUT.box.y + 30 },
      FIRST,
      { x: 520, y: 10 },
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    // The hero sits 500 to the left, and both frames' bodies have no margin.
    expect(sent).toMatchObject([
      {
        ref: HERO.ref,
        index: 4,
        parent: 3,
        to: {
          ref: ABOUT.ref,
          at: { left: 20, top: 10, height: 40, pin: true, orFlow: true },
        },
      },
    ])
  })
})
