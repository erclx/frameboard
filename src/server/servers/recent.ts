import { mkdir, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { z } from 'zod'

import { readRecord, withLocks, writeRecord } from '../board/json-record'
import { serversDir } from './registry'

/** How many boards the record keeps, newest first. */
export const RECENT_CAP = 20

const recentBoardSchema = z.looseObject({
  root: z.string().min(1),
  openedAt: z.iso.datetime(),
})

/**
 * Every board served on the machine, newest first, which the home rail lists
 * and a desktop app will read. Loose, so a key a later writer adds survives.
 */
const recentFileSchema = z.looseObject({
  version: z.literal(1),
  boards: z.array(recentBoardSchema),
})

export type RecentBoard = z.infer<typeof recentBoardSchema>
type RecentFile = z.infer<typeof recentFileSchema>

export interface RecentOptions {
  /** The temp folders a throwaway board sits under, `tempFolders(env)` unless a test names its own. */
  temps?: readonly string[]
}

/** `recent.json` beside the `servers/` folder, so both machine-wide records share one state folder. */
export function recentPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(dirname(serversDir(env)), 'recent.json')
}

/** The recorded boards, newest first, a missing or unreadable file reading as none. */
export async function readRecentBoards(
  env: NodeJS.ProcessEnv = process.env,
): Promise<RecentBoard[]> {
  return (await readFile(recentPath(env))).boards
}

/**
 * Puts a served root at the top, matched by realpath so a board never lists
 * twice. A scratch copy is never listed, though it still lists as running.
 */
export async function recordBoard(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
  { now = new Date(), ...options }: RecentOptions & { now?: Date } = {},
): Promise<void> {
  const real = await realOf(root)
  await change(env, options, (boards, temps) =>
    isScratchRoot(real, temps)
      ? boards
      : [
          { root: real, openedAt: now.toISOString() },
          ...boards.filter((entry) => entry.root !== real),
        ],
  )
}

/** Drops a root from the record, leaving its folder alone. True when it was listed. */
export async function forgetBoard(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
  options: RecentOptions = {},
): Promise<boolean> {
  const real = await realOf(root)
  let listed = false
  await change(env, options, (boards) => {
    listed = boards.some((entry) => entry.root === real || entry.root === root)
    return boards.filter((entry) => entry.root !== real && entry.root !== root)
  })
  return listed
}

/**
 * Whether a root is a throwaway board: a review, capture, drive, or dev copy
 * read off folder names, or any board under a temp folder or a Claude job's
 * `tmp/`, since agents and tests make those and a person never does.
 */
export function isScratchRoot(root: string, temps: readonly string[]): boolean {
  const path = segments(root)
  return (
    /(^|\/)(\.canon\/tmp|\.claude\/worktrees|\.claude\/jobs\/[^/]+\/tmp|test\/fixtures\/boards)\//.test(
      `${path.join('/')}/`,
    ) || temps.some((temp) => isUnder(path, segments(temp)))
  )
}

/**
 * The folders a throwaway board sits under: the env's `TMPDIR`, `TEMP`, or
 * `TMP`, else the OS default, plus `/tmp` and `/private/tmp` off Windows.
 * Each is realpathed, since a recorded root is one and macOS links `/tmp`.
 */
export async function tempFolders(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<string[]> {
  const named = env.TMPDIR || env.TEMP || env.TMP || tmpdir()
  const posix = platform === 'win32' ? [] : ['/tmp', '/private/tmp']
  return [...new Set(await Promise.all([named, ...posix].map(realOf)))]
}

async function change(
  env: NodeJS.ProcessEnv,
  options: RecentOptions,
  next: (boards: RecentBoard[], temps: readonly string[]) => RecentBoard[],
): Promise<void> {
  const path = recentPath(env)
  const temps = options.temps ?? (await tempFolders(env))
  await mkdir(dirname(path), { recursive: true })
  await withLocks([path], async () => {
    const current = await readFile(path)
    // A board recorded before it counted as scratch leaves on the next write.
    const kept = current.boards.filter(
      (entry) => !isScratchRoot(entry.root, temps),
    )
    await writeRecord(path, {
      ...current,
      boards: next(kept, temps).slice(0, RECENT_CAP),
    })
  })
}

/** Whether a path's folder names start with a folder's, case aside on a Windows drive. */
function isUnder(path: string[], folder: string[]): boolean {
  if (folder.length === 0 || path.length <= folder.length) return false
  const fold = /^[A-Za-z]:$/.test(folder[0] ?? '')
  return folder.every((name, index) => {
    const own = path[index] ?? ''
    return fold ? own.toLowerCase() === name.toLowerCase() : own === name
  })
}

/** A path's folder names, whichever separator it was written with. */
function segments(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean)
}

async function readFile(path: string): Promise<RecentFile> {
  try {
    return await readRecord(path, {
      schema: recentFileSchema,
      invalidCode: 'internal',
      empty: () => ({ version: 1, boards: [] }),
    })
  } catch {
    // A hand-broken record costs the list, never a serve.
    return { version: 1, boards: [] }
  }
}

/** The realpath, or the resolved path for a folder since moved or deleted. */
async function realOf(root: string): Promise<string> {
  try {
    return await realpath(root)
  } catch {
    return resolve(root)
  }
}
