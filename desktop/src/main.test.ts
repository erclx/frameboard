import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { recordBoard } from '@/server/servers/recent'
import { writeServerEntry } from '@/server/servers/registry'
import type { AddressFile } from '@/shared/records/address'

import {
  boardPick,
  desktopPick,
  isBoardPage,
  launch,
  startBoards,
} from './main'

let home: string
let env: NodeJS.ProcessEnv

beforeEach(async () => {
  // A Windows temp folder can read as an 8.3 short name, while a recorded root is its realpath.
  home = await realpath(await mkdtemp(join(tmpdir(), 'frameboard-desktop-')))
  env = {
    HOME: home,
    XDG_STATE_HOME: join(home, 'state'),
    LOCALAPPDATA: join(home, 'state'),
  }
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

/** Records each board in turn, so the last one named is the newest. */
async function record(...names: string[]): Promise<Record<string, string>> {
  const roots: Record<string, string> = {}
  for (const [index, name] of names.entries()) {
    const root = join(home, name)
    await mkdir(root, { recursive: true })
    await recordBoard(root, env, {
      now: new Date(Date.UTC(2026, 11, 9, 0, index)),
      // Leaves out the OS temp folder this test's boards sit in.
      temps: [],
    })
    roots[name] = root
  }
  return roots
}

/** What the window was asked to show, as a fake window records it. */
function fakeWindow() {
  const shown: string[] = []
  return {
    shown,
    showBoard: async (url: string) => {
      shown.push(url)
    },
    showStart: async () => {
      shown.push('start')
    },
  }
}

describe('launch', () => {
  it('opens the newest recorded board', async () => {
    const roots = await record('client-site', 'Portfolio', 'Workshop deck')
    const window = fakeWindow()

    await launch({
      env,
      openBoard: async (root) => `link for ${root}`,
      ...window,
    })

    expect(window.shown).toEqual([`link for ${roots['Workshop deck']}`])
  })

  it('skips a recorded board whose folder was deleted', async () => {
    const roots = await record('client-site', 'Portfolio', 'Workshop deck')
    await rm(roots['Workshop deck'] ?? '', { recursive: true })
    const window = fakeWindow()

    await launch({
      env,
      openBoard: async (root) => `link for ${root}`,
      ...window,
    })

    expect(window.shown).toEqual([`link for ${roots.Portfolio}`])
  })

  it('shows the start card when nothing is recorded', async () => {
    const window = fakeWindow()

    await launch({ env, openBoard: async () => 'never', ...window })

    expect(window.shown).toEqual(['start'])
  })

  it('shows the start card when every recorded folder is gone', async () => {
    const roots = await record('client-site')
    await rm(roots['client-site'] ?? '', { recursive: true })
    const window = fakeWindow()

    await launch({ env, openBoard: async () => 'never', ...window })

    expect(window.shown).toEqual(['start'])
  })

  it("shows the start card when the board's server never answers", async () => {
    await record('client-site')
    const window = fakeWindow()

    await launch({ env, openBoard: async () => null, ...window })

    expect(window.shown).toEqual(['start'])
  })
})

describe('startBoards', () => {
  it('lists the boards that still exist, newest first', async () => {
    const roots = await record('client-site', 'Portfolio', 'Workshop deck')
    await rm(roots.Portfolio ?? '', { recursive: true })

    const boards = await startBoards({ env, find: async () => null })

    expect(boards).toEqual([
      {
        root: roots['Workshop deck'],
        name: 'Workshop deck',
        folder: join('~', 'Workshop deck'),
        running: false,
      },
      {
        root: roots['client-site'],
        name: 'client-site',
        folder: join('~', 'client-site'),
        running: false,
      },
    ])
  })

  it("shows a board's title, and the folder's name for an untitled one", async () => {
    const roots = await record('client-site', 'Portfolio')
    await writeFile(
      join(roots.Portfolio ?? '', 'board.json'),
      '{ "version": 1, "title": "Spring work" }',
    )

    const boards = await startBoards({ env, find: async () => null })

    expect(boards.map((board) => [board.name, board.folder])).toEqual([
      ['Spring work', join('~', 'Portfolio')],
      ['client-site', join('~', 'client-site')],
    ])
  })

  it('marks a board whose server answers as running', async () => {
    const roots = await record('client-site', 'Portfolio')
    const live = liveAddress(roots.Portfolio ?? '')
    await writeServerEntry(live, env)

    const boards = await startBoards({
      env,
      find: async (root) => (root === live.root ? live : null),
    })

    expect(boards.map((board) => [board.name, board.running])).toEqual([
      ['Portfolio', true],
      ['client-site', false],
    ])
  })
})

/** A running server's address for a board, as its address file records it. */
function liveAddress(root: string): AddressFile {
  return {
    version: 1,
    url: 'http://127.0.0.1:41000',
    host: '127.0.0.1',
    port: 41000,
    pid: process.pid,
    token: 'a'.repeat(64),
    root,
    startedAt: '2026-12-09T00:00:00.000Z',
    frameboard: '0.60.0',
  }
}

describe('desktopPick', () => {
  it('reads each kind off the reserved loopback path', () => {
    expect(desktopPick('http://127.0.0.1:4321/_desktop/pick/open')).toBe('open')
    expect(desktopPick('http://localhost:4321/_desktop/pick/new')).toBe('new')
    expect(desktopPick('http://[::1]:4321/_desktop/pick/new')).toBe('new')
  })

  it('reads nothing off a host that is not loopback', () => {
    expect(desktopPick('https://127.0.0.1:4321/_desktop/pick/open')).toBeNull()
    expect(desktopPick('http://example.com/_desktop/pick/open')).toBeNull()
  })

  it('reads nothing off an unreserved path', () => {
    expect(desktopPick('http://127.0.0.1:4321/')).toBeNull()
    expect(desktopPick('http://127.0.0.1:4321/_desktop/pick/delete')).toBeNull()
    expect(desktopPick('http://127.0.0.1:4321/p/_desktop/pick/open')).toBeNull()
    expect(desktopPick('not a url')).toBeNull()
  })

  it('reads nothing when the reserved path carries a query or a fragment', () => {
    expect(
      desktopPick('http://127.0.0.1:4321/_desktop/pick/open?x=1'),
    ).toBeNull()
    expect(desktopPick('http://127.0.0.1:4321/_desktop/pick/new#a')).toBeNull()
  })
})

describe('isBoardPage', () => {
  const boards = [
    { url: 'http://127.0.0.1:4173' },
    { url: 'http://127.0.0.1:4180' },
  ]

  it("holds for a page on a running board's own origin", () => {
    expect(
      isBoardPage('http://127.0.0.1:4180/_desktop/pick/open', boards),
    ).toBe(true)
  })

  it("refuses a page on another port, such as a board's frame origin", () => {
    expect(
      isBoardPage('http://127.0.0.1:4174/_desktop/pick/open', boards),
    ).toBe(false)
  })

  it('refuses a loopback name the running board does not answer on', () => {
    expect(
      isBoardPage('http://localhost:4173/_desktop/pick/open', boards),
    ).toBe(false)
  })

  it('refuses every page while no board runs', () => {
    expect(isBoardPage('http://127.0.0.1:4173/_desktop/pick/open', [])).toBe(
      false,
    )
  })
})

describe('boardPick', () => {
  const boards = [{ url: 'http://127.0.0.1:4173' }]
  const pick = 'http://127.0.0.1:4173/_desktop/pick/new'

  it("answers a pick a running board's own page starts", () => {
    expect(boardPick(pick, 'http://127.0.0.1:4173/', boards)).toBe('new')
  })

  it("refuses a frame's page in the window aiming at the board's own pick address", () => {
    expect(
      boardPick(pick, 'http://127.0.0.1:4174/frames/web/home/a.html', boards),
    ).toBeNull()
  })

  it('refuses a board page navigating anywhere but the reserved path', () => {
    expect(
      boardPick(
        'http://127.0.0.1:4173/p/web/home',
        'http://127.0.0.1:4173/',
        boards,
      ),
    ).toBeNull()
  })
})
