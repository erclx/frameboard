import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AddressFile } from '@/shared/records/address'

import type { Access } from '../access/guard'
import { newAddress } from '../address'
import { writeServerEntry } from '../servers/registry'
import { serversRoutes } from './servers'

const TOKEN = 'a'.repeat(64)
const KEY = 'b'.repeat(64)
const COOKIE = 'frameboard-key-111111111111'
// Resolved, so each fixture is a native path with a drive letter on Windows.
const HOME = resolve('/home/ada')
const OWN_ROOT = join(HOME, 'repos', 'frameboard', '.canon', 'board')
const COMPASS = join(HOME, 'repos', 'compass', '.frameboard')

const access: Access = {
  token: () => TOKEN,
  key: KEY,
  cookieName: COOKIE,
  isOwnOrigin: (host) => host === '127.0.0.1:4173',
}

/** The headers a writing board tab sends, its cookie with its own origin. */
const TAB = {
  cookie: `${COOKIE}=${KEY}`,
  origin: 'http://127.0.0.1:4173',
  'content-type': 'application/json',
}
/** A reading tab, holding no cookie. */
const READER = {
  origin: 'http://127.0.0.1:4173',
  'content-type': 'application/json',
}

describe('servers routes', () => {
  let state: string
  let env: NodeJS.ProcessEnv
  let targets: Server[]
  let live: AddressFile[]
  /** Each request a target answered, as `<port> <path> <bearer matched>`. */
  let heard: string[]

  beforeEach(() => {
    state = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'frameboard-routes-')),
    )
    env = { XDG_STATE_HOME: state, LOCALAPPDATA: state, HOME }
    targets = []
    live = []
    heard = []
  })

  afterEach(async () => {
    await Promise.all(
      targets.map((target) => new Promise((resolve) => target.close(resolve))),
    )
    rmSync(state, { recursive: true, force: true })
  })

  /** A stand-in for another board's server, answering its ticket and shutdown routes for its own bearer. */
  async function runningBoard(root: string): Promise<AddressFile> {
    // Filled once the target binds, since the address names its port.
    const own: { address?: AddressFile } = {}
    const target = createServer((request, response) => {
      const { address } = own
      const matched =
        request.headers.authorization === `Bearer ${address?.token}`
      heard.push(`${address?.port} ${request.url} ${matched}`)
      response.setHeader('content-type', 'application/json')
      if (!matched) {
        response.statusCode = 401
        response.end('{"ok":false}')
      } else if (request.url === '/api/access/ticket') {
        response.end(
          JSON.stringify({
            ok: true,
            data: { url: `${address?.url}/api/access/redeem?ticket=t1` },
          }),
        )
      } else {
        response.end('{"ok":true,"data":{}}')
      }
    })
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve))
    targets.push(target)
    const address = newAddress({
      root,
      host: '127.0.0.1',
      port: (target.address() as AddressInfo).port,
    })
    own.address = address
    live.push(address)
    await writeServerEntry(address, env)
    return address
  }

  function routes() {
    return serversRoutes(OWN_ROOT, access, {
      env,
      find: async (root) => live.find((each) => each.root === root) ?? null,
    })
  }

  function post(
    path: string,
    root: string,
    headers: Record<string, string> = TAB,
  ) {
    return routes().request(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ root }),
    })
  }

  describe('POST /api/servers/list', () => {
    it('lists the other running boards by folder, leaving out this one', async () => {
      await runningBoard(OWN_ROOT)
      const compass = await runningBoard(COMPASS)

      const response = await routes().request('/api/servers/list', {
        method: 'POST',
        headers: TAB,
      })

      expect(await response.json()).toEqual({
        ok: true,
        data: {
          servers: [
            {
              url: compass.url,
              root: COMPASS,
              name: 'compass',
              folder: join('~', 'repos', 'compass'),
              port: compass.port,
              startedAt: compass.startedAt,
              version: compass.frameboard,
            },
          ],
        },
      })
    })

    it("shows a board's title in place of its folder's name", async () => {
      const root = join(state, 'compass')
      mkdirSync(root)
      writeFileSync(
        join(root, 'board.json'),
        '{ "version": 1, "title": "North star" }',
      )
      await runningBoard(root)

      const response = await routes().request('/api/servers/list', {
        method: 'POST',
        headers: TAB,
      })

      const { data } = await response.json()
      expect(data.servers).toMatchObject([{ root, name: 'North star' }])
    })

    it('refuses a reading tab', async () => {
      const response = await routes().request('/api/servers/list', {
        method: 'POST',
        headers: READER,
      })

      expect(response.status).toBe(401)
    })
  })

  describe('POST /api/servers/open', () => {
    it("answers the target's single-use link, minted with its own bearer", async () => {
      const compass = await runningBoard(COMPASS)

      const response = await post('/api/servers/open', COMPASS)

      expect(await response.json()).toEqual({
        ok: true,
        data: {
          root: COMPASS,
          url: `${compass.url}/api/access/redeem?ticket=t1`,
        },
      })
      expect(heard).toEqual([`${compass.port} /api/access/ticket true`])
    })

    it('refuses with server-not-running once the target has gone away', async () => {
      await runningBoard(COMPASS)
      live = []

      const response = await post('/api/servers/open', COMPASS)

      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({
        error: { code: 'server-not-running' },
      })
    })

    it('refuses a reading tab and mints nothing', async () => {
      await runningBoard(COMPASS)

      const response = await post('/api/servers/open', COMPASS, READER)

      expect(response.status).toBe(401)
      expect(heard).toEqual([])
    })
  })

  describe('POST /api/servers/stop', () => {
    it("posts the target's shutdown with its own bearer", async () => {
      const compass = await runningBoard(COMPASS)

      const response = await post('/api/servers/stop', COMPASS)

      expect(await response.json()).toEqual({
        ok: true,
        data: { root: COMPASS, stopped: true },
      })
      expect(heard).toEqual([`${compass.port} /api/shutdown true`])
    })

    it('refuses a board no server lists', async () => {
      const response = await post('/api/servers/stop', join(HOME, 'elsewhere'))

      expect(response.status).toBe(404)
    })

    it('refuses this board, which a tab never stops through the list', async () => {
      await runningBoard(OWN_ROOT)

      const response = await post('/api/servers/stop', OWN_ROOT)

      expect(response.status).toBe(404)
      expect(heard).toEqual([])
    })

    it('refuses a reading tab and stops nothing', async () => {
      await runningBoard(COMPASS)

      const response = await post('/api/servers/stop', COMPASS, READER)

      expect(response.status).toBe(401)
      expect(heard).toEqual([])
    })
  })
})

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
    const send = (headers: Record<string, string>) =>
      routes.request('/api/shutdown', { method: 'POST', headers })
    return { send, stopped: () => stopped }
  }

  it("stops the server for the address file's bearer", async () => {
    const { send, stopped } = setup()

    const response = await send({ authorization: `Bearer ${TOKEN}` })
    const before = stopped()
    vi.runAllTimers()

    expect(response.status).toBe(200)
    // Answered first, then stopped, so the caller hears the answer.
    expect(before).toBe(false)
    expect(stopped()).toBe(true)
  })

  it("refuses a board tab's cookie, so no browser stops it directly", async () => {
    const { send, stopped } = setup()

    const response = await send(TAB)
    vi.runAllTimers()

    expect(response.status).toBe(401)
    expect(stopped()).toBe(false)
  })
})
