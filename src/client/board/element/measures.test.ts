import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BRIDGE_TAG } from '@/shared/frame-bridge/messages'
import type { FrameRecord } from '@/shared/records/list'
import { BRIDGE } from '@/test/frame-bridge'

import { onBoardClock, request } from '../bridge/channel'
import { holdShown, shownHashOf } from '../bridge/shown'
import { stampRenderedHash } from '../frame-dom'
import { previewMove } from '../place/gap'
import {
  heldGhost,
  heldMeasures,
  holdAtPaint,
  useGhosts,
  useMeasures,
} from './measures'

const HASH = 'c'.repeat(64)
const NEXT = 'd'.repeat(64)
const FRAME = 'studio/home/hero'

let container: HTMLDivElement | undefined

afterEach(() => {
  vi.useRealTimers()
  container?.remove()
  container = undefined
})

/** A canvas layer holding one live frame showing `body`, once its bridge announced its bytes. Indices: html 0, head 1, body 2. */
async function mount(body: string): Promise<{
  layer: HTMLDivElement
  iframe: HTMLIFrameElement
}> {
  container = document.createElement('div')
  const frame = document.createElement('div')
  frame.dataset.frame = FRAME
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'width:400px;height:300px;border:0'
  frame.append(iframe)
  container.append(frame)
  document.body.append(container)
  iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}</style>${BRIDGE}</head><body>${body}</body></html>`
  await expect.poll(() => shownHashOf(iframe)).toBe(HASH)
  return { layer: container, iframe }
}

const BOX =
  '<div style="position:absolute;left:10px;top:20px;width:100px;height:50px"></div>'

describe('useMeasures', () => {
  it('holds what the frame pushes for the selection', async () => {
    const { layer } = await mount(BOX)
    const keys = [{ frame: FRAME, index: 3, hash: HASH }]

    const { result } = renderHook(() => useMeasures(layer, keys))

    await expect
      .poll(() => result.current?.[0]?.box)
      .toEqual({ x: 10, y: 20, width: 100, height: 50 })
    expect(heldMeasures(keys)?.[0]?.placed).toEqual({ left: 10, top: 20 })
  })

  it('takes a push after a resize', async () => {
    const { layer, iframe } = await mount(BOX)
    const keys = [{ frame: FRAME, index: 3, hash: HASH }]
    const { result } = renderHook(() => useMeasures(layer, keys))
    await expect.poll(() => result.current?.[0]?.box.width).toBe(100)

    iframe.contentDocument
      ?.querySelector<HTMLElement>('body > div')
      ?.style.setProperty('width', '140px')

    await expect.poll(() => result.current?.[0]?.box.width).toBe(140)
  })

  it('drops what it held once the frame is restamped past the key', async () => {
    const { layer, iframe } = await mount(BOX)
    const keys = [{ frame: FRAME, index: 3, hash: HASH }]
    const { result } = renderHook(() => useMeasures(layer, keys))
    await expect.poll(() => result.current).not.toBeNull()

    await request(iframe, 'restamp', { hash: NEXT })
    iframe.contentDocument
      ?.querySelector<HTMLElement>('body > div')
      ?.style.setProperty('width', '140px')
    // The frame answers a later request after every push it sent first.
    await request(iframe, 'element-box', { index: 3, hash: NEXT })

    expect(result.current).toBeNull()
    expect(heldMeasures(keys)).toBeNull()
  })

  it('measures the key a restamp moves the page to, as a write that lands without a reload does', async () => {
    const { layer, iframe } = await mount(BOX)
    const keys = [{ frame: FRAME, index: 3, hash: NEXT }]
    const { result } = renderHook(() => useMeasures(layer, keys))

    stampRenderedHash(iframe, NEXT)

    await expect.poll(() => result.current?.[0]?.box.width).toBe(100)
  })

  it('holds what a busy frame replies past the reply wait', async () => {
    container = document.createElement('div')
    const frame = document.createElement('div')
    frame.dataset.frame = FRAME
    const iframe = document.createElement('iframe')
    frame.append(iframe)
    container.append(frame)
    const loaded = new Promise((resolve) =>
      iframe.addEventListener('load', resolve, { once: true }),
    )
    iframe.srcdoc = '<!doctype html><html><head></head><body></body></html>'
    document.body.append(container)
    await loaded
    const view = iframe.contentWindow as Window & {
      eval: (code: string) => unknown
    }
    const sent = new Promise<string>((resolve) =>
      view.addEventListener(
        'message',
        (event: MessageEvent<{ id: string }>) => resolve(event.data.id),
        { once: true },
      ),
    )
    holdShown(iframe, HASH)
    const keys = [{ frame: FRAME, index: 3, hash: HASH }]
    vi.useFakeTimers()
    const { result } = renderHook(() => useMeasures(container ?? null, keys))
    const id = await sent

    await vi.advanceTimersByTimeAsync(8000)
    vi.useRealTimers()
    const member = {
      index: 3,
      box: { x: 10, y: 20, width: 100, height: 50 },
      read: null,
      placed: null,
      nested: false,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    }
    const reply = {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: [member],
    }
    view.eval(`parent.postMessage(${JSON.stringify(reply)}, '*')`)

    await expect.poll(() => result.current?.[0]?.box).toEqual(member.box)
  })

  it('holds nothing for keys read from other bytes', async () => {
    const { layer, iframe } = await mount(BOX)
    const keys = [{ frame: FRAME, index: 3, hash: NEXT }]

    const { result } = renderHook(() => useMeasures(layer, keys))
    await request(iframe, 'element-box', { index: 3, hash: HASH })

    expect(result.current).toBeNull()
  })
})

describe('drag steps in quick succession', () => {
  /** A flex column at 3 holding two 50 px rows, the first at 4 and the second at 5. */
  const COLUMN =
    '<div style="display:flex;flex-direction:column;width:200px"><div style="height:50px"></div><div style="height:50px"></div></div>'
  const FIRST = { frame: FRAME, index: 4, hash: HASH }
  const SECOND = { frame: FRAME, index: 5, hash: HASH }
  const FRAMES = [
    { ref: FRAME, box: { x: 0, y: 0, width: 400, height: 300 } } as FrameRecord,
  ]

  /** Resolves once a waiting step's paint is past, when the board has taken its measure or dropped it. */
  async function paintPast(iframe: HTMLIFrameElement, at: number | undefined) {
    if (at === undefined) throw new Error('The step named no paint')
    const shows = onBoardClock(iframe, at)
    const next = () => new Promise<number>(requestAnimationFrame)
    while ((await next()) < shows);
    await next()
  }

  it('keeps the place a reorder drew over a step still waiting on its paint', async () => {
    const { layer, iframe } = await mount(COLUMN)
    const { result } = renderHook(() => useMeasures(layer, [FIRST]))
    await expect.poll(() => result.current?.[0]?.box.y).toBe(0)

    const still = previewMove(layer, FRAMES, { x: 100, y: 30 }, FIRST)
    await previewMove(layer, FRAMES, { x: 100, y: 95 }, FIRST)
    await paintPast(iframe, (await still)?.at)

    expect(result.current?.[0]?.box.y).toBe(50)
  })

  it('holds a waiting step past a newer step of another element', async () => {
    const { layer, iframe } = await mount(COLUMN)
    const keys = [FIRST, SECOND]
    const { result } = renderHook(() => useMeasures(layer, keys))
    await expect.poll(() => result.current?.length).toBe(2)
    const [first, second] = result.current ?? []
    if (!first || !second) throw new Error('The rows went unmeasured')

    // Handed in as answers, since a row the frame moved would push its measure too.
    const waiting = holdAtPaint(FRAME, iframe, {
      hash: HASH,
      measure: { ...first, box: { ...first.box, x: 12 } },
      at: performance.now(),
    })
    await holdAtPaint(FRAME, iframe, {
      hash: HASH,
      measure: { ...second, box: { ...second.box, x: 34 } },
    })
    await waiting

    expect(result.current?.map(({ box }) => box.x)).toEqual([12, 34])
  })
})

describe('useGhosts', () => {
  it("holds a frame's elements past its edge with their offsets", async () => {
    const { layer } = await mount(
      '<div style="position:absolute;left:350px;top:20px;width:100px;height:50px"></div>',
    )

    const { result } = renderHook(() => useGhosts(layer, FRAME))

    await expect
      .poll(() => result.current?.ghosts.map(({ index }) => index))
      .toEqual([3])
    expect(heldGhost({ frame: FRAME, index: 3, hash: HASH })?.placed).toEqual({
      left: 350,
      top: 20,
    })
  })

  it('lets go of a frame once no caller follows it', async () => {
    const { layer } = await mount(
      '<div style="position:absolute;left:350px;top:20px;width:100px;height:50px"></div>',
    )
    const { result, unmount } = renderHook(() => useGhosts(layer, FRAME))
    await expect.poll(() => result.current).not.toBeNull()

    unmount()

    expect(heldGhost({ frame: FRAME, index: 3, hash: HASH })).toBeNull()
  })
})
