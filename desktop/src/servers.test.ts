import { spawn } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { AddressFile } from '@/shared/records/address'

import { appSpawn, createServers, imageIs, runsOn } from './servers'

const running: Server[] = []

/** No other server on the machine, so a quit stops only what the case started. */
const nothingElseRunning = {
  list: async () => [],
  ownedPid: async () => false,
}

afterEach(async () => {
  await Promise.all(
    running
      .splice(0)
      .map((server) => new Promise((done) => server.close(() => done(null)))),
  )
})

/** A board server that answers its bearer routes and records each path posted to it. */
async function fakeBoard(root: string) {
  const posted: string[] = []
  const server = createServer((request, response) => {
    posted.push(request.url ?? '')
    response.setHeader('content-type', 'application/json')
    response.end(
      JSON.stringify({
        ok: true,
        data: { url: `${address.url}/api/access/redeem?ticket=t` },
      }),
    )
  })
  running.push(server)
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)))
  const { port } = server.address() as AddressInfo
  const address: AddressFile = {
    version: 1,
    url: `http://127.0.0.1:${port}`,
    host: '127.0.0.1',
    port,
    pid: process.pid,
    token: 'a'.repeat(64),
    root,
    startedAt: '2026-12-09T00:00:00.000Z',
    frameboard: '0.60.0',
  }
  return { address, posted }
}

describe('createServers', () => {
  it('reuses a live server without starting one, and leaves it running on quit', async () => {
    const board = await fakeBoard('/boards/terminal')
    const spawned: string[] = []
    const servers = createServers({
      ...nothingElseRunning,
      find: async () => board.address,
      spawn: async (root) => {
        spawned.push(root)
        return null
      },
    })

    const url = await servers.open('/boards/terminal')
    await servers.stopStarted()

    expect(url).toBe(`${board.address.url}/api/access/redeem?ticket=t`)
    expect(spawned).toEqual([])
    expect(board.posted).toEqual(['/api/access/ticket'])
  })

  it('stops on quit only the server it started', async () => {
    const terminal = await fakeBoard('/boards/terminal')
    const fresh = await fakeBoard('/boards/fresh')
    const servers = createServers({
      ...nothingElseRunning,
      find: async (root) =>
        root === '/boards/terminal' ? terminal.address : null,
      spawn: async () => fresh.address,
    })

    await servers.open('/boards/terminal')
    await servers.open('/boards/fresh')
    await servers.stopStarted()

    expect(terminal.posted).toEqual(['/api/access/ticket'])
    expect(fresh.posted).toEqual(['/api/access/ticket', '/api/shutdown'])
  })

  it('stops on quit a server the rail started on the app binary, leaving a terminal one', async () => {
    const launched = await fakeBoard('/boards/launched')
    const rail = await fakeBoard('/boards/rail')
    const terminal = await fakeBoard('/boards/terminal')
    rail.address.pid = 4242
    terminal.address.pid = 5151
    const byRoot = new Map(
      [launched, rail, terminal].map((board) => [
        board.address.root,
        board.address,
      ]),
    )
    const servers = createServers({
      ...nothingElseRunning,
      find: async (root) =>
        root === '/boards/launched' ? null : (byRoot.get(root) ?? null),
      spawn: async () => launched.address,
      list: async () => [rail.address, terminal.address],
      ownedPid: async (pid) => pid === 4242,
    })

    await servers.open('/boards/launched')
    await servers.stopStarted()

    expect(launched.posted).toEqual(['/api/access/ticket', '/api/shutdown'])
    expect(rail.posted).toEqual(['/api/shutdown'])
    expect(terminal.posted).toEqual([])
  })

  it('opens nothing when the started server never answers', async () => {
    const servers = createServers({
      ...nothingElseRunning,
      find: async () => null,
      spawn: async () => null,
    })

    expect(await servers.open('/boards/silent')).toBeNull()
  })
})

describe('runsOn', () => {
  it('reads a process as running on the binary that started it', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'])
    await new Promise((done) => child.once('spawn', done))

    try {
      expect(await runsOn(child.pid ?? 0, process.execPath)).toBe(true)
      expect(await runsOn(child.pid ?? 0, '/Applications/Other.app')).toBe(
        false,
      )
    } finally {
      child.kill()
    }
  })

  it('reads a process that is gone as running on nothing', async () => {
    expect(await runsOn(2 ** 22 + 7, process.execPath)).toBe(false)
  })
})

describe('imageIs', () => {
  const row = '"Frameboard.exe","4242","Console","1","98,304 K"\r\n'

  it('matches the image name of the binary path, without case', () => {
    expect(
      imageIs(row, 'C:\\Users\\ada\\AppData\\Local\\Programs\\frameboard.exe'),
    ).toBe(true)
  })

  it('reads a process on another image as not the binary', () => {
    expect(imageIs(row, 'C:\\Program Files\\nodejs\\node.exe')).toBe(false)
  })

  it('reads the line tasklist prints for a gone process as no match', () => {
    const gone =
      'INFO: No tasks are running which match the specified criteria.\r\n'

    expect(imageIs(gone, 'C:\\Frameboard.exe')).toBe(false)
  })
})

describe('appSpawn', () => {
  it('gives up on a serve that never writes its address', async () => {
    const root = join(tmpdir(), 'frameboard-desktop-never-served')
    const spawn = appSpawn({
      cli: join(import.meta.dirname, 'fixtures', 'hang.js'),
      env: process.env,
      timeoutMs: 300,
    })

    const started = Date.now()
    const live = await spawn(root)

    expect(live).toBeNull()
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
