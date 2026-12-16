import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AddressFile } from '@/shared/records/address'

import type { Access } from '../access/guard'
import { newAddress } from '../address'
import { readRecentBoards, recentPath, recordBoard } from '../servers/recent'
import { writeServerEntry } from '../servers/registry'
import { type BoardsRouteOptions, boardsRoutes, BROWSE_LIMIT } from './boards'

/** A temp list leaving out the OS temp folder each test's boards sit in. */
const temps = [join(sep, 'elsewhere', 'tmp')]

const TOKEN = 'a'.repeat(64)
const KEY = 'b'.repeat(64)
const COOKIE = 'frameboard-key-111111111111'

const access: Access = {
  token: () => TOKEN,
  key: KEY,
  cookieName: COOKIE,
  isOwnOrigin: (host) => host === '127.0.0.1:4173',
}

const TAB = {
  cookie: `${COOKIE}=${KEY}`,
  origin: 'http://127.0.0.1:4173',
  'content-type': 'application/json',
}
const READER = {
  origin: 'http://127.0.0.1:4173',
  'content-type': 'application/json',
}

describe('boards routes', () => {
  let dir: string
  let env: NodeJS.ProcessEnv
  let own: string
  let compass: string
  let canon: string
  let targets: Server[]
  let live: AddressFile[]
  /** Each root the spawn stand-in started. */
  let spawned: string[]

  beforeEach(() => {
    dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'frameboard-boards-')))
    env = {
      XDG_STATE_HOME: join(dir, 'state'),
      LOCALAPPDATA: join(dir, 'state'),
      HOME: join(dir, 'home'),
    }
    own = folder('home', 'repos', 'frameboard', '.frameboard')
    compass = folder('home', 'repos', 'compass', '.frameboard')
    canon = folder('home', 'repos', 'canon', '.frameboard')
    for (const root of [own, compass, canon]) {
      writeFileSync(join(root, 'board.json'), '{ "version": 1 }\n')
    }
    targets = []
    live = []
    spawned = []
  })

  afterEach(async () => {
    await Promise.all(
      targets.map((target) => new Promise((resolve) => target.close(resolve))),
    )
    rmSync(dir, { recursive: true, force: true })
  })

  function folder(...parts: string[]): string {
    const path = join(dir, ...parts)
    mkdirSync(path, { recursive: true })
    return path
  }

  /** A stand-in for a board's server, minting a ticket for its own bearer. */
  async function runningBoard(root: string): Promise<AddressFile> {
    const held: { address?: AddressFile } = {}
    const target = createServer((request, response) => {
      const matched =
        request.headers.authorization === `Bearer ${held.address?.token}`
      response.setHeader('content-type', 'application/json')
      response.statusCode = matched ? 200 : 401
      response.end(
        JSON.stringify(
          matched
            ? {
                ok: true,
                data: {
                  url: `${held.address?.url}/api/access/redeem?ticket=t1`,
                },
              }
            : { ok: false },
        ),
      )
    })
    await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve))
    targets.push(target)
    const address = newAddress({
      root,
      host: '127.0.0.1',
      port: (target.address() as AddressInfo).port,
    })
    held.address = address
    live.push(address)
    await writeServerEntry(address, env)
    return address
  }

  /** Titles a board through its own file, as a rename leaves it. */
  function titled(root: string, title: string) {
    writeFileSync(
      join(root, 'board.json'),
      JSON.stringify({ version: 1, title }),
    )
  }

  function routes(options: BoardsRouteOptions = {}) {
    return boardsRoutes(own, access, {
      env,
      temps,
      find: async (root) => live.find((each) => each.root === root) ?? null,
      spawn: async (root) => {
        spawned.push(root)
        return runningBoard(root)
      },
      ...options,
    })
  }

  function post(
    path: string,
    body: unknown = {},
    {
      headers = TAB,
      ...options
    }: BoardsRouteOptions & {
      headers?: Record<string, string>
    } = {},
  ) {
    return routes(options).request(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })
  }

  describe('POST /api/boards/list', () => {
    it('lists the recorded boards newest first, marking the running ones and this one', async () => {
      await recordBoard(canon, env, {
        now: new Date('2026-12-09T09:00:00.000Z'),
        temps,
      })
      await recordBoard(compass, env, {
        now: new Date('2026-12-09T10:00:00.000Z'),
        temps,
      })
      await recordBoard(own, env, {
        now: new Date('2026-12-09T11:00:00.000Z'),
        temps,
      })
      await runningBoard(own)
      await runningBoard(compass)

      const response = await post('/api/boards/list')

      expect(await response.json()).toEqual({
        ok: true,
        data: {
          boards: [
            {
              root: own,
              name: 'frameboard',
              folder: join('~', 'repos', 'frameboard'),
              running: true,
              self: true,
              missing: false,
            },
            {
              root: compass,
              name: 'compass',
              folder: join('~', 'repos', 'compass'),
              running: true,
              self: false,
              missing: false,
            },
            {
              root: canon,
              name: 'canon',
              folder: join('~', 'repos', 'canon'),
              running: false,
              self: false,
              missing: false,
            },
          ],
        },
      })
    })

    it('lists this board and a running one the record has not seen', async () => {
      await runningBoard(compass)

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(data.boards.map((board: { root: string }) => board.root)).toEqual([
        own,
        compass,
      ])
    })

    it('marks a stopped board whose folder lost its board.json as missing', async () => {
      await recordBoard(canon, env, { temps })
      await recordBoard(compass, env, { temps })
      rmSync(canon, { recursive: true })

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(
        data.boards.map(
          ({ root, missing }: { root: string; missing: boolean }) => [
            root,
            missing,
          ],
        ),
      ).toEqual([
        [own, false],
        [compass, false],
        [canon, true],
      ])
    })

    it('never marks a running board missing, since its server answers for it', async () => {
      await recordBoard(compass, env, { temps })
      await runningBoard(compass)
      rmSync(join(compass, 'board.json'))

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(data.boards[1]).toMatchObject({
        root: compass,
        running: true,
        missing: false,
      })
    })

    it('leaves out a running scratch copy, which the palette still lists', async () => {
      const copy = folder('home', 'repos', 'app', '.canon', 'tmp', 'pr', 'b')
      writeFileSync(join(copy, 'board.json'), '{ "version": 1 }\n')
      await runningBoard(copy)
      await runningBoard(compass)

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(data.boards.map((board: { root: string }) => board.root)).toEqual([
        own,
        compass,
      ])
    })

    it('leaves out a board running under a temp folder', async () => {
      const throwaway = folder(
        'scratch-temp',
        'frameboard-e2e-1',
        '.frameboard',
      )
      writeFileSync(join(throwaway, 'board.json'), '{ "version": 1 }\n')
      await runningBoard(throwaway)
      await runningBoard(compass)

      const response = await post(
        '/api/boards/list',
        {},
        { temps: [join(dir, 'scratch-temp')] },
      )

      const { data } = await response.json()
      expect(data.boards.map((board: { root: string }) => board.root)).toEqual([
        own,
        compass,
      ])
    })

    it('leaves out a scratch copy an older build recorded', async () => {
      const copy = folder('home', 'repos', 'app', '.canon', 'tmp', 'pr', 'c')
      mkdirSync(dirname(recentPath(env)), { recursive: true })
      writeFileSync(
        recentPath(env),
        JSON.stringify({
          version: 1,
          scratchPruned: true,
          boards: [{ root: copy, openedAt: '2026-12-09T09:00:00.000Z' }],
        }),
      )
      await recordBoard(compass, env, { temps })

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(data.boards.map((board: { root: string }) => board.root)).toEqual([
        own,
        compass,
      ])
    })

    it('names a board by its own folder under a dot-named folder further up', async () => {
      const deep = folder('home', '.local', 'boards', 'Portfolio')
      const repo = folder('home', '.local', 'repos', 'site', '.frameboard')
      await recordBoard(deep, env, { temps })
      await recordBoard(repo, env, { temps })

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(
        data.boards.map(
          ({ name, folder }: { name: string; folder: string }) => [
            name,
            folder,
          ],
        ),
      ).toEqual([
        ['frameboard', join('~', 'repos', 'frameboard')],
        ['site', join('~', '.local', 'repos', 'site')],
        ['Portfolio', join('~', '.local', 'boards', 'Portfolio')],
      ])
    })

    it("shows a board's title in place of its folder's name, running or stopped", async () => {
      await recordBoard(canon, env, { temps })
      await recordBoard(compass, env, { temps })
      await runningBoard(compass)
      titled(compass, 'North <b>star</b>')
      titled(canon, 'Opening week')

      const response = await post('/api/boards/list')

      const { data } = await response.json()
      expect(
        data.boards.map(
          ({ name, folder }: { name: string; folder: string }) => [
            name,
            folder,
          ],
        ),
      ).toEqual([
        ['frameboard', join('~', 'repos', 'frameboard')],
        ['North <b>star</b>', join('~', 'repos', 'compass')],
        ['Opening week', join('~', 'repos', 'canon')],
      ])
    })

    it('refuses a reading tab', async () => {
      const response = await post('/api/boards/list', {}, { headers: READER })

      expect(response.status).toBe(401)
    })
  })

  describe('POST /api/boards/rename', () => {
    const rename = (root: string, title: string) =>
      post('/api/boards/rename', { root, title })
    const stored = (root: string) =>
      JSON.parse(readFileSync(join(root, 'board.json'), 'utf8'))

    it('titles this board and answers the name it now shows', async () => {
      const response = await rename(own, ' Bakery opening ')

      expect(await response.json()).toEqual({
        ok: true,
        data: { root: own, name: 'Bakery opening' },
      })
      expect(stored(own).title).toBe('Bakery opening')
    })

    it('titles a stopped recorded board, starting nothing', async () => {
      await recordBoard(canon, env, { temps })

      const response = await rename(canon, 'Opening week')

      expect(response.status).toBe(200)
      expect(stored(canon).title).toBe('Opening week')
      expect(spawned).toEqual([])
    })

    it('titles a running board the record lacks', async () => {
      await runningBoard(compass)

      await rename(compass, 'North star')

      expect(stored(compass).title).toBe('North star')
    })

    it("answers the folder's name once the title is blank", async () => {
      await rename(own, 'Bakery opening')

      const response = await rename(own, '   ')

      expect((await response.json()).data.name).toBe('frameboard')
    })

    it('refuses a root off the list and writes nothing', async () => {
      const response = await rename(canon, 'Opening week')

      expect(response.status).toBe(404)
      expect(stored(canon)).toEqual({ version: 1 })
    })

    it('refuses a recorded board whose folder is gone, making none', async () => {
      await recordBoard(canon, env, { temps })
      rmSync(canon, { recursive: true })

      const response = await rename(canon, 'Opening week')

      expect(response.status).toBe(404)
      expect((await response.json()).error.code).toBe('board-not-found')
      expect(existsSync(canon)).toBe(false)
    })

    it('refuses a reading tab and writes nothing', async () => {
      const response = await post(
        '/api/boards/rename',
        { root: own, title: 'Bakery opening' },
        { headers: READER },
      )

      expect(response.status).toBe(401)
      expect(stored(own)).toEqual({ version: 1 })
    })
  })

  describe('POST /api/boards/start', () => {
    it('starts a stopped recorded board and answers its single-use link', async () => {
      await recordBoard(canon, env, { temps })

      const response = await post('/api/boards/start', { root: canon })

      const body = await response.json()
      expect(body).toEqual({
        ok: true,
        data: { root: canon, url: expect.stringMatching(/redeem\?ticket=t1$/) },
      })
      expect(spawned).toEqual([canon])
    })

    it('answers with the live server rather than spawning twice', async () => {
      await recordBoard(compass, env, { temps })
      const running = await runningBoard(compass)

      const response = await post('/api/boards/start', { root: compass })

      expect((await response.json()).data.url).toBe(
        `${running.url}/api/access/redeem?ticket=t1`,
      )
      expect(spawned).toEqual([])
    })

    it('spawns one server for two picks of one board at once', async () => {
      await recordBoard(canon, env, { temps })
      const app = routes()
      const pick = () =>
        app.request('/api/boards/start', {
          method: 'POST',
          headers: TAB,
          body: JSON.stringify({ root: canon }),
        })

      const answers = await Promise.all([pick(), pick()])

      expect(answers.map((answer) => answer.status)).toEqual([200, 200])
      expect(spawned).toEqual([canon])
    })

    it('opens a running board the record lacks, spawning nothing', async () => {
      const running = await runningBoard(compass)

      const response = await post('/api/boards/start', { root: compass })

      expect((await response.json()).data.url).toBe(
        `${running.url}/api/access/redeem?ticket=t1`,
      )
      expect(spawned).toEqual([])
    })

    it('refuses a root off the record and starts nothing', async () => {
      const response = await post('/api/boards/start', { root: '/etc' })

      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({
        error: { code: 'board-not-found', details: { root: '/etc' } },
      })
      expect(spawned).toEqual([])
    })

    it('refuses a recorded board whose folder is gone and spawns nothing', async () => {
      await recordBoard(canon, env, { temps })
      rmSync(canon, { recursive: true })

      const response = await post('/api/boards/start', { root: canon })

      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({
        error: { code: 'board-not-found', details: { root: canon } },
      })
      expect(spawned).toEqual([])
    })

    it('refuses with server-not-running when the server never answers', async () => {
      await recordBoard(canon, env, { temps })

      const response = await post(
        '/api/boards/start',
        { root: canon },
        { spawn: async () => null },
      )

      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({
        error: { code: 'server-not-running' },
      })
    })

    it('refuses with server-not-running where this server cannot start one', async () => {
      await recordBoard(canon, env, { temps })
      const app = boardsRoutes(own, access, {
        env,
        temps,
        find: async () => null,
      })

      const response = await app.request('/api/boards/start', {
        method: 'POST',
        headers: TAB,
        body: JSON.stringify({ root: canon }),
      })

      expect(response.status).toBe(404)
      expect(spawned).toEqual([])
    })

    it('refuses a reading tab and starts nothing', async () => {
      await recordBoard(canon, env, { temps })

      const response = await post(
        '/api/boards/start',
        { root: canon },
        { headers: READER },
      )

      expect(response.status).toBe(401)
      expect(spawned).toEqual([])
    })
  })

  describe('POST /api/boards/open', () => {
    it("opens a repository's .frameboard/ board", async () => {
      const response = await post('/api/boards/open', {
        folder: join(dir, 'home', 'repos', 'canon'),
      })

      expect((await response.json()).data.root).toBe(canon)
      expect(spawned).toEqual([canon])
    })

    it('opens a named board folder inside a populated one', async () => {
      folder('home', 'Documents', 'Photos')

      const response = await post('/api/boards/open', {
        folder: join(dir, 'home', 'Documents'),
        name: 'Frameboard',
      })

      expect((await response.json()).data.root).toBe(
        join(dir, 'home', 'Documents', 'Frameboard'),
      )
    })

    it('refuses a populated folder named without a board folder', async () => {
      folder('home', 'Documents', 'Photos')

      const response = await post('/api/boards/open', {
        folder: join(dir, 'home', 'Documents'),
      })

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        error: { code: 'root-populated' },
      })
      expect(spawned).toEqual([])
    })

    it('refuses a relative folder', async () => {
      const response = await post('/api/boards/open', { folder: 'Documents' })

      expect(response.status).toBe(400)
    })

    it('refuses a reading tab', async () => {
      const response = await post(
        '/api/boards/open',
        { folder: join(dir, 'home', 'repos', 'canon') },
        { headers: READER },
      )

      expect(response.status).toBe(401)
      expect(spawned).toEqual([])
    })
  })

  describe('POST /api/boards/browse', () => {
    it('lists the home folder, marking the folders that open as boards', async () => {
      folder('home', 'Documents')
      folder('home', '.cache')

      const response = await post('/api/boards/browse')

      expect(await response.json()).toEqual({
        ok: true,
        data: {
          path: join(dir, 'home'),
          parent: dir,
          home: join(dir, 'home'),
          board: null,
          populated: true,
          folders: [
            {
              name: 'Documents',
              path: join(dir, 'home', 'Documents'),
              board: false,
            },
            { name: 'repos', path: join(dir, 'home', 'repos'), board: false },
          ],
          truncated: false,
        },
      })
    })

    it('names the board a repository folder opens as', async () => {
      const response = await post('/api/boards/browse', {
        path: join(dir, 'home', 'repos', 'compass'),
      })

      expect((await response.json()).data).toMatchObject({
        board: compass,
        populated: false,
      })
    })

    it(`lists at most ${BROWSE_LIMIT} folders`, async () => {
      for (let index = 0; index <= BROWSE_LIMIT; index++) {
        folder('wide', `f${String(index).padStart(3, '0')}`)
      }

      const response = await post('/api/boards/browse', {
        path: join(dir, 'wide'),
      })

      const { data } = await response.json()
      expect(data.folders).toHaveLength(BROWSE_LIMIT)
      expect(data.truncated).toBe(true)
    })

    it('answers another request while a child folder read stalls', async () => {
      const documents = folder('home', 'Documents')
      let reached = () => {}
      const reading = new Promise<void>((resolve) => {
        reached = resolve
      })
      let release = () => {}
      const stalled = new Promise<void>((resolve) => {
        release = resolve
      })
      // A macOS privacy prompt holds a read of a protected folder until it is answered.
      const app = routes({
        exists: async (path) => {
          if (path.startsWith(documents)) {
            reached()
            await stalled
          }
          return false
        },
      })
      const request = async (path: string) =>
        app.request(path, { method: 'POST', headers: TAB, body: '{}' })
      let listed = false
      const browsing = request('/api/boards/browse').then((response) => {
        listed = true
        return response
      })
      await reading

      const other = await request('/api/boards/list')

      expect(other.status).toBe(200)
      expect(listed).toBe(false)
      release()
      const { data } = await (await browsing).json()
      expect(data.folders.map((each: { name: string }) => each.name)).toEqual([
        'Documents',
        'repos',
      ])
    })

    it('refuses a folder that does not exist', async () => {
      const response = await post('/api/boards/browse', {
        path: join(dir, 'missing'),
      })

      expect(response.status).toBe(404)
    })

    it('refuses a reading tab', async () => {
      const response = await post('/api/boards/browse', {}, { headers: READER })

      expect(response.status).toBe(401)
    })
  })

  describe('POST /api/boards/forget', () => {
    it('drops a board from the record and leaves its folder', async () => {
      await recordBoard(canon, env, { temps })
      await recordBoard(compass, env, { temps })

      const response = await post('/api/boards/forget', { root: canon })

      expect((await response.json()).data).toEqual({
        root: canon,
        forgotten: true,
      })
      expect((await readRecentBoards(env)).map((entry) => entry.root)).toEqual([
        compass,
      ])
      expect(realpathSync(canon)).toBe(canon)
    })

    it('refuses a reading tab', async () => {
      const response = await post(
        '/api/boards/forget',
        { root: canon },
        { headers: READER },
      )

      expect(response.status).toBe(401)
    })
  })
})
