import { afterEach, describe, expect, it, vi } from 'vitest'

import { BRIDGE_TAG } from '@/shared/frame-bridge/messages'

import { follow, onBoardClock, request, subscribe } from './channel'

const HASH = 'c'.repeat(64)
const BRIDGE =
  '<script data-frameboard type="module" src="/src/frame-bridge/main.ts"></script>'

let frames: HTMLIFrameElement[] = []

afterEach(() => {
  vi.useRealTimers()
  for (const frame of frames) frame.remove()
  frames = []
})

/** An iframe showing `head` and `body`, resolved once it has loaded. */
async function mount(head: string, body = ''): Promise<HTMLIFrameElement> {
  const iframe = document.createElement('iframe')
  frames.push(iframe)
  const loaded = new Promise<void>((resolve) =>
    iframe.addEventListener('load', () => resolve(), { once: true }),
  )
  iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}"></style>${head}</head><body style="margin:0">${body}</body></html>`
  document.body.append(iframe)
  await loaded
  return iframe
}

/** Posts `message` to the board from the frame's own realm, as a script the frame carries would. */
function postFrom(iframe: HTMLIFrameElement, message: unknown): void {
  const view = iframe.contentWindow as
    | (Window & { eval: (code: string) => unknown })
    | null
  view?.eval(`parent.postMessage(${JSON.stringify(message)}, '*')`)
}

/** The id of the next message the frame receives. */
function nextRequestId(iframe: HTMLIFrameElement): Promise<string> {
  return new Promise((resolve) =>
    iframe.contentWindow?.addEventListener(
      'message',
      (event: MessageEvent<{ id: string }>) => resolve(event.data.id),
      { once: true },
    ),
  )
}

describe('request', () => {
  it("answers with the frame bridge's reply", async () => {
    const iframe = await mount(
      BRIDGE,
      '<h1 style="margin:0;height:20px">Hi</h1>',
    )

    const box = await request(iframe, 'element-box', { index: 3, hash: HASH })

    expect(box).toMatchObject({ left: 0, top: 0, bottom: 20 })
  })

  it('answers null for a request the frame refuses', async () => {
    const iframe = await mount(BRIDGE)

    const box = await request(iframe, 'element-box', { index: -1, hash: HASH })

    expect(box).toBeNull()
  })

  it('answers null once a frame with no bridge never replies', async () => {
    const iframe = await mount('')
    vi.useFakeTimers()

    const answer = request(iframe, 'element-box', { index: 3, hash: HASH })
    await vi.advanceTimersByTimeAsync(5000)

    await expect(answer).resolves.toBeNull()
  })

  it('answers with a reply a slow frame sends seconds later', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    vi.useFakeTimers()

    const answer = request(asked, 'element-box', { index: 3, hash: HASH })
    const id = await sent
    await vi.advanceTimersByTimeAsync(3000)
    const value = { left: 0, top: 0, right: 10, bottom: 20 }
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'reply', id, ok: true, value })

    await expect(answer).resolves.toEqual(value)
  })

  it('answers null for a reply its schema refuses', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)

    const answer = request(asked, 'element-box', { index: 3, hash: HASH })
    const id = await sent
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'reply', id, ok: true, value: 1 })

    await expect(answer).resolves.toBeNull()
  })

  it('ignores a reply from a window it never asked', async () => {
    const asked = await mount('')
    const other = await mount('')
    const sent = nextRequestId(asked)
    vi.useFakeTimers()

    const answer = request(asked, 'element-box', { index: 3, hash: HASH })
    const id = await sent
    postFrom(other, { tag: BRIDGE_TAG, kind: 'reply', id, ok: true, value: 1 })
    await vi.advanceTimersByTimeAsync(5000)

    await expect(answer).resolves.toBeNull()
  })

  it('ignores a reply under an id it never sent', async () => {
    const asked = await mount('')
    vi.useFakeTimers()

    const answer = request(asked, 'element-box', { index: 3, hash: HASH })
    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id: 'made-up',
      ok: true,
      value: 1,
    })
    await vi.advanceTimersByTimeAsync(5000)

    await expect(answer).resolves.toBeNull()
  })
})

/** Resolves once the frame's `drained` marker, posted after everything before it, reaches the board. */
function untilDrained(): Promise<void> {
  return new Promise<void>((resolve) => {
    const done = (event: MessageEvent) => {
      if (event.data !== 'drained') return
      window.removeEventListener('message', done)
      resolve()
    }
    window.addEventListener('message', done)
  })
}

const BEFORE = { kind: 'commit', text: 'Hi', breaks: false }
const AFTER = { kind: 'closed' }

