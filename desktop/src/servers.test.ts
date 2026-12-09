import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { AddressFile } from '@/shared/records/address'

import { appSpawn, createServers } from './servers'

const running: Server[] = []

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

  it('opens nothing when the started server never answers', async () => {
    const servers = createServers({
      find: async () => null,
      spawn: async () => null,
    })

    expect(await servers.open('/boards/silent')).toBeNull()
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
