import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Access } from '../access/guard'
import { serversRoutes } from './servers'

const TOKEN = 'a'.repeat(64)
const KEY = 'b'.repeat(64)
const COOKIE = 'frameboard-key-111111111111'
const OWN_ORIGIN = 'http://127.0.0.1:4173'

const access: Access = {
  token: () => TOKEN,
  key: KEY,
  cookieName: COOKIE,
  isOwnOrigin: (host) => host === '127.0.0.1:4173',
}

/** The headers a writing board tab sends, its cookie with its own origin. */
const TAB = { cookie: `${COOKIE}=${KEY}`, origin: OWN_ORIGIN }

describe('POST /api/shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  function setup() {
    let stopped = false
    const routes = serversRoutes('/boards/a', access, {
      shutdown: () => {
        stopped = true
      },
    })
    const post = (headers: Record<string, string>) =>
      routes.request('/api/shutdown', { method: 'POST', headers })
    return { post, stopped: () => stopped }
  }

  it("stops the server for the address file's bearer", async () => {
    const { post, stopped } = setup()

    const response = await post({ authorization: `Bearer ${TOKEN}` })
    const before = stopped()
    vi.runAllTimers()

    expect(response.status).toBe(200)
    // Answered first, then stopped, so the caller hears the answer.
    expect(before).toBe(false)
    expect(stopped()).toBe(true)
  })

  it("refuses a board tab's cookie, so no browser stops it directly", async () => {
    const { post, stopped } = setup()

    const response = await post(TAB)
    vi.runAllTimers()

    expect(response.status).toBe(401)
    expect(stopped()).toBe(false)
  })
})
