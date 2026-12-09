import { mkdir, realpath } from 'node:fs/promises'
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

/** Puts a served root at the top, matched by realpath so a board never lists twice. */
export async function recordBoard(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): Promise<void> {
  const real = await realOf(root)
  await change(env, (boards) => [
    { root: real, openedAt: now.toISOString() },
    ...boards.filter((entry) => entry.root !== real),
  ])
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

async function change(
  env: NodeJS.ProcessEnv,
  next: (boards: RecentBoard[]) => RecentBoard[],
): Promise<void> {
  const path = recentPath(env)
  await mkdir(dirname(path), { recursive: true })
  await withLocks([path], async () => {
    const current = await readFile(path)
    await writeRecord(path, {
      ...current,
      boards: next(current.boards).slice(0, RECENT_CAP),
    })
  })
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
