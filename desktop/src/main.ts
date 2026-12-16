import { existsSync } from 'node:fs'
import { homedir } from 'node:os'

import { boardLabel } from '@/server/routes/servers'
import { readRecentBoards } from '@/server/servers/recent'
import { type FindLive, listServers } from '@/server/servers/registry'
import { type DesktopPickKind, desktopPickPath } from '@/shared/desktop-pick'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])
const PICK_KINDS: readonly DesktopPickKind[] = ['open', 'new']

/** A recorded board as the start card lists it. */
export interface StartBoard {
  root: string
  /** The board's title, else the folder it belongs to, the one above any dot-named folder holding it. */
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
  return Promise.all(
    roots.map(async (root) => ({
      root,
      ...(await boardLabel(root, home)),
      running: live.has(root),
    })),
  )
}

async function recentRoots(
  env: NodeJS.ProcessEnv,
  exists: (path: string) => boolean,
): Promise<string[]> {
  return (await readRecentBoards(env))
    .map((entry) => entry.root)
    .filter((root) => exists(root))
}

/** True for a plain-http page on this machine, the only kind a board serves. */
export function isLoopback(url: string): boolean {
  return loopbackUrl(url) !== null
}

/**
 * Which system picker a navigation to the reserved loopback path asks for, or
 * null for any other address, a query or fragment included, so the rule stays
 * as narrow as the one path the rail sends.
 */
export function desktopPick(url: string): DesktopPickKind | null {
  const parsed = loopbackUrl(url)
  if (!parsed || parsed.search !== '' || parsed.hash !== '') return null
  return (
    PICK_KINDS.find((kind) => parsed.pathname === desktopPickPath(kind)) ?? null
  )
}

/**
 * True when a page sits on a running board's own origin, so a frame's page on
 * the frame origin, loaded into the window by a link, never reaches the picker.
 */
export function isBoardPage(
  url: string,
  boards: readonly { url: string }[],
): boolean {
  const page = loopbackUrl(url)
  if (!page) return false
  return boards.some((board) => loopbackUrl(board.url)?.origin === page.origin)
}

/**
 * Which picker a navigation to `target` asks for, answered only when `from`,
 * the page that started it, is a running board's own, so a frame's page in the
 * window aiming at the board's address opens nothing.
 */
export function boardPick(
  target: string,
  from: string,
  boards: readonly { url: string }[],
): DesktopPickKind | null {
  const kind = desktopPick(target)
  return kind && isBoardPage(from, boards) ? kind : null
}

function loopbackUrl(url: string): URL | null {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname)
      ? parsed
      : null
  } catch {
    return null
  }
}
