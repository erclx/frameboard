import { afterEach, describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'
import type { Gap } from '@/shared/frame-bridge/gap'
import type { Claim } from '@/shared/records/claims'
import type { ElementTree, TreeElement } from '@/shared/records/elements'
import { boardOf, frameOf, pageOf } from '@/test/board'
import { BRIDGE } from '@/test/frame-bridge'

import { request } from '../bridge/channel'
import { writeElement } from '../inspector/element/write'
import { elementRowKey, leftTabStore } from '../left-panel/tab-store'
import { createModeStore } from '../mode'
import { createSelectionStore, selectElement } from '../selection'
import type { FrameGap } from './gap'
import {
  copyElement,
  copyPlaced,
  deleteElement,
  elementGhost,
  extractElement,
  fileFrameName,
  flowOffInPlace,
  ghostFor,
  moveElement,
  moveElementTo,
  placeAtCenter,
  placeElement,
  placeFile,
  placeFileFrame,
  placeFree,
  placeInFrame,
  renderedChildren,
  unwrapElement,
  wrapSelection,
} from './write'

const HASH = 'c'.repeat(64)
const ANSWERED = 'd'.repeat(64)
const HERO = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})

// Indices: html 0, head 1, the injected style is skipped, body 2, main 3, then its divs 4 and 5.
const COLUMN =
  '<main><div style="height:40px"></div><div style="height:40px"></div></main>'
const ROW =
  '<main style="display:flex"><div style="width:100px;height:40px"></div><div style="width:100px;height:40px"></div></main>'

let layer: HTMLDivElement | undefined

afterEach(() => {
  layer?.remove()
  layer = undefined
  leftTabStore.setState({ open: {} })
})

