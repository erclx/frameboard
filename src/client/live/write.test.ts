import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Claim } from '@/shared/records/claims'

import { liveStore, receiveClaims } from './store'
import { BoardWriteError, trackTurn, writeBoard, writesLanded } from './write'

function answering(status: number, body: unknown): typeof fetch {
  return async () => Response.json(body, { status })
}

describe('writeBoard', () => {
  beforeEach(() => {
    liveStore.setState({ canWrite: true })
  })

  it('posts the body as JSON and resolves the envelope data', async () => {
    const seen: { path: string; init: RequestInit | undefined }[] = []
    const send: typeof fetch = async (path, init) => {
      seen.push({ path: String(path), init })
      return Response.json({ ok: true, data: { opened: true } })
    }

    const data = await writeBoard('/api/open', { a: 1 }, 'POST', send)

    expect(data).toEqual({ opened: true })
    expect(seen).toHaveLength(1)
    expect(seen[0]?.path).toBe('/api/open')
    expect(seen[0]?.init).toMatchObject({
      method: 'POST',
      body: '{"a":1}',
      headers: { 'content-type': 'application/json' },
    })
    expect(liveStore.getState().canWrite).toBe(true)
  })

  it('sends a FormData body as given with no content-type header', async () => {
    const form = new FormData()
    form.append('files', new File(['x'], 'a.png'))
    let init: RequestInit | undefined
    const send: typeof fetch = async (_path, sent) => {
      init = sent
      return Response.json({ ok: true, data: null })
    }

    await writeBoard('/api/projects/p/assets', form, 'POST', send)

    expect(init?.body).toBe(form)
    expect(init?.headers).toBeUndefined()
  })

  it('uses the method it is given', async () => {
    let method = ''
    const send: typeof fetch = async (_path, init) => {
      method = init?.method ?? ''
      return Response.json({ ok: true, data: null })
    }

    await writeBoard('/api/thing', {}, 'DELETE', send)

    expect(method).toBe('DELETE')
  })

  it('marks the tab read-only on a 401 and throws the error', async () => {
    const send = answering(401, {
      ok: false,
      error: { code: 'unauthorized', message: 'Writes need the board key.' },
    })

    await expect(
      writeBoard('/api/open', {}, 'POST', send),
    ).rejects.toMatchObject({
      code: 'unauthorized',
      message: 'Writes need the board key.',
    })
    expect(liveStore.getState().canWrite).toBe(false)
  })

  it('throws an error envelope and keeps the tab writing on another status', async () => {
    const send = answering(400, {
      ok: false,
      error: { code: 'usage', message: 'Send a ref.' },
    })

    const failure = writeBoard('/api/show', {}, 'POST', send)

    await expect(failure).rejects.toBeInstanceOf(BoardWriteError)
    await expect(failure).rejects.toMatchObject({ code: 'usage' })
    expect(liveStore.getState().canWrite).toBe(true)
  })

  it('carries the error envelope details on the error', async () => {
    const send = answering(409, {
      ok: false,
      error: {
        code: 'frame-claimed',
        message: 'claude · webapp is editing webapp/home/hero.',
        details: {
          frame: 'webapp/home/hero',
          expiresAt: '2026-10-19T10:05:00.000Z',
        },
      },
    })

    await expect(
      writeBoard('/api/frame/rename', {}, 'POST', send),
    ).rejects.toMatchObject({
      code: 'frame-claimed',
      details: {
        frame: 'webapp/home/hero',
        expiresAt: '2026-10-19T10:05:00.000Z',
      },
    })
  })

  it('throws when the answer is not an envelope', async () => {
    const send: typeof fetch = async () =>
      new Response('bad gateway', { status: 502 })

    await expect(
      writeBoard('/api/open', {}, 'POST', send),
    ).rejects.toMatchObject({
      code: 'internal',
    })
  })
})

