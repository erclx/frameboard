import { existsSync } from 'node:fs'
import { homedir } from 'node:os'

import { boardLabel } from '@/server/routes/servers'
import { readRecentBoards } from '@/server/servers/recent'
import { type FindLive, listServers } from '@/server/servers/registry'
import {
  DESKTOP_EVENT,
  DESKTOP_REQUESTS,
  type DesktopMessage,
  desktopPath,
  type DesktopRequest,
} from '@/shared/desktop-pick'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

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
 * What a navigation to a reserved loopback path asks the app for, or null for
 * any other address, a query or fragment included, so the rule stays as narrow
 * as the paths a board page sends.
 */
export function desktopRequest(url: string): DesktopRequest | null {
  const parsed = loopbackUrl(url)
  if (!parsed || parsed.search !== '' || parsed.hash !== '') return null
  return (
    DESKTOP_REQUESTS.find(
      (request) => parsed.pathname === desktopPath(request),
    ) ?? null
  )
}

/**
 * True when a page sits on a running board's own origin, so a frame's page on
 * the frame origin, loaded into the window by a link, never reaches the app.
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
 * What a navigation to `target` asks for, answered only when `from`, the page
 * that started it, is a running board's own, so a frame's page in the window
 * aiming at the board's address asks for nothing.
 */
export function boardRequest(
  target: string,
  from: string,
  boards: readonly { url: string }[],
): DesktopRequest | null {
  const request = desktopRequest(target)
  return request && isBoardPage(from, boards) ? request : null
}

/** The script that raises a message in a board page, the one thing the app ever runs there. */
export function messageScript(message: DesktopMessage): string {
  return `window.dispatchEvent(new CustomEvent(${JSON.stringify(DESKTOP_EVENT)}, { detail: ${JSON.stringify(message)} }))`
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