/** A canvas layer holding one live frame showing `body`, resolved once it has loaded. */
async function mount(body: string): Promise<HTMLDivElement> {
  layer = document.createElement('div')
  layer.style.cssText = 'position:absolute;left:0;top:0'
  const frame = document.createElement('div')
  frame.dataset.frame = HERO.ref
  frame.style.cssText = `position:absolute;left:${HERO.box.x}px;top:${HERO.box.y}px;width:${HERO.box.width}px;height:${HERO.box.height}px`
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'display:block;width:100%;height:100%;border:0'
  const loaded = new Promise((resolve) =>
    iframe.addEventListener('load', resolve, { once: true }),
  )
  iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}</style>${BRIDGE}</head><body>${body}</body></html>`
  frame.append(iframe)
  layer.append(frame)
  document.body.append(layer)
  await loaded
  // Its reply follows the hash the bridge announced as it started.
  await request(iframe, 'element-box', { index: 0, hash: '' })
  iframe.dataset.renderedAt = HERO.modifiedAt
  return layer
}

/** A server answering every request with `status` and `body`, keeping each request's body. */
function server(status: number, body: unknown) {
  const sent: unknown[] = []
  const send: typeof fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }
  return { sent, send }
}

describe('placeElement', () => {
  it('sends the gap under the point from the rendered hash, then selects the new element and returns to Move', async () => {
    const container = await mount(ROW)
    const selection = createSelectionStore()
    const mode = createModeStore(1280)
    mode.setState({ tool: 'shape' })
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    // Past the first div's middle, so the gap is ahead of the second.
    const placed = await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 60, y: HERO.box.y + 20 },
      'rectangle',
      { selection, mode, live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        parent: 3,
        before: 5,
        element: { kind: 'rectangle' },
      },
    ])
    expect(placed).toEqual({ frame: HERO.ref, index: 5, hash: ANSWERED })
    expect(selection.getState().element).toEqual(placed)
    expect(mode.getState().tool).toBe('move')
  })

  it('draws a divider in a row down its side', async () => {
    const container = await mount(ROW)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 120, y: HERO.box.y + 20 },
      'divider',
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
      },
    )

    expect(sent).toMatchObject([
      { element: { kind: 'divider', vertical: true } },
    ])
  })

  describe('over an empty shape', () => {
    // Indices: html 0, head 1, body 2, main 3, the shape 4.
    const SHAPE =
      '<main><div style="width:100px;height:100px;background:gray"></div></main>'
    const ON_SHAPE = { x: HERO.box.x + 50, y: HERO.box.y + 50 }

    it('nests a Text inside it, in its flow, with no spot', async () => {
      const container = await mount(SHAPE)
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 5, hash: ANSWERED },
      })

      await placeElement(container, 'studio/home', [HERO], ON_SHAPE, 'text', {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
      })

      expect(sent).toEqual([
        {
          ref: HERO.ref,
          hash: HASH,
          parent: 4,
          before: null,
          element: { kind: 'text' },
        },
      ])
    })

    it('lands a Rectangle beside it, free at the point', async () => {
      const container = await mount(SHAPE)
      const { sent, send } = server(200, {
        ok: true,
        data: { ref: HERO.ref, index: 5, hash: ANSWERED },
      })

      await placeElement(
        container,
        'studio/home',
        [HERO],
        ON_SHAPE,
        'rectangle',
        {
          selection: createSelectionStore(),
          mode: createModeStore(1280),
          live: createLiveStore(),
          send,
        },
      )

      expect(sent).toMatchObject([{ parent: 3, at: { left: 0, top: 0 } }])
    })
  })

  it('refuses a frame another session holds and sends nothing', async () => {
    const container = await mount(COLUMN)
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

    const placed = await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      'text',
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live,
        send,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(placed).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual([
      'claude · studio is editing hero, so nothing was written.',
    ])
  })

  it('shows a refusal, selects nothing, and keeps the tool on', async () => {
    const container = await mount(COLUMN)
    const selection = createSelectionStore()
    const mode = createModeStore(1280)
    mode.setState({ tool: 'text' })
    const { send } = server(409, {
      ok: false,
      error: {
        code: 'stale-address',
        message:
          'hero.html changed after this edit was made, so nothing was written',
      },
    })
    const told: string[] = []

    const placed = await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      'text',
      {
        selection,
        mode,
        live: createLiveStore(),
        send,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(placed).toBeNull()
    expect(told).toEqual([
      'hero.html changed after this edit was made, so nothing was written.',
    ])
    expect(selection.getState().element).toBeUndefined()
    expect(mode.getState().tool).toBe('text')
  })

  it('places nothing over bare canvas', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {})

    const placed = await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: 10, y: 10 },
      'text',
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
      },
    )

    expect(placed).toBeNull()
    expect(sent).toEqual([])
  })

  it('sends the size a drag gave a shape', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      'ellipse',
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
        size: { width: 240, height: 48 },
      },
    )

    expect(sent).toMatchObject([
      { element: { kind: 'ellipse', width: 240, height: 48 } },
    ])
  })
})

describe('placeElement under each placing mode', () => {
  /** Places `kind` at a frame point in a frame showing `body`, answering the one body sent. */
  async function sendAt(
    body: string,
    kind: 'text' | 'rectangle' | 'divider' | 'component',
    at: { x: number; y: number },
    drawn?: {
      corner: { x: number; y: number }
      size: { width: number; height: number }
    },
  ) {
    const container = await mount(body)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })
    await placeElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + at.x, y: HERO.box.y + at.y },
      kind,
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
        size: drawn?.size,
        component: kind === 'component' ? 'fb-button' : undefined,
        corner: drawn && {
          x: HERO.box.x + drawn.corner.x,
          y: HERO.box.y + drawn.corner.y,
        },
      },
    )
    return sent[0]
  }

  it('centers a clicked rectangle on the point in a block parent', async () => {
    const sent = await sendAt(COLUMN, 'rectangle', { x: 80, y: 70 })

    expect(sent).toMatchObject({
      parent: 3,
      before: null,
      at: { left: 30, top: 20, orFlow: true },
    })
  })

  it('joins a component copy to the flow where a shape would land free', async () => {
    const sent = await sendAt(COLUMN, 'component', { x: 80, y: 70 })

    expect(sent).toEqual({
      ref: HERO.ref,
      hash: HASH,
      parent: 3,
      before: null,
      element: { kind: 'component', name: 'fb-button' },
    })
  })

  it('lands a drawn rectangle at the corner of its box, at its size', async () => {
    const sent = await sendAt(
      COLUMN,
      'rectangle',
      { x: 200, y: 60 },
      { corner: { x: 120, y: 24 }, size: { width: 80, height: 36 } },
    )

    expect(sent).toMatchObject({
      element: { kind: 'rectangle', width: 80, height: 36 },
      at: { left: 120, top: 24 },
    })
  })

  // Its children hold words, since a Text nests in an empty shape.
  const WORDS_COLUMN = COLUMN.replaceAll('></div>', '>a</div>')
  const WORDS_ROW = ROW.replaceAll('></div>', '>a</div>')

  it('places text at the point rather than centered on it', async () => {
    const sent = await sendAt(WORDS_COLUMN, 'text', { x: 80, y: 70 })

    expect(sent).toMatchObject({ at: { left: 80, top: 70 } })
  })

  it('joins a flex parent at the gap with no spot', async () => {
    const sent = await sendAt(WORDS_ROW, 'text', { x: 120, y: 20 })

    expect(sent).toMatchObject({ parent: 3, before: 5 })
    expect(sent).not.toHaveProperty('at')
  })

  it('keeps a divider in the flow of a block parent', async () => {
    const sent = await sendAt(COLUMN, 'divider', { x: 80, y: 70 })

    expect(sent).not.toHaveProperty('at')
  })

  it('counts the spot from a bordered container past its border', async () => {
    const sent = await sendAt(
      '<main style="margin:20px 0 0 10px;border:5px solid"><div style="height:40px">a</div><div style="height:40px">a</div></main>',
      'text',
      { x: 60, y: 90 },
    )

    expect(sent).toMatchObject({ at: { left: 45, top: 65 } })
  })
})

describe('placeFile', () => {
  const PHOTO = {
    project: 'studio',
    path: 'photos/hero.png',
    kind: 'image',
  } as const

  it('sends the file at its natural size capped at the container width', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    await placeFile(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      PHOTO,
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
        measure: async () => ({ width: 1600, height: 900 }),
      },
    )

    // Capped at the 350px left to the frame's right edge, a 1600 by 900 photo lands at 350 by 197, placed free.
    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        parent: 3,
        before: 5,
        element: {
          kind: 'asset',
          path: 'photos/hero.png',
          width: 350,
          height: 197,
        },
        at: { left: 50, top: 30, orFlow: true },
      },
    ])
  })

  it('fits an image dropped near the right edge inside the frame at its ratio', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    await placeFile(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 360, y: HERO.box.y + 30 },
      PHOTO,
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
        measure: async () => ({ width: 1023, height: 768 }),
      },
    )

    expect(sent).toMatchObject([
      {
        element: { kind: 'asset', width: 40, height: 30 },
        at: { left: 360, top: 30 },
      },
    ])
  })

  it('steps a drop at the very edge back so its smallest size lands inside', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })

    await placeFile(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 390, y: HERO.box.y + 30 },
      PHOTO,
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
        measure: async () => ({ width: 400, height: 400 }),
      },
    )

    expect(sent).toMatchObject([
      {
        element: { kind: 'asset', width: 24, height: 24 },
        at: { left: 376, top: 30 },
      },
    ])
  })

  it('sends the size a drag drew without reading the file', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 5, hash: ANSWERED },
    })
    const measured: string[] = []

    await placeFile(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      PHOTO,
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live: createLiveStore(),
        send,
        size: { width: 120, height: 80 },
        measure: async (url) => {
          measured.push(url)
          return null
        },
      },
    )

    expect(sent).toMatchObject([
      { element: { kind: 'asset', width: 120, height: 80 } },
    ])
    expect(measured).toEqual([])
  })

  it('refuses a frame another session holds and sends nothing', async () => {
    const container = await mount(COLUMN)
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

    const placed = await placeFile(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      PHOTO,
      {
        selection: createSelectionStore(),
        mode: createModeStore(1280),
        live,
        send,
        notify: ({ description }) => told.push(description),
        measure: async () => null,
      },
    )

    expect(placed).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual([
      'claude · studio is editing hero, so nothing was written.',
    ])
  })
})

describe('moveElement', () => {
  /** The first of the column's two divs, as the selection holds it. */
  const FIRST_DIV = { frame: HERO.ref, index: 4, hash: HASH }

  it('sends the element and the gap under the point, then selects it where it landed', async () => {
    const container = await mount(COLUMN)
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
      { selection, live: createLiveStore(), send },
    )

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 4, parent: 3, before: null },
    ])
    expect(moved).toEqual({ frame: HERO.ref, index: 5, hash: ANSWERED })
    expect(selection.getState().element).toEqual(moved)
  })

  it('sends nothing for the gap the element already sits in', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {})

    // Past the first div's middle, ahead of the second: the gap it closes.
    const moved = await moveElement(
      container,
      'studio/home',
      [HERO],
      { x: HERO.box.x + 50, y: HERO.box.y + 30 },
      FIRST_DIV,
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
  })

  it('sends nothing released over bare canvas', async () => {
    const container = await mount(COLUMN)
    const { sent, send } = server(200, {})

    const moved = await moveElement(
      container,
      'studio/home',
      [HERO],
      { x: 10, y: 10 },
      FIRST_DIV,
      { selection: createSelectionStore(), live: createLiveStore(), send },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
  })

  it('refuses a frame another session holds and sends nothing', async () => {
    const container = await mount(COLUMN)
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
})

describe('extractElement', () => {
  const KEY = { frame: HERO.ref, index: 4, hash: HASH }
  const BOX = { x: 620, y: 80, width: 120, height: 40 }

  it('sends the element and the box its frame lands at, then selects the new frame', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, hash: ANSWERED, frame: 'studio/home/buy' },
    })

    const made = await extractElement('studio/home', KEY, BOX, {
      selection,
      live: createLiveStore(),
      send,
    })

    expect(sent).toEqual([{ ref: HERO.ref, hash: HASH, index: 4, box: BOX }])
    expect(made).toBe('studio/home/buy')
    expect(selection.getState()).toMatchObject({
      frames: ['studio/home/buy'],
      element: null,
    })
  })

  it('refuses a frame another session holds and sends nothing', async () => {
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

    const made = await extractElement('studio/home', KEY, BOX, {
      selection: createSelectionStore(),
      live,
      send,
      notify: ({ description }) => told.push(description),
    })

    expect(made).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual([
      'claude · studio is editing hero, so nothing was written.',
    ])
  })

  it("shows the server's refusal and keeps the element selected", async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const { send } = server(409, {
      ok: false,
      error: {
        code: 'invalid-container',
        message: 'a <tr> cannot stand alone in a frame, so nothing was written',
      },
    })
    const told: string[] = []

    const made = await extractElement('studio/home', KEY, BOX, {
      selection,
      live: createLiveStore(),
      send,
      notify: ({ title, description }) => told.push(title, description),
    })

    expect(made).toBeNull()
    expect(told).toEqual([
      'Nothing moved',
      'A <tr> cannot stand alone in a frame, so nothing was written.',
    ])
    expect(selection.getState().element).toEqual(KEY)
  })
})

describe('elementGhost', () => {
  const KEY = { frame: HERO.ref, index: 4, hash: HASH }
  const BOX = { x: 620.4, y: 79.6, width: 120.2, height: 0.3 }
  const treeWith = (
    element: Partial<TreeElement>,
    hash = HASH,
  ): ElementTree => ({
    ref: HERO.ref,
    hash,
    elements: [
      {
        index: 4,
        parent: null,
        tag: 'button',
        name: 'Buy now',
        textOnly: true,
        layout: 'block',
        round: false,
        placed: false,
        ...element,
      },
    ],
  })

  it('draws the whole-pixel box a hugging frame lands at', () => {
    expect(elementGhost(KEY, BOX, [HERO], null)).toEqual({
      box: { x: 620, y: 80, width: 120, height: 1 },
      name: null,
      hugging: 'both',
    })
  })

  it.each([
    ['its data-name', { named: true } as const, [HERO], 'buy-now'],
    ['its tag where its name is its text', {}, [HERO], 'button'],
    [
      'the next free name on a clash',
      { named: true } as const,
      [HERO, frameOf('buy-now')],
      'buy-now-2',
    ],
  ])('names the frame by %s', (_case, element, frames, name) => {
    expect(elementGhost(KEY, BOX, frames, treeWith(element)).name).toBe(name)
  })

  it('names nothing from a tree of other bytes', () => {
    const tree = treeWith({ named: true }, ANSWERED)

    expect(elementGhost(KEY, BOX, [HERO], tree).name).toBeNull()
  })
})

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
})

describe('moveElementTo', () => {
  const FIRST_DIV = { frame: HERO.ref, index: 4, hash: HASH }
  const SECOND_HASH = 'e'.repeat(64)

  function element(index: number, parent: number | null): TreeElement {
    return {
      index,
      parent,
      tag: 'div',
      name: 'div',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
    }
  }

  /** A main at 3 holding divs 4 to 7 under body at 2, at whichever bytes are asked for, since a move keeps that shape. */
  const tree = async (ref: string, hash: string): Promise<ElementTree> => ({
    ref,
    hash,
    elements: [
      element(3, null),
      element(4, 3),
      element(5, 3),
      element(6, 3),
      element(7, 3),
    ],
  })

  // Answers in turn with `data`, holding request `holdAt` until `release`.
  function answers(...data: unknown[]) {
    const sent: unknown[] = []
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let holdAt = 0
    const send: typeof fetch = async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)))
      const at = sent.length
      if (at === holdAt) await held
      return new Response(JSON.stringify({ ok: true, data: data[at - 1] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    const hold = (request: number) => (holdAt = request)
    return { sent, send, hold, release: () => release() }
  }

  it('sends the gap one place down among its siblings, then selects it where it landed', async () => {
    const selection = createSelectionStore()
    const { sent, send } = answers({ ref: HERO.ref, index: 5, hash: ANSWERED })

    const moved = await moveElementTo(
      'studio/home',
      FIRST_DIV,
      (place) => place + 1,
      { selection, live: createLiveStore(), send, tree },
    )

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 4, parent: 3, before: 6 },
    ])
    expect(moved).toEqual({ frame: HERO.ref, index: 5, hash: ANSWERED })
    expect(selection.getState().element).toEqual(moved)
  })

  it('nests the element last inside the element a drop names', async () => {
    const { sent, send } = answers({ ref: HERO.ref, index: 7, hash: ANSWERED })

    await moveElementTo('studio/home', FIRST_DIV, (place) => place, {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      tree,
      into: 7,
    })

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 4, parent: 7, before: null },
    ])
  })

  it('moves the element right after its parent, one level up', async () => {
    const { sent, send } = answers({ ref: HERO.ref, index: 7, hash: ANSWERED })

    await moveElementTo(
      'studio/home',
      { ...FIRST_DIV, index: 7 },
      (place) => place,
      {
        selection: createSelectionStore(),
        live: createLiveStore(),
        send,
        tree,
        after: 3,
      },
    )

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 7, parent: 2, before: null },
    ])
  })

  it('sends nothing for a nest into the element itself or what holds it already last', async () => {
    const { sent, send } = answers()
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      tree,
    }

    await moveElementTo('studio/home', FIRST_DIV, (place) => place, {
      ...deps,
      into: 4,
    })
    await moveElementTo(
      'studio/home',
      { ...FIRST_DIV, index: 7 },
      (place) => place,
      { ...deps, into: 3 },
    )

    expect(sent).toEqual([])
  })

  it('sends nothing and tells nothing for the first child moved up', async () => {
    const { sent, send } = answers()
    const told: string[] = []

    const moved = await moveElementTo(
      'studio/home',
      FIRST_DIV,
      (place) => place - 1,
      {
        selection: createSelectionStore(),
        live: createLiveStore(),
        send,
        tree,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual([])
  })

  it('sends a second move queued behind the first from the hash and index the first answered', async () => {
    const { sent, send } = answers(
      { ref: HERO.ref, index: 5, hash: ANSWERED },
      { ref: HERO.ref, index: 6, hash: SECOND_HASH },
    )
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      tree,
    }

    // Both go before the first answers, as two quick presses do.
    const [first, second] = await Promise.all([
      moveElementTo('studio/home', FIRST_DIV, (place) => place + 1, deps),
      moveElementTo('studio/home', FIRST_DIV, (place) => place + 1, deps),
    ])

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 4, parent: 3, before: 6 },
      { ref: HERO.ref, hash: ANSWERED, index: 5, parent: 3, before: 7 },
    ])
    expect(first).toEqual({ frame: HERO.ref, index: 5, hash: ANSWERED })
    expect(second).toEqual({ frame: HERO.ref, index: 6, hash: SECOND_HASH })
  })

  it('sends a third move pressed from where the first landed, while the second is in flight, from the second answer', async () => {
    const { sent, send, hold, release } = answers(
      { ref: HERO.ref, index: 5, hash: ANSWERED },
      { ref: HERO.ref, index: 6, hash: SECOND_HASH },
      { ref: HERO.ref, index: 7, hash: 'f'.repeat(64) },
    )
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      tree,
    }
    hold(2)

    // A held key: two presses go at once, and the third reads the selection the first answer left.
    const first = moveElementTo('studio/home', FIRST_DIV, (p) => p + 1, deps)
    const second = moveElementTo('studio/home', FIRST_DIV, (p) => p + 1, deps)
    const landed = await first
    if (!landed) throw new Error('The first move landed nothing')
    const third = moveElementTo('studio/home', landed, (p) => p + 1, deps)
    release()
    await Promise.all([second, third])

    expect(sent).toEqual([
      { ref: HERO.ref, hash: HASH, index: 4, parent: 3, before: 6 },
      { ref: HERO.ref, hash: ANSWERED, index: 5, parent: 3, before: 7 },
      { ref: HERO.ref, hash: SECOND_HASH, index: 6, parent: 3, before: null },
    ])
  })

  it('sends a move pressed from the bytes a style edit read, once the edit answered and before the tree caught up, from the hash the edit answered', async () => {
    const { sent, send } = answers(
      { ref: HERO.ref, index: 4, hash: ANSWERED },
      { ref: HERO.ref, index: 5, hash: SECOND_HASH },
    )
    const selection = createSelectionStore()
    let answered = () => {}
    const reached = new Promise<void>((resolve) => (answered = resolve))
    let caughtUp = () => {}
    const held = new Promise<void>((resolve) => (caughtUp = resolve))
    const picked = writeElement(
      'studio/home',
      FIRST_DIV,
      { kind: 'style', property: 'background-color', value: '#e02b2b' },
      {
        selection,
        send,
        notify: () => {},
        catchUp: () => {
          answered()
          return held
        },
      },
    )
    await reached

    // The Layers row still keys the element off the tree at the bytes the edit read.
    const moving = moveElementTo('studio/home', FIRST_DIV, (p) => p + 1, {
      selection,
      live: createLiveStore(),
      send,
      tree,
    })
    caughtUp()
    const [written, moved] = await Promise.all([picked, moving])

    expect(written).toBe(true)
    expect(sent[1]).toEqual({
      ref: HERO.ref,
      hash: ANSWERED,
      index: 4,
      parent: 3,
      before: 6,
    })
    expect(moved).toEqual({ frame: HERO.ref, index: 5, hash: SECOND_HASH })
  })

  it('refuses a frame another session holds and sends nothing', async () => {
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
    const { sent, send } = answers()
    const told: string[] = []

    const moved = await moveElementTo(
      'studio/home',
      FIRST_DIV,
      (place) => place + 1,
      {
        selection: createSelectionStore(),
        live,
        send,
        tree,
        notify: ({ description }) => told.push(description),
      },
    )

    expect(moved).toBeNull()
    expect(sent).toEqual([])
    expect(told).toEqual([
      'claude · studio is editing hero, so nothing was written.',
    ])
  })

  it("shows the server's refusal and keeps the element selected", async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', FIRST_DIV)
    const { send } = server(409, {
      ok: false,
      error: { code: 'invalid-placement', message: 'the parser would move it' },
    })
    const told: string[] = []

    const moved = await moveElementTo(
      'studio/home',
      FIRST_DIV,
      (place) => place + 1,
      {
        selection,
        live: createLiveStore(),
        send,
        tree,
        notify: ({ title, description }) =>
          told.push(`${title}: ${description}`),
      },
    )

    expect(moved).toBeNull()
    expect(told).toEqual([
      'Nothing moved: The parser would move it. The element stays where it was.',
    ])
    expect(selection.getState().element).toEqual(FIRST_DIV)
  })
})

describe('deleteElement', () => {
  const KEY = { frame: HERO.ref, index: 4, hash: HASH }

  it('sends the element and the hash it was selected at, then selects its frame', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, hash: ANSWERED },
    })

    const deleted = await deleteElement('studio/home', KEY, {
      selection,
      live: createLiveStore(),
      send,
    })

    expect(deleted).toBe(true)
    expect(sent).toEqual([{ ref: HERO.ref, index: 4, hash: HASH }])
    expect(selection.getState()).toMatchObject({
      frames: [HERO.ref],
      element: null,
    })
  })

  it('shows a refusal and keeps the element selected', async () => {
    const selection = createSelectionStore()
    selectElement(selection, 'studio/home', KEY)
    const notes: string[] = []
    const { send } = server(409, {
      ok: false,
      error: { code: 'stale-address', message: 'the file moved' },
    })

    const deleted = await deleteElement('studio/home', KEY, {
      selection,
      live: createLiveStore(),
      send,
      notify: (refusal) => void notes.push(refusal.title),
    })

    expect(deleted).toBe(false)
    expect(notes).toEqual(['Nothing deleted'])
    expect(selection.getState().element).toEqual(KEY)
  })
})

describe('flowOffInPlace', () => {
  const ROW_KEY = { frame: HERO.ref, index: 3, hash: HASH }
  const placementAt = (left: number, held: number | null = 452) => ({
    free: false,
    left,
    top: 10,
    width: 104,
    height: 67,
    inline: { width: '', height: '' },
    wordsLeft: null,
    lines: null,
    parentHeld: { width: held, height: null },
  })
  const BLOCK = [
    { property: 'display', value: 'block' },
    { property: 'gap', value: '' },
  ]

  it('writes the container and places each in-flow child where it renders, as one step', async () => {
    const { sent, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 6, hash: ANSWERED, sized: [] },
    })

    const placed = await flowOffInPlace(
      'studio/home',
      ROW_KEY,
      BLOCK,
      { height: 87 },
      {
        selection: createSelectionStore(),
        live: createLiveStore(),
        send,
        read: async () =>
          [10, 184, 358].map((left, at) => ({
            key: { ...ROW_KEY, index: 4 + at },
            placement: placementAt(left),
          })),
      },
    )

    expect(placed).toBe(true)
    expect(sent).toEqual([
      {
        ref: HERO.ref,
        hash: HASH,
        places: [10, 184, 358].map((left, at) => ({
          index: 4 + at,
          spot: { left, top: 10, width: 104, height: 67 },
        })),
        styles: {
          index: 3,
          declarations: [...BLOCK, { property: 'height', value: '87px' }],
        },
      },
    ])
  })

  it('sends nothing and answers null for a container holding no child in the flow', async () => {
    const { sent, send } = server(200, { ok: true, data: {} })

    const placed = await flowOffInPlace(
      'studio/home',
      ROW_KEY,
      BLOCK,
      {},
      {
        send,
        read: async () => [],
      },
    )

    expect(placed).toBeNull()
    expect(sent).toEqual([])
  })

  it('reads the in-flow children of a live row as the frame renders them', async () => {
    await mount(ROW)
    const tree: ElementTree = {
      ref: HERO.ref,
      hash: HASH,
      elements: [3, 4, 5].map((index) => ({
        index,
        parent: index === 3 ? null : 3,
        tag: 'div',
        name: 'div',
        textOnly: false,
        layout: index === 3 ? 'row' : 'block',
        round: false,
        placed: false,
      })),
    }

    const children = await renderedChildren(ROW_KEY, async () => tree)

    expect(
      children?.map(({ key, placement }) => [key.index, placement.left]),
    ).toEqual([
      [4, 0],
      [5, 100],
    ])
  })
})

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

describe('fileFrameName', () => {
  it.each([
    ['showcase.mp4', 'showcase'],
    ['clips/My Clip (1).mp4', 'My-Clip-1'],
    ['intro.final.png', 'intro.final'],
    ['_draft.png', 'draft'],
    ['(1).png', '1'],
    ['日本.png', 'frame'],
    [`${'a'.repeat(80)}.png`, 'a'.repeat(56)],
  ])('names a frame for %s as %s', (path, name) => {
    expect(fileFrameName(path)).toBe(name)
  })
})

describe('placeFileFrame', () => {
  const VIDEO = {
    project: 'studio',
    path: 'showcase.mp4',
    kind: 'video',
  } as const
  const added = (name: string) => frameOf(name)

  function calls() {
    const sent: unknown[][] = []
    return {
      sent,
      addFrame: async (...args: unknown[]) => {
        sent.push(args)
        return added(String(args[0]).split('/').at(-1) ?? '')
      },
    }
  }

  it('adds a frame the media size centered on the point, holding the file', async () => {
    const structure = calls()
    const selection = createSelectionStore()

    await placeFileFrame('studio/home', [], { x: 1000, y: 500 }, VIDEO, {
      measure: async () => ({ width: 640, height: 360 }),
      selection,
      calls: structure,
    })

    expect(structure.sent).toEqual([
      [
        'studio/home/showcase',
        { width: 640, height: 360 },
        680,
        320,
        'showcase.mp4',
      ],
    ])
    expect(selection.getState().frames).toEqual([added('showcase').ref])
  })

  it('takes the next free name on a second drop of the same file', async () => {
    const structure = calls()

    await placeFileFrame(
      'studio/home',
      [frameOf('showcase')],
      { x: 0, y: 0 },
      VIDEO,
      {
        measure: async () => ({ width: 640, height: 360 }),
        selection: createSelectionStore(),
        calls: structure,
      },
    )

    expect(structure.sent[0]?.[0]).toBe('studio/home/showcase-2')
  })

  it('lands a file whose size never came at the fallback size', async () => {
    const structure = calls()

    await placeFileFrame('studio/home', [], { x: 120, y: 67.5 }, VIDEO, {
      measure: async () => null,
      selection: createSelectionStore(),
      calls: structure,
    })

    expect(structure.sent[0]?.slice(1, 4)).toEqual([
      { width: 240, height: 135 },
      0,
      0,
    ])
  })

  it('gives an audio the width alone, so its frame hugs the player', async () => {
    const structure = calls()

    await placeFileFrame(
      'studio/home',
      [],
      { x: 150, y: 27 },
      { project: 'studio', path: 'voice.ogg', kind: 'audio' },
      {
        measure: async () => ({ width: 300, height: 54 }),
        selection: createSelectionStore(),
        calls: structure,
      },
    )

    expect(structure.sent[0]?.[1]).toEqual({ width: 300 })
  })

  it('selects nothing and answers null once the add is refused', async () => {
    const selection = createSelectionStore()

    const placed = await placeFileFrame(
      'studio/home',
      [],
      { x: 0, y: 0 },
      VIDEO,
      {
        measure: async () => ({ width: 640, height: 360 }),
        selection,
        calls: {
          addFrame: async () => {
            throw new Error('assets/showcase.mp4 is not a file')
          },
        },
      },
    )

    expect(placed).toBeNull()
    expect(selection.getState().frames).toEqual([])
  })
})

describe('placeAtCenter', () => {
  const PHOTO = { project: 'studio', path: 'photo.png', kind: 'image' } as const

  /** Places PHOTO at the center of a view over 0, 0 to 1000, 800 on a page holding `frames`, answering the box sent. */
  async function landing(
    frames: Parameters<typeof pageOf>[0],
    claims: Record<string, Claim> = {},
  ) {
    const live = createLiveStore()
    live.setState({ board: boardOf(pageOf(frames)), claims })
    const sent: unknown[][] = []
    await placeAtCenter(PHOTO, {
      live,
      view: {
        page: () => 'studio/home',
        visible: () => ({ x: 0, y: 0, width: 1000, height: 800 }),
      },
      measure: async () => ({ width: 200, height: 100 }),
      selection: createSelectionStore(),
      calls: {
        addFrame: async (...args: unknown[]) => {
          sent.push(args)
          return frameOf('photo')
        },
      },
    })
    const [, size, x, y] = sent[0] ?? []
    return { size, x, y }
  }

  it('lands at the center of the view on bare canvas', async () => {
    expect(await landing([])).toEqual({
      size: { width: 200, height: 100 },
      x: 400,
      y: 350,
    })
  })

  it('slides right past a frame under the center, the gap clear of it', async () => {
    const under = frameOf('desktop', {
      box: { x: 200, y: 200, width: 600, height: 400 },
    })

    // The desktop frame ends at 800, so the photo lands the 80 px gap past it.
    expect(await landing([under])).toMatchObject({ x: 880, y: 350 })
  })

  it('lands past the last of a run of frames each blocking the next spot', async () => {
    const frames = [
      frameOf('desktop', { box: { x: 200, y: 200, width: 600, height: 400 } }),
      frameOf('tablet', { box: { x: 900, y: 300, width: 300, height: 400 } }),
      frameOf('phone', { box: { x: 1250, y: 0, width: 100, height: 900 } }),
    ]

    expect(await landing(frames)).toMatchObject({ x: 1430, y: 350 })
  })

  it('stays put beside a frame it does not overlap', async () => {
    const aside = frameOf('aside', {
      box: { x: 0, y: 500, width: 1000, height: 300 },
    })

    expect(await landing([aside])).toMatchObject({ x: 400, y: 350 })
  })

  it("slides past a frame an agent reserved but hasn't written yet", async () => {
    const reserved: Claim = {
      frame: 'studio/home/pricing',
      session: 'agent-1',
      agent: 'claude',
      tag: 'drawing',
      claimedAt: '2026-12-09T00:00:00.000Z',
      expiresAt: '2026-12-10T00:00:00.000Z',
      box: { x: 300, y: 250, width: 400, height: 300 },
    }

    expect(await landing([], { [reserved.frame]: reserved })).toMatchObject({
      x: 780,
      y: 350,
    })
  })
})

describe('placeInFrame', () => {
  const PHOTO = { project: 'studio', path: 'photo.png', kind: 'image' } as const
  const LANDED = { ref: HERO.ref, index: 3, hash: ANSWERED }
  const WHOLE = { x: 0, y: 0, width: 1000, height: 800 }

  /** A canvas showing this area of `studio/home`, over a board holding `frames`. */
  function canvas(visible = WHOLE, frames = [HERO], page = 'studio/home') {
    const live = createLiveStore()
    live.setState({ board: boardOf(pageOf(frames)) })
    return {
      live,
      view: { page: () => page, visible: () => visible },
      selection: createSelectionStore(),
      mode: createModeStore(1280),
      measure: async () => ({ width: 40, height: 20 }),
    }
  }

  it('lands at the center of the part of the frame in view, then selects it', async () => {
    const container = await mount('')
    const deps = canvas({ x: 300, y: 0, width: 1000, height: 250 })
    const { sent, send } = server(200, { ok: true, data: LANDED })

    const placed = await placeInFrame(HERO.ref, PHOTO, {
      ...deps,
      container,
      send,
    })

    // In view are x 300 to 500 and y 50 to 250 on the board, under a frame at 100, 50.
    expect(sent).toMatchObject([
      {
        ref: HERO.ref,
        at: { left: 300, top: 100 },
        element: { kind: 'asset', path: 'photo.png', width: 40, height: 20 },
      },
    ])
    expect(placed).toEqual({ frame: HERO.ref, index: 3, hash: ANSWERED })
    expect(deps.selection.getState().element?.index).toBe(3)
  })

  it('lands in the named frame under one stacked above it', async () => {
    const container = await mount('')
    const cover = frameOf('cover', { box: HERO.box, order: 5 })
    const { sent, send } = server(200, { ok: true, data: LANDED })

    await placeInFrame(HERO.ref, PHOTO, {
      ...canvas(WHOLE, [HERO, cover]),
      container,
      send,
    })

    expect(sent).toMatchObject([{ ref: HERO.ref }])
  })

  it('answers null with nothing sent for a frame with no live page', async () => {
    layer = document.createElement('div')
    document.body.append(layer)
    const { sent, send } = server(200, { ok: true, data: LANDED })

    const placed = await placeInFrame(HERO.ref, PHOTO, {
      ...canvas(),
      container: layer,
      send,
    })

    expect(placed).toBeNull()
    expect(sent).toEqual([])
  })

  it('answers null with nothing sent for a frame out of view', async () => {
    const container = await mount('')
    const { sent, send } = server(200, { ok: true, data: LANDED })

    const placed = await placeInFrame(HERO.ref, PHOTO, {
      ...canvas({ x: 2000, y: 0, width: 400, height: 400 }),
      container,
      send,
    })

    expect(placed).toBeNull()
    expect(sent).toEqual([])
  })

  it('answers null with nothing sent for a frame of a page the canvas left', async () => {
    const container = await mount('')
    const { sent, send } = server(200, { ok: true, data: LANDED })

    const placed = await placeInFrame(HERO.ref, PHOTO, {
      ...canvas(WHOLE, [HERO], 'studio/about'),
      container,
      send,
    })

    expect(placed).toBeNull()
    expect(sent).toEqual([])
  })
})

const GHOST_FRAME = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})

/** The gap under a point in `GHOST_FRAME`, free unless `flow` says the container lays out flex or grid. */
function gapIn(flow: boolean): FrameGap {
  const gap: Gap = {
    parent: 2,
    before: null,
    row: false,
    flow,
    origin: { x: 0, y: 0 },
    room: 400,
    line: { x: 0, y: 120, width: 400, height: 0 },
  }
  return { frame: GHOST_FRAME, hash: 'c'.repeat(64), gap }
}

describe('ghostFor', () => {
  it('puts a Text box at the pointer in a free frame', () => {
    expect(ghostFor('text', { x: 300, y: 200 }, gapIn(false))).toEqual({
      kind: 'text',
      x: 300,
      y: 200,
    })
  })

  it('centers a clicked shape on the pointer at the side it lands at', () => {
    expect(ghostFor('ellipse', { x: 300, y: 200 }, gapIn(false))).toEqual({
      kind: 'ellipse',
      x: 250,
      y: 150,
      width: 100,
      height: 100,
    })
  })

  it('fits a file to the frame past the pointer as its drop would', () => {
    expect(
      ghostFor('asset', { x: 460, y: 80 }, gapIn(false), {
        width: 1023,
        height: 768,
      }),
    ).toEqual({ kind: 'asset', x: 460, y: 80, width: 40, height: 30 })
  })

  it('draws nothing over a flow container, where the line shows the gap', () => {
    expect(ghostFor('text', { x: 300, y: 200 }, gapIn(true))).toBeNull()
  })

  it('draws nothing for a divider, which always joins the flow', () => {
    expect(ghostFor('divider', { x: 300, y: 200 }, gapIn(false))).toBeNull()
  })
})
