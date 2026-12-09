import { existsSync } from 'node:fs'
import { homedir } from 'node:os'

import { boardLabel } from '@/server/routes/servers'
import { readRecentBoards } from '@/server/servers/recent'
import { type FindLive, listServers } from '@/server/servers/registry'

/** A recorded board as the start card lists it. */
export interface StartBoard {
  root: string
  /** The folder the board belongs to, the one above any dot-named folder holding it. */
  name: string
  /** Where that folder sits, with the home folder as `~`. */
  folder: string
  running: boolean
}

export interface LaunchOptions {
  env?: NodeJS.ProcessEnv
  /** True when a folder exists, which a test replaces. */
  exists?: (path: string) => boolean
  /** Starts or reuses a board's server, resolving its write link, or null when it never answered. */
  openBoard: (root: string) => Promise<string | null>
  showBoard: (url: string) => Promise<void>
  showStart: () => Promise<void>
}

/**
 * What the window shows on launch: the newest recorded board whose folder
 * still exists, or the start card when none does or its server never answered.
 */
export async function launch({
  env = process.env,
  exists = existsSync,
  openBoard,
  showBoard,
  showStart,
}: LaunchOptions): Promise<void> {
  const root = (await recentRoots(env, exists))[0]
  const url = root === undefined ? null : await openBoard(root)
  return url === null ? showStart() : showBoard(url)
}

/**
 * The recorded boards whose folders still exist, newest first, each marked
 * running when its server answers, for the start card's list.
 */
export async function startBoards({
  env = process.env,
  exists = existsSync,
  find,
}: {
  env?: NodeJS.ProcessEnv
  exists?: (path: string) => boolean
  find?: FindLive
} = {}): Promise<StartBoard[]> {
  const [roots, running] = await Promise.all([
    recentRoots(env, exists),
    listServers({ env, ...(find ? { find } : {}) }),
  ])
  const live = new Set(running.map((entry) => entry.root))
  const home = env.HOME || homedir()
  return roots.map((root) => ({
    root,
    ...boardLabel(root, home),
    running: live.has(root),
  }))
}

async function recentRoots(
  env: NodeJS.ProcessEnv,
  exists: (path: string) => boolean,
): Promise<string[]> {
  return (await readRecentBoards(env))
    .map((entry) => entry.root)
    .filter((root) => exists(root))
}
