import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'

import { cli } from '../../../test/support/cli'
import { resolveCliEntry } from './serve'

// A test holds `recordBoard` open here, keeping a started server between its
// address file and the end of its start, the gap a spawner's poll can land in.
// It also names no temp folder, so a board served from the OS one is recorded.
const recording = vi.hoisted(() => ({ held: Promise.resolve() }))
vi.mock('@/server/servers/recent', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/server/servers/recent')>()
  return {
    ...real,
    recordBoard: async (
      ...[root, env, options]: Parameters<typeof real.recordBoard>
    ) => {
      await recording.held
      return real.recordBoard(root, env, { temps: [], ...options })
    },
  }
})

const REDEEM_URL =
  /^http:\/\/127\.0\.0\.1:\d+\/api\/access\/redeem\?ticket=[0-9a-f]{32}$/

describe('serve', () => {
  let cwd: string
  let stops: AbortController[]

  beforeEach(() => {
    cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'frameboard-serve-')))
    stops = []
  })

  afterEach(async () => {
    recording.held = Promise.resolve()
    for (const stop of stops) stop.abort()
    // Let each aborted server remove its address file and close.
    await new Promise((resolve) => setImmediate(resolve))
    rmSync(cwd, { recursive: true, force: true })
  })

  function serve(...argv: string[]) {
    const stop = new AbortController()
    stops.push(stop)
    return cli(['serve', '--json', '--port', '0', ...argv], {
      cwd,
      signal: stop.signal,
    })
  }

  it('starts a board in an empty folder and records its address', async () => {
    const run = await serve('--no-open')

    expect(run.exitCode).toBe(0)
    expect(run.json().data).toMatchObject({
      root: join(cwd, '.frameboard'),
      reused: false,
      created: true,
      opened: false,
    })
    expect(readdirSync(join(cwd, '.frameboard/untitled/page-1'))).toEqual([])
    expect(existsSync(join(cwd, '.frameboard/.run/address.json'))).toBe(true)
  })

  it('records its root in the recent boards, which outlive the stop', async () => {
    const state = join(cwd, 'state')
    const stop = new AbortController()
    await cli(['serve', '--json', '--port', '0', '--no-open'], {
      cwd,
      signal: stop.signal,
      env: { ...process.env, XDG_STATE_HOME: state, LOCALAPPDATA: state },
    })
    stop.abort()

    const recent = JSON.parse(
      readFileSync(join(state, 'frameboard', 'recent.json'), 'utf8'),
    )
    expect(recent.boards).toEqual([
      { root: join(cwd, '.frameboard'), openedAt: expect.any(String) },
    ])
  })

  it('refuses a populated --root with root-populated, writing nothing', async () => {
    mkdirSync(join(cwd, 'Documents', 'Photos'), { recursive: true })

    const run = await serve('--no-open', '--root', 'Documents')

    expect(run.exitCode).toBe(16)
    expect(run.json().error?.code).toBe('root-populated')
    expect(readdirSync(join(cwd, 'Documents'))).toEqual(['Photos'])
  })

  it('records itself machine-wide with no token, and removes the entry on stop', async () => {
    const state = join(cwd, 'state')
    const stop = new AbortController()
    const run = await cli(['serve', '--json', '--port', '0', '--no-open'], {
      cwd,
      signal: stop.signal,
      env: { ...process.env, XDG_STATE_HOME: state, LOCALAPPDATA: state },
    })
    const { token, port } = JSON.parse(
      readFileSync(join(cwd, '.frameboard/.run/address.json'), 'utf8'),
    )
    const entry = join(
      state,
      'frameboard/servers',
      `${process.pid}-${port}.json`,
    )

    const text = readFileSync(entry, 'utf8')
    stop.abort()

    expect(JSON.parse(text)).toMatchObject({
      url: (run.json().data as { url: string }).url,
      root: join(cwd, '.frameboard'),
      pid: process.pid,
    })
    expect(text).not.toContain(token)
    await expect.poll(() => existsSync(entry)).toBe(false)
  })

  it('refuses a client that is not built, before creating the board', async () => {
    const clientDir = join(cwd, 'no-client')

    const run = await cli(['serve', '--json', '--port', '0', '--no-open'], {
      cwd,
      clientDir,
    })

    expect(run.exitCode).toBe(3)
    expect(run.json()).toMatchObject({
      ok: false,
      error: { code: 'client-not-built' },
    })
    expect(existsSync(join(cwd, '.frameboard'))).toBe(false)
  })

  // A real source run in a child process, skipped on a built checkout.
  const repo = fileURLToPath(new URL('../../..', import.meta.url))
  it.skipIf(existsSync(join(repo, 'dist/client/index.html')))(
    'refuses a source run when no build exists',
    () => {
      const run = spawnSync(
        'bun',
        [
          join(repo, 'src/cli/index.ts'),
          'serve',
          '--json',
          '--no-open',
          '--port',
          '0',
        ],
        // A bound server never exits, so the kill fails the assertion, not the run.
        { cwd, encoding: 'utf8', timeout: 20_000 },
      )

      expect(run.status).toBe(3)
      expect(JSON.parse(run.stdout)).toMatchObject({
        error: { code: 'client-not-built' },
      })
      expect(existsSync(join(cwd, '.frameboard'))).toBe(false)
    },
  )

  it('reuses a live server for the same board without binding', async () => {
    const first = await serve('--no-open')

    const second = await serve('--no-open')

    expect(second.json().data).toMatchObject({
      url: (first.json().data as { url: string }).url,
      reused: true,
      created: false,
      opened: false,
    })
  })

  it('has a reused server open the board when no tab is connected to it', async () => {
    const first = await serve('--no-open')

    const second = await serve()

    expect(second.json().data).toMatchObject({ reused: true, opened: true })
    expect(first.opened).toEqual([expect.stringMatching(REDEEM_URL)])
    expect(second.opened).toEqual([])
  })

  async function connectTab(url: string, headers: Record<string, string>) {
    const tab = new WebSocket(`${url.replace('http', 'ws')}/api/live`, {
      headers,
    })
    await new Promise((resolve) => tab.once('open', resolve))
    const snapshot = new Promise((resolve) => tab.once('message', resolve))
    tab.send(JSON.stringify({ type: 'hello', role: 'board' }))
    await snapshot
    return tab
  }

  it('opens nothing through a reused server with a writing tab connected', async () => {
    const first = await serve('--no-open')
    const url = (first.json().data as { url: string }).url
    const { token } = JSON.parse(
      readFileSync(join(cwd, '.frameboard/.run/address.json'), 'utf8'),
    )
    const tab = await connectTab(url, { authorization: `Bearer ${token}` })

    const second = await serve()
    tab.terminate()

    expect(second.json().data).toMatchObject({ reused: true, opened: false })
    expect(first.opened).toEqual([])
  })

  it('opens a tab through a reused server when only a reader is connected', async () => {
    const first = await serve('--no-open')
    const url = (first.json().data as { url: string }).url
    const tab = await connectTab(url, {})

    const second = await serve()
    tab.terminate()

    expect(second.json().data).toMatchObject({ reused: true, opened: true })
    expect(first.opened).toEqual([expect.stringMatching(REDEEM_URL)])
  })

  it('opens the board when no tab reconnects within the wait', async () => {
    const run = await serve()

    expect(run.json().data).toMatchObject({ opened: true })
    expect(run.opened).toEqual([expect.stringMatching(REDEEM_URL)])
  })

  describe('FRAMEBOARD_DISPATCH', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    async function accessOf(): Promise<unknown> {
      const run = await serve('--no-open')
      const url = (run.json().data as { url: string }).url
      const { token } = JSON.parse(
        readFileSync(join(cwd, '.frameboard/.run/address.json'), 'utf8'),
      )
      const tab = new WebSocket(`${url.replace('http', 'ws')}/api/live`, {
        headers: { authorization: `Bearer ${token}` },
      })
      await new Promise((resolve) => tab.once('open', resolve))
      const access = new Promise((resolve) =>
        tab.on('message', (data) => {
          const message = JSON.parse(String(data))
          if (message.type === 'access') resolve(message)
        }),
      )
      tab.send(JSON.stringify({ type: 'hello', role: 'board' }))
      const message = await access
      tab.terminate()
      return message
    }

    it('tells a writing tab a note can start a session once it is set', async () => {
      vi.stubEnv('FRAMEBOARD_DISPATCH', 'true')

      await expect(accessOf()).resolves.toMatchObject({ dispatch: true })
    })

    it('tells it no session can be started while it is blank', async () => {
      vi.stubEnv('FRAMEBOARD_DISPATCH', '  ')

      await expect(accessOf()).resolves.toMatchObject({ dispatch: false })
    })
  })

  it('keeps the ticket and the key out of the envelope', async () => {
    const run = await serve()
    const { key } = JSON.parse(
      readFileSync(join(cwd, '.frameboard/.run/board-key.json'), 'utf8'),
    )
    const [opened] = run.opened
    const ticket = new URL(opened ?? '').searchParams.get('ticket') ?? ''

    expect(ticket).not.toBe('')
    expect(run.stdout).not.toContain(ticket)
    expect(run.stdout).not.toContain(key)
  })

  describe('--tokens', () => {
    beforeEach(() => {
      mkdirSync(join(cwd, 'brand'))
      writeFileSync(join(cwd, 'brand/tokens.css'), ':root { --fg: teal }')
    })

    it('resolves a relative sheet against the working folder and records it', async () => {
      const run = await serve('--no-open', '--tokens', 'brand/tokens.css')

      const sheet = join(cwd, 'brand/tokens.css')
      expect(run.json().data).toMatchObject({ reused: false, tokens: sheet })
      expect(
        JSON.parse(
          readFileSync(join(cwd, '.frameboard/.run/address.json'), 'utf8'),
        ),
      ).toMatchObject({ tokens: sheet })
    })

    it('refuses a sheet that does not exist and starts nothing', async () => {
      const run = await serve('--no-open', '--tokens', 'missing.css')

      expect(run.exitCode).toBe(3)
      expect(run.json()).toMatchObject({
        ok: false,
        error: { code: 'tokens-not-found' },
      })
      expect(existsSync(join(cwd, '.frameboard'))).toBe(false)
    })

    it('refuses a folder given as the sheet and starts nothing', async () => {
      const run = await serve('--no-open', '--tokens', 'brand')

      expect(run.exitCode).toBe(3)
      expect(run.json()).toMatchObject({
        ok: false,
        error: { code: 'tokens-not-found' },
      })
      expect(existsSync(join(cwd, '.frameboard'))).toBe(false)
    })

    it("reports the running server's sheet on a reuse given another one", async () => {
      await serve('--no-open', '--tokens', 'brand/tokens.css')
      writeFileSync(join(cwd, 'other.css'), ':root {}')

      const second = await serve('--no-open', '--tokens', 'other.css')

      expect(second.json().data).toMatchObject({
        reused: true,
        tokens: join(cwd, 'brand/tokens.css'),
      })
    })

    it('reports no sheet when none was given', async () => {
      const run = await serve('--no-open')

      expect(run.json().data).toMatchObject({ tokens: null })
    })
  })

  it('accepts the token in its address file before its start finishes', async () => {
    let release = () => {}
    recording.held = new Promise((resolve) => {
      release = resolve
    })
    const started = serve('--no-open')
    const addressFile = join(cwd, '.frameboard/.run/address.json')
    await expect.poll(() => existsSync(addressFile)).toBe(true)
    const { url, token } = JSON.parse(readFileSync(addressFile, 'utf8'))

    const ticket = await fetch(`${url}/api/access/ticket`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    }).finally(release)
    await started

    expect(ticket.status).toBe(200)
  })

  it('removes its address file when stopped', async () => {
    await serve('--no-open')
    const stop = stops[0]

    stop?.abort()
    await expect
      .poll(() => existsSync(join(cwd, '.frameboard/.run/address.json')))
      .toBe(false)
  })
})

describe('resolveCliEntry', () => {
  // Built from a real absolute path, since a drive-less file URL is not absolute on Windows.
  const root = resolve('/opt/frameboard')

  it('runs the bundle itself on a built run', () => {
    const bundle = join(root, 'dist', 'cli.js')

    expect(resolveCliEntry(pathToFileURL(bundle).href)).toEqual([
      process.execPath,
      bundle,
    ])
  })

  it("runs the CLI's source entry on a source run, whatever script started the process", () => {
    const module = join(root, 'src', 'cli', 'commands', 'serve.ts')

    expect(resolveCliEntry(pathToFileURL(module).href)).toEqual([
      process.execPath,
      join(root, 'src', 'cli', 'index.ts'),
    ])
  })
})
