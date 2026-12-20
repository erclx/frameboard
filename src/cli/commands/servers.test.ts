import { existsSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { cli } from '../../../test/support/cli'
import { REMOVAL } from '../../../test/support/temp-board'

interface Listed {
  url: string
  root: string
  pid: number
  startedAt: string
  version: string
  self: boolean
}

describe('servers', () => {
  let base: string
  let env: NodeJS.ProcessEnv
  let stops: AbortController[]

  beforeEach(() => {
    base = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'frameboard-servers-')),
    )
    env = {
      ...process.env,
      XDG_STATE_HOME: join(base, 'state'),
      LOCALAPPDATA: join(base, 'state'),
    }
    stops = []
  })

  afterEach(async () => {
    for (const stop of stops) stop.abort()
    await new Promise((resolve) => setImmediate(resolve))
    // Awaited, so a server still closing lets go of the folder meanwhile.
    await rm(base, REMOVAL)
  })

  /** Serves a board started in `<base>/<folder>`, answering its root and url. */
  async function serve(folder: string): Promise<{ root: string; url: string }> {
    const stop = new AbortController()
    stops.push(stop)
    const cwd = join(base, folder)
    mkdirSync(cwd)
    const run = await cli(['serve', '--json', '--no-open', '--port', '0'], {
      cwd,
      signal: stop.signal,
      env,
    })
    return run.json().data as { root: string; url: string }
  }

  async function list(cwd = base): Promise<Listed[]> {
    const run = await cli(['servers', '--json'], { cwd, env })
    return (run.json().data as { servers: Listed[] }).servers
  }

  describe('list', () => {
    it('lists every running server oldest first, marking the board it ran in', async () => {
      const first = await serve('one')
      const second = await serve('two')

      const listed = await list(first.root)

      expect(listed).toEqual([
        {
          url: first.url,
          root: first.root,
          pid: process.pid,
          startedAt: expect.any(String),
          version: expect.any(String),
          self: true,
        },
        expect.objectContaining({ url: second.url, self: false }),
      ])
    })

    it('lists nothing when no server runs', async () => {
      expect(await list()).toEqual([])
    })
  })

  describe('stop', () => {
    it('stops the server a board folder names, leaving the others', async () => {
      const first = await serve('one')
      const second = await serve('two')

      const run = await cli(['servers', 'stop', first.root, '--json'], {
        cwd: base,
        env,
      })

      expect(run.json()).toEqual({
        ok: true,
        data: {
          url: first.url,
          root: first.root,
          pid: process.pid,
          stopped: true,
        },
      })
      await expect
        .poll(() => existsSync(join(first.root, '.run/address.json')))
        .toBe(false)
      expect((await list()).map((server) => server.url)).toEqual([second.url])
    })

    it('stops the board serve found in the repository folder named', async () => {
      const served = await serve('one')

      const run = await cli(['servers', 'stop', join(base, 'one'), '--json'], {
        cwd: base,
        env,
      })

      expect(run.json().data).toMatchObject({
        root: served.root,
        stopped: true,
      })
    })

    it('stops the server a url names', async () => {
      const served = await serve('one')

      const run = await cli(['servers', 'stop', `${served.url}/`, '--json'], {
        cwd: base,
        env,
      })

      expect(run.json().data).toMatchObject({ url: served.url, stopped: true })
      await expect.poll(() => list()).toEqual([])
    })

    it('exits 3 with server-not-running for a board no server shows', async () => {
      await serve('one')

      const run = await cli(
        ['servers', 'stop', join(base, 'elsewhere'), '--json'],
        { cwd: base, env },
      )

      expect(run.exitCode).toBe(3)
      expect(run.json().error?.code).toBe('server-not-running')
    })
  })
})
