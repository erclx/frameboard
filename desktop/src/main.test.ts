import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { recordBoard } from '@/server/servers/recent'
import { writeServerEntry } from '@/server/servers/registry'
import type { DesktopMessage } from '@/shared/desktop-pick'
import type { AddressFile } from '@/shared/records/address'

import {
  boardRequest,
  desktopRequest,
  isBoardPage,
  launch,
  messageScript,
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

/** Every request a board page can make, beside the path it navigates to. */
const REQUESTS = [
  ['pick/open', '/_desktop/pick/open'],
  ['pick/new', '/_desktop/pick/new'],
  ['update/check', '/_desktop/update/check'],
  ['update/restart', '/_desktop/update/restart'],
  ['updates/on', '/_desktop/updates/on'],
  ['updates/off', '/_desktop/updates/off'],
  ['capture-browser/install', '/_desktop/capture-browser/install'],
] as const

describe('desktopRequest', () => {
  it.each(REQUESTS)('reads %s off its reserved path', (request, path) => {
    expect(desktopRequest(`http://127.0.0.1:4321${path}`)).toBe(request)
  })

  it('reads a request off every loopback name', () => {
    expect([
      desktopRequest('http://localhost:4321/_desktop/pick/new'),
      desktopRequest('http://[::1]:4321/_desktop/pick/new'),
    ]).toEqual(['pick/new', 'pick/new'])
  })

  it('reads nothing off a host that is not loopback', () => {
    expect(
      desktopRequest('https://127.0.0.1:4321/_desktop/update/restart'),
    ).toBeNull()
    expect(
      desktopRequest('http://example.com/_desktop/update/restart'),
    ).toBeNull()
  })

  it.each([
    'http://127.0.0.1:4321/',
    'http://127.0.0.1:4321/_desktop/pick/delete',
    'http://127.0.0.1:4321/_desktop/update',
    'http://127.0.0.1:4321/p/_desktop/pick/open',
    'not a url',
  ])('reads nothing off the unreserved %s', (url) => {
    expect(desktopRequest(url)).toBeNull()
  })

  it.each(REQUESTS)(
    'reads nothing for %s off a path carrying a query or a fragment',
    (_request, path) => {
      expect([
        desktopRequest(`http://127.0.0.1:4321${path}?x=1`),
        desktopRequest(`http://127.0.0.1:4321${path}#a`),
      ]).toEqual([null, null])
    },
  )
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

describe('boardRequest', () => {
  const boards = [{ url: 'http://127.0.0.1:4173' }]

  it.each(REQUESTS)(
    "answers %s when a running board's own page asks",
    (request, path) => {
      expect(
        boardRequest(
          `http://127.0.0.1:4173${path}`,
          'http://127.0.0.1:4173/',
          boards,
        ),
      ).toBe(request)
    },
  )

  it.each(REQUESTS)(
    "refuses %s from a frame's page aiming at the board's own address",
    (_request, path) => {
      expect(
        boardRequest(
          `http://127.0.0.1:4173${path}`,
          'http://127.0.0.1:4174/frames/web/home/a.html',
          boards,
        ),
      ).toBeNull()
    },
  )

  it('refuses a page outside every running board', () => {
    expect(
      boardRequest(
        'http://127.0.0.1:4173/_desktop/update/restart',
        'https://example.com/',
        boards,
      ),
    ).toBeNull()
  })

  it('refuses a board page navigating anywhere but a reserved path', () => {
    expect(
      boardRequest(
        'http://127.0.0.1:4173/p/web/home',
        'http://127.0.0.1:4173/',
        boards,
      ),
    ).toBeNull()
  })
})

describe('messageScript', () => {
  it('hands the message to a listener in the page as it was sent', () => {
    const message: DesktopMessage = {
      type: 'state',
      state: {
        version: '0.73.0',
        update: {
          mode: 'link',
          automatic: true,
          known: {
            status: 'available',
            version: '0.74.0',
            url: 'https://github.com/a?b="</script>\u2028',
          },
          checking: false,
          failed: false,
          checkedAt: '2026-12-16T09:12:00.000Z',
        },
        captureBrowser: 'installed',
      },
    }
    const page = new EventTarget()
    const heard: unknown[] = []
    page.addEventListener('frameboard:desktop', (event) =>
      heard.push((event as CustomEvent).detail),
    )

    new Function('window', messageScript(message))(page)

    expect(heard).toEqual([message])
  })
})
