import { realpathSync } from 'node:fs'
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
  /** Set once the scratch prune has run, so it never runs again. */
  scratchPruned: z.boolean().optional(),
})

export type RecentBoard = z.infer<typeof recentBoardSchema>
type RecentFile = z.infer<typeof recentFileSchema>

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
  now: Date = new Date(),
): Promise<void> {
  const real = await realOf(root)
  await change(env, (boards) =>
    isScratchRoot(real)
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
): Promise<boolean> {
  const real = await realOf(root)
  let listed = false
  await change(env, (boards) => {
    listed = boards.some((entry) => entry.root === real || entry.root === root)
    return boards.filter((entry) => entry.root !== real && entry.root !== root)
  })
  return listed
}

/**
 * Whether a root is a review, capture, or drive copy, read off folder names
 * rather than the temp prefix alone, so a person's own board in /tmp stays.
 */
export function isScratchRoot(root: string, temp: string = tmpdir()): boolean {
  const path = segments(root).join('/')
  if (/(^|\/)(\.canon\/tmp|\.claude\/worktrees)\//.test(path)) return true
  const underTemp = [temp, realOrSelf(temp)].some((folder) =>
    `${path}/`.startsWith(`${segments(folder).join('/')}/`),
  )
  return underTemp && /(^|\/)test\/fixtures\/boards\//.test(path)
}

async function change(
  env: NodeJS.ProcessEnv,
  next: (boards: RecentBoard[]) => RecentBoard[],
): Promise<void> {
  const path = recentPath(env)
  await mkdir(dirname(path), { recursive: true })
  await withLocks([path], async () => {
    const current = await readFile(path)
    // Copies served before they took a state folder of their own, dropped once.
    const kept = current.scratchPruned
      ? current.boards
      : current.boards.filter((entry) => !isScratchRoot(entry.root))
    await writeRecord(path, {
      ...current,
      scratchPruned: true,
      boards: next(kept).slice(0, RECENT_CAP),
    })
  })
}

/** A path's folder names, whichever separator it was written with. */
function segments(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean)
}

function realOrSelf(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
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
