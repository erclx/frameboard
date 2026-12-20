import { mkdir, readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'

import { z } from 'zod'

import type { AddressFile } from '@/shared/records/address'

import { findLiveServer } from '../address'
import { isCode, isHeld, readRecord, writeRecord } from '../board/json-record'

/**
 * One running server as the machine-wide folder records it. It never carries
 * the token, which stays in the board's own address file at mode 0600.
 */
export const serverEntrySchema = z.looseObject({
  version: z.literal(1),
  url: z.string(),
  root: z.string(),
  pid: z.int().min(1),
  startedAt: z.iso.datetime(),
  frameboard: z.string(),
})

export type ServerEntry = z.infer<typeof serverEntrySchema>

/** Finds the live server for a board root, which a test replaces. */
export type FindLive = (root: string) => Promise<AddressFile | null>

const ENTRY_NAME = /^\d+-\d+\.json$/

/**
 * `%LOCALAPPDATA%\frameboard\servers` on Windows. On macOS and Linux alike,
 * `$XDG_STATE_HOME/frameboard/servers`, else `~/.local/state/frameboard/servers`.
 */
export function serversDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') {
    const base =
      env.LOCALAPPDATA && win32.isAbsolute(env.LOCALAPPDATA)
        ? env.LOCALAPPDATA
        : win32.join(env.USERPROFILE || homedir(), 'AppData', 'Local')
    return win32.join(base, 'frameboard', 'servers')
  }
  const base = env.XDG_STATE_HOME?.startsWith('/')
    ? env.XDG_STATE_HOME
    : join(env.HOME || homedir(), '.local', 'state')
  return join(base, 'frameboard', 'servers')
}

/** The entry for a server's address, leaving out the token and everything else. */
export function entryOf(address: AddressFile): ServerEntry {
  return {
    version: 1,
    url: address.url,
    root: address.root,
    pid: address.pid,
    startedAt: address.startedAt,
    frameboard: address.frameboard,
  }
}

/**
 * Records a server just bound as `<pid>-<port>.json`, the only file it ever
 * writes there. The port keeps apart servers one process runs, as a test does.
 */
export async function writeServerEntry(
  address: AddressFile,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const folder = serversDir(env)
  await mkdir(folder, { recursive: true })
  await writeRecord(entryPath(folder, address), entryOf(address))
}

/**
 * Removes a server's entry, quietly when it is already gone. One Windows
 * holds stays on disk, where the next list removes it.
 */
export async function removeServerEntry(
  address: AddressFile,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  await removeUnlessHeld(entryPath(serversDir(env), address))
}

async function removeUnlessHeld(path: string): Promise<void> {
  try {
    await rm(path, { force: true })
  } catch (error) {
    if (!isHeld(error)) throw error
  }
}

function entryPath(folder: string, address: AddressFile): string {
  return join(folder, `${address.pid}-${address.port}.json`)
}

/**
 * The servers that answer for their board, oldest first. An entry whose board
 * no longer answers with the same pid and url is removed, so a server killed before
 * its exit ran, or a pid reused by another process, never lists.
 * One Windows holds is left for a later list to remove.
 */
export async function listServers({
  env = process.env,
  find = findLiveServer,
}: { env?: NodeJS.ProcessEnv; find?: FindLive } = {}): Promise<ServerEntry[]> {
  const folder = serversDir(env)
  let names: string[]
  try {
    names = await readdir(folder)
  } catch (error) {
    if (isCode(error, 'ENOENT')) return []
    throw error
  }
  const checked = await Promise.all(
    names
      .filter((name) => ENTRY_NAME.test(name))
      .map(async (name) => {
        const path = join(folder, name)
        const entry = await readEntry(path)
        const live = entry && (await find(entry.root))
        if (entry && live?.pid === entry.pid && live.url === entry.url) {
          return entry
        }
        await removeUnlessHeld(path)
        return null
      }),
  )
  return checked
    .filter((entry): entry is ServerEntry => entry !== null)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
}

async function readEntry(path: string): Promise<ServerEntry | null> {
  try {
    return await readRecord(path, {
      schema: serverEntrySchema,
      invalidCode: 'internal',
    })
  } catch {
    return null
  }
}