describe('writesLanded', () => {
  /** A write whose answer waits until the test gives it. */
  function heldWrite(path = '/api/frame/fit') {
    let answer: (response: Response) => void = () => {}
    let drop: (error: Error) => void = () => {}
    const response = new Promise<Response>((resolve, reject) => {
      answer = resolve
      drop = reject
    })
    const sent = writeBoard(path, {}, 'POST', () => response).then(
      () => {},
      () => {},
    )
    return {
      land: () => {
        answer(Response.json({ ok: true, data: null }))
        return sent
      },
      refuse: () => {
        const error = { code: 'usage', message: 'Send a ref.' }
        answer(Response.json({ ok: false, error }, { status: 400 }))
        return sent
      },
      lose: () => {
        drop(new TypeError('Failed to fetch'))
        return sent
      },
    }
  }

  /** What the wait answered, undefined while it holds. */
  function watched() {
    const wait: { landed?: boolean } = {}
    void writesLanded().then((landed) => {
      wait.landed = landed
    })
    return wait
  }

  const turn = () => new Promise((resolve) => setTimeout(resolve, 5))

  it('answers yes with no write out', async () => {
    expect(await writesLanded()).toBe(true)
  })

  it('ends with the last of two writes', async () => {
    const first = heldWrite()
    const second = heldWrite()
    const wait = watched()

    await first.land()
    await turn()
    expect(wait.landed).toBeUndefined()
    await second.land()

    await expect.poll(() => wait.landed).toBe(true)
  })

  it('starts over for a write sent as another lands', async () => {
    const first = heldWrite()
    let second: ReturnType<typeof heldWrite> | undefined
    const wait = watched()

    // A queue sends its next write a few promise turns after the last one answers.
    await first
      .land()
      .then(() => {})
      .then(() => {})
      .then(() => {})
      .then(() => {
        second = heldWrite()
      })
    await turn()
    expect(wait.landed).toBeUndefined()
    await second?.land()

    await expect.poll(() => wait.landed).toBe(true)
  })

  it('answers no after a refusal, though a later write landed', async () => {
    const first = heldWrite()
    const second = heldWrite()
    const wait = watched()

    await first.refuse()
    await second.land()

    await expect.poll(() => wait.landed).toBe(false)
  })

  it('answers no for a write sent and refused inside the wait', async () => {
    const first = heldWrite()
    const wait = watched()

    await heldWrite().refuse()
    await first.land()

    await expect.poll(() => wait.landed).toBe(false)
  })

  it('answers no once the connection drops a write', async () => {
    const write = heldWrite()
    const wait = watched()

    await write.lose()

    await expect.poll(() => wait.landed).toBe(false)
  })

  it('forgets a write refused before the wait began', async () => {
    await heldWrite().refuse()

    expect(await writesLanded()).toBe(true)
  })

  it.each([
    '/api/undo',
    '/api/redo',
    '/api/selection',
    '/api/notes',
    '/api/notes/n1/replies',
    '/api/claims/release',
    '/api/preview',
    '/api/boards/start',
    '/api/clipboard/copy',
    '/api/frames/clipboard',
    '/api/projects/studio/assets',
    '/api/projects/studio/sourcing/save',
    '/api/projects/studio/sourcing/models/save',
    '/api/projects/studio/sourcing/generate',
  ])('passes over %s, which no undo takes back', async (path) => {
    const call = heldWrite(path)

    expect(await writesLanded()).toBe(true)
    await call.land()
  })

  it.each([
    '/api/frames/edit',
    '/api/clipboard/cut',
    '/api/projects/studio/assets/logo.png',
    '/api/projects/studio/assets/sourcing/generate',
    '/api/projects/studio/sourcing/fonts/save',
  ])('waits for %s, which an undo takes back', async (path) => {
    const write = heldWrite(path)
    const wait = watched()

    await turn()
    expect(wait.landed).toBeUndefined()
    await write.land()

    await expect.poll(() => wait.landed).toBe(true)
  })

  describe('with a frame edit in its turn', () => {
    const HERO = 'studio/home/hero'
    const CLAIM: Claim = {
      frame: HERO,
      session: 'sess-a',
      agent: 'claude',
      tag: 'claude · webapp',
      claimedAt: '2026-10-19T10:00:00.000Z',
      expiresAt: '2099-10-19T10:05:00.000Z',
    }

    afterEach(() => {
      receiveClaims(liveStore, [])
    })

    /** An edit whose turn lasts until the test ends it. */
    function heldTurn() {
      let end: (landed: object | null) => void = () => {}
      trackTurn(
        HERO,
        new Promise<object | null>((resolve) => {
          end = resolve
        }),
      )
      return { end }
    }

    it('waits for the turn, though it has sent nothing', async () => {
      const edit = heldTurn()
      const wait = watched()

      await turn()
      expect(wait.landed).toBeUndefined()
      edit.end({})

      await expect.poll(() => wait.landed).toBe(true)
    })

    it('answers no for a turn that ended with nothing written', async () => {
      const edit = heldTurn()
      const wait = watched()

      edit.end(null)

      await expect.poll(() => wait.landed).toBe(false)
    })

    it('passes over a turn whose frame another session holds', async () => {
      receiveClaims(liveStore, [CLAIM])
      const edit = heldTurn()

      expect(await writesLanded()).toBe(true)
      edit.end(null)
    })

    it('stops waiting once another session claims the frame', async () => {
      const edit = heldTurn()
      const wait = watched()
      await turn()

      receiveClaims(liveStore, [CLAIM])

      await expect.poll(() => wait.landed).toBe(true)
      edit.end(null)
    })

    it('still waits for a write sent before the frame was claimed', async () => {
      const edit = heldTurn()
      const write = heldWrite('/api/frames/edit')
      const wait = watched()

      receiveClaims(liveStore, [CLAIM])
      await turn()
      expect(wait.landed).toBeUndefined()
      await write.land()

      await expect.poll(() => wait.landed).toBe(true)
      edit.end({})
    })
  })
})