describe('subscribe', () => {
  it('delivers no push once the frame closes the subscription', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    const pushes: unknown[] = []
    const subscription = subscribe(
      asked,
      'text-edit',
      { index: 3, hash: HASH },
      (value) => pushes.push(value),
    )
    const id = await sent
    const drained = new Promise<void>((resolve) => {
      const done = (event: MessageEvent) => {
        if (event.data !== 'drained') return
        window.removeEventListener('message', done)
        resolve()
      }
      window.addEventListener('message', done)
    })

    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: true,
    })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'push', id, value: BEFORE })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'close', id })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'push', id, value: AFTER })
    postFrom(asked, 'drained')
    await drained

    await expect(subscription.opened).resolves.toBe(true)
    expect(pushes).toEqual([BEFORE])
  })

  it('drops a push in a shape its op never pushes', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    const pushes: unknown[] = []
    subscribe(asked, 'text-edit', { index: 3, hash: HASH }, (value) =>
      pushes.push(value),
    )
    const id = await sent
    const drained = untilDrained()

    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: true,
    })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'push', id, value: 'typed' })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'push', id, value: AFTER })
    postFrom(asked, 'drained')
    await drained

    expect(pushes).toEqual([AFTER])
  })
})

const MEASURED = [
  {
    index: 3,
    box: { x: 0, y: 0, width: 10, height: 20 },
    read: null,
    placed: null,
    nested: false,
    margin: { top: 0, right: 0, bottom: 0, left: 0 },
  },
]

describe('follow', () => {
  it('hands a reply a busy frame sends past the reply wait', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    const values: unknown[] = []
    vi.useFakeTimers()

    follow(asked, 'measure', { hash: HASH, indexes: [3] }, (value) =>
      values.push(value),
    )
    const id = await sent
    await vi.advanceTimersByTimeAsync(8000)
    const drained = untilDrained()
    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: MEASURED,
    })
    postFrom(asked, 'drained')
    await drained

    expect(values).toEqual([MEASURED])
  })

  it('hands each push after a late reply', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    const values: unknown[] = []
    vi.useFakeTimers()

    follow(asked, 'measure', { hash: HASH, indexes: [3] }, (value) =>
      values.push(value),
    )
    const id = await sent
    await vi.advanceTimersByTimeAsync(8000)
    const drained = untilDrained()
    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: null,
    })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'push', id, value: MEASURED })
    postFrom(asked, 'drained')
    await drained

    expect(values).toEqual([null, MEASURED])
  })

  it('hands null for a request the frame refuses', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    const values: unknown[] = []

    follow(asked, 'measure', { hash: HASH, indexes: [3] }, (value) =>
      values.push(value),
    )
    const id = await sent
    const drained = untilDrained()
    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: false,
      error: 'no such element',
    })
    postFrom(asked, 'drained')
    await drained

    expect(values).toEqual([null])
  })

  it('hands nothing once its caller closes it', async () => {
    const asked = await mount('')
    const sent = nextRequestId(asked)
    const values: unknown[] = []
    const close = follow(
      asked,
      'measure',
      { hash: HASH, indexes: [3] },
      (value) => values.push(value),
    )
    const id = await sent

    close()
    const drained = untilDrained()
    postFrom(asked, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: MEASURED,
    })
    postFrom(asked, { tag: BRIDGE_TAG, kind: 'push', id, value: MEASURED })
    postFrom(asked, 'drained')
    await drained

    expect(values).toEqual([])
  })
})

describe('onBoardClock', () => {
  const HOUR = 3_600_000
  const BOX = { left: 0, top: 0, right: 10, bottom: 20 }

  /** Answers one request as a page whose clock runs `skew` ahead would, after a crossing of `crossing` ms. */
  async function answerFrom(
    iframe: HTMLIFrameElement,
    skew: number,
    crossing = 0,
  ) {
    const asked = nextRequestId(iframe)
    const answer = request(iframe, 'element-box', { index: 3, hash: HASH })
    const id = await asked
    postFrom(iframe, {
      tag: BRIDGE_TAG,
      kind: 'reply',
      id,
      ok: true,
      value: BOX,
      sent: performance.now() + skew - crossing,
    })
    await answer
  }

  it.each([
    ['beside the board', 0],
    ['an hour ahead, as a stepped wall clock leaves one', HOUR],
    ['an hour behind', -HOUR],
  ])('reads a moment of a frame whose clock is %s', async (_case, skew) => {
    const iframe = await mount('')

    await answerFrom(iframe, skew)

    const now = performance.now()
    expect(Math.abs(onBoardClock(iframe, now + skew) - now)).toBeLessThan(10)
  })

  it('keeps the quickest message, whose crossing hides the least of the gap', async () => {
    const iframe = await mount('')
    await answerFrom(iframe, HOUR)

    await answerFrom(iframe, HOUR, 80)

    const now = performance.now()
    expect(Math.abs(onBoardClock(iframe, now + HOUR) - now)).toBeLessThan(10)
  })

  it('reads the clock afresh once another page shows in the frame', async () => {
    const iframe = await mount('')
    await answerFrom(iframe, HOUR)

    // A page starts its clock at 0, so its gap is the larger one.
    postFrom(iframe, {
      tag: BRIDGE_TAG,
      kind: 'shown',
      page: 'p2',
      hash: HASH,
      sent: performance.now() - HOUR,
    })

    await expect
      .poll(() => {
        const now = performance.now()
        return Math.abs(onBoardClock(iframe, now - HOUR) - now) < 10
      })
      .toBe(true)
  })
})
