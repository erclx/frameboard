import type { Dirent } from 'node:fs'
import { access as reach, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { BOARD_FILE, DEFAULT_BOARD_FOLDER } from '@/shared/board-files'
import { FrameboardError } from '@/shared/errors'
import type { AddressFile } from '@/shared/records/address'

import { type Access, requireWriter } from '../access/guard'
import { findLiveServer } from '../address'
import { isCode } from '../board/json-record'
import { openFolderTarget, renameBoard, strayEntries } from '../board/root'
import {
  forgetBoard,
  isScratchRoot,
  readRecentBoards,
  tempFolders,
} from '../servers/recent'
import { type FindLive, listServers } from '../servers/registry'
import { type CliEntry, type SpawnBoard, spawnBoard } from '../servers/spawn'
import { answerRefusal, parseBody } from './envelope'
import { boardFolder, boardLabel, postTarget } from './servers'

/** The most folders one browse lists, so a huge folder answers in bounded time. */
export const BROWSE_LIMIT = 500

/** A board the home rail lists, recorded or running. */
export interface BoardRow {
  root: string
  /** The board's title, else the folder it belongs to, the one above any dot-named folder holding it. */
  name: string
  /** Where that folder sits, with the home folder as `~`. */
  folder: string
  running: boolean
  /** The board this server shows. */
  self: boolean
  /** Stopped, and its folder holds no `board.json`, so the rail refuses to start it. */
  missing: boolean
}

/** One folder a browse lists. */
export interface BrowsedFolder {
  name: string
  path: string
  /** Holds `board.json` or a `.frameboard/` board, so Open folder opens it as one. */
  board: boolean
}

export interface BrowseResult {
  path: string
  parent: string | null
  home: string
  /** The board the folder opens as, itself or its `.frameboard/`, absent for a plain folder. */
  board: string | null
  /** Holds files that are not a board, so Open folder needs a board folder name inside it. */
  populated: boolean
  folders: BrowsedFolder[]
  truncated: boolean
}

export interface BoardsRouteOptions {
  env?: NodeJS.ProcessEnv
  find?: FindLive
  /** The running CLI, which a started board's `serve` runs as. Absent, nothing starts. */
  cliEntry?: CliEntry
  /** Starts a board's server, which a test replaces. */
  spawn?: SpawnBoard
  /**
   * True when a file exists, read off the main thread, so a macOS privacy
   * prompt on one folder delays its listing and never the server. A test
   * replaces it.
   */
  exists?: (path: string) => Promise<boolean>
  /** The temp folders whose boards stay off the rail, `tempFolders(env)` unless a test names its own. */
  temps?: readonly string[]
}

const RootBody = z.object({ root: z.string().min(1) })
/** Any characters, since a title never names a folder, and the write refuses one past its limit. */
const RenameBody = z.object({ root: z.string().min(1), title: z.string() })
const BrowseBody = z.object({ path: z.string().min(1).optional() })
const OpenBody = z.object({
  folder: z.string().min(1),
  name: z.string().min(1).optional(),
})

/**
 * Lists the boards served on this machine, browses folders, and opens,
 * starts, or renames a board. Each route lists folders on disk or starts a process, so
 * every one mounts the writer guard, and start serves only a recorded root.
 */
export function boardsRoutes(
  root: string,
  access: Access,
  {
    env = process.env,
    find = findLiveServer,
    cliEntry,
    spawn = cliEntry
      ? (target) =>
          spawnBoard(target, {
            entry: cliEntry,
            env,
            cwd: boardFolder(target),
            find,
          })
      : undefined,
    exists = fileExists,
    temps,
  }: BoardsRouteOptions = {},
): Hono {
  const app = new Hono()
  app.onError(answerRefusal)
  app.use('/api/boards/*', requireWriter(access))

  const home = env.HOME || homedir()
  /** Starts in flight by root, so two picks of one board spawn one server. */
  const starting = new Map<string, Promise<AddressFile | null>>()
  /** Read once, since the env's temp folder holds for the server's life. */
  const scratchTemps = temps ? Promise.resolve(temps) : tempFolders(env)

  // POSTs throughout, since a same-origin GET carries no Origin and the guard needs one.
  app.post('/api/boards/list', async (c) => {
    const [recent, running, folders] = await Promise.all([
      readRecentBoards(env),
      listServers({ env, find }),
      scratchTemps,
    ])
    const live = new Set([root, ...running.map((entry) => entry.root)])
    // A scratch copy stays off the rail, recorded by an older build or running, and the palette still lists it.
    const roots = [
      ...new Set(
        [...recent, ...running]
          .map((entry) => entry.root)
          .filter((each) => !isScratchRoot(each, folders)),
      ),
    ]
    if (!roots.includes(root)) roots.unshift(root)
    // Only a stopped board is checked, since a live server answers for its own folder.
    const boards: BoardRow[] = await Promise.all(
      roots.map(async (each) => {
        const running = live.has(each)
        return {
          root: each,
          ...(await boardLabel(each, home)),
          running,
          self: each === root,
          missing: !running && !(await exists(join(each, BOARD_FILE))),
        }
      }),
    )
    return c.json({ ok: true, data: { boards } })
  })

  app.post('/api/boards/browse', async (c) => {
    const { path = home } = await parseBody(c.req.raw, BrowseBody)
    return c.json({ ok: true, data: await browse(path, home, exists) })
  })

  app.post('/api/boards/open', async (c) => {
    const body = await parseBody(c.req.raw, OpenBody)
    if (!isAbsolute(body.folder)) {
      throw new FrameboardError('usage', 'The folder must be an absolute path.')
    }
    const target = await openFolderTarget(body)
    return opened(c, target, await launch(target))
  })

  app.post('/api/boards/start', async (c) => {
    const { root: wanted } = await parseBody(c.req.raw, RootBody)
    await assertListed(wanted, 'started')
    return opened(c, wanted, await launch(wanted))
  })

  app.post('/api/boards/rename', async (c) => {
    const { root: wanted, title } = await parseBody(c.req.raw, RenameBody)
    await assertListed(wanted, 'renamed')
    await renameBoard(wanted, title)
    const { name } = await boardLabel(wanted, home)
    return c.json({ ok: true, data: { root: wanted, name } })
  })

  app.post('/api/boards/forget', async (c) => {
    const { root: wanted } = await parseBody(c.req.raw, RootBody)
    const forgotten = await forgetBoard(wanted, env, {
      temps: await scratchTemps,
    })
    return c.json({ ok: true, data: { root: wanted, forgotten } })
  })

  /**
   * Refuses a root the rail does not list, and a stopped one whose folder
   * holds no board any more, since acting on either would make a board there.
   */
  async function assertListed(
    wanted: string,
    act: 'started' | 'renamed',
  ): Promise<void> {
    // A running board the record lacks is listed too.
    const [recent, running] = await Promise.all([
      readRecentBoards(env),
      listServers({ env, find }),
    ])
    const live =
      wanted === root || running.some((entry) => entry.root === wanted)
    if (!live && !recent.some((entry) => entry.root === wanted)) {
      throw new FrameboardError(
        'board-not-found',
        `${wanted} is not on the recent boards, so it cannot be ${act} from here.`,
        { root: wanted },
      )
    }
    if (!live && !(await exists(join(wanted, BOARD_FILE)))) {
      throw new FrameboardError(
        'board-not-found',
        `${wanted} holds no board any more, so it cannot be ${act}.`,
        { root: wanted },
      )
    }
  }

  /** The board's live server, started when none answers, or null when it never did. */
  async function launch(target: string): Promise<AddressFile | null> {
    const live = await find(target)
    if (live) return live
    if (!spawn) {
      throw new FrameboardError(
        'server-not-running',
        `No Frameboard server is running for ${target}, and this server cannot start one.`,
        { root: target },
      )
    }
    let pending = starting.get(target)
    if (!pending) {
      pending = spawn(target).finally(() => starting.delete(target))
      starting.set(target, pending)
    }
    return pending
  }

  return app
}

/** Answers a started board's single-use link, minted with its own bearer. */
async function opened(
  c: Context,
  target: string,
  live: AddressFile | null,
): Promise<Response> {
  const minted = live && (await postTarget(live, '/api/access/ticket'))
  const url = (minted as { data?: { url?: unknown } } | null)?.data?.url
  if (typeof url !== 'string') {
    throw new FrameboardError(
      'server-not-running',
      `The Frameboard server for ${target} did not start.`,
      { root: target },
    )
  }
  return c.json({ ok: true, data: { root: target, url } })
}

async function browse(
  path: string,
  home: string,
  exists: (path: string) => Promise<boolean>,
): Promise<BrowseResult> {
  if (!isAbsolute(path)) {
    throw new FrameboardError('usage', 'The path must be an absolute path.')
  }
  let real: string
  try {
    real = await realpath(path)
    if (!(await stat(real)).isDirectory()) throw new Error('not a folder')
  } catch {
    throw new FrameboardError('board-not-found', `No folder at ${path}.`, {
      root: path,
    })
  }

  let entries: Dirent[]
  try {
    entries = await readdir(real, { withFileTypes: true })
  } catch (error) {
    if (isCode(error, 'EACCES') || isCode(error, 'EPERM')) entries = []
    else throw error
  }
  const names = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  const [folders, board] = await Promise.all([
    Promise.all(
      names.slice(0, BROWSE_LIMIT).map(async (name) => {
        const child = join(real, name)
        return {
          name,
          path: child,
          board: (await boardOf(child, exists)) !== null,
        }
      }),
    ),
    boardOf(real, exists),
  ])
  const parent = dirname(real)
  return {
    path: real,
    parent: parent === real ? null : parent,
    home,
    board,
    // After the child checks, whose prompts are answered by then, since this scan reads some children synchronously.
    populated: board === null && (await strayEntries(real)).length > 0,
    folders,
    truncated: names.length > BROWSE_LIMIT,
  }
}

/** The board a folder opens as, itself or its `.frameboard/`, else null. */
async function boardOf(
  folder: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string | null> {
  if (await exists(join(folder, BOARD_FILE))) return folder
  const hidden = join(folder, DEFAULT_BOARD_FOLDER)
  return (await exists(join(hidden, BOARD_FILE))) ? hidden : null
}

function fileExists(path: string): Promise<boolean> {
  return reach(path).then(
    () => true,
    () => false,
  )
}
