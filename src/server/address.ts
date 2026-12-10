import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ADDRESS_FILE, RUN_FOLDER } from '@/shared/board-files'
import { type AddressFile, addressFileSchema } from '@/shared/records/address'
import { version } from '@/shared/version'

import { isAlive, isCode, readRecord, writeRecord } from './board/json-record'

/** How long a live server has to answer the health check. */
const HEALTH_TIMEOUT_MS = 5000

export function addressPath(root: string): string {
  return join(root, RUN_FOLDER, ADDRESS_FILE)
}

/** The address record for a server just bound, with a fresh token. */
export function newAddress({
  root,
  host,
  port,
  pid = process.pid,
  now = new Date(),
  tokens,
}: {
  root: string
  host: string
  port: number
  pid?: number
  now?: Date
  /** The `--tokens` sheet, recorded so the hook and `check` read it while this server runs. */
  tokens?: string
}): AddressFile {
  return {
    version: 1,
    url: `http://${host}:${port}`,
    host,
    port,
    pid,
    token: randomBytes(32).toString('hex'),
    root,
    startedAt: now.toISOString(),
    frameboard: version,
    ...(tokens === undefined ? {} : { tokens }),
  }
}

/** Makes `.run/` with the `.gitignore` that keeps everything in it out of git, returning its path. */
export async function ensureRunFolder(root: string): Promise<string> {
  const folder = join(root, RUN_FOLDER)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, '.gitignore'), '*\n')
  return folder
}

/**
 * Writes the address file mode 0600, since it holds the token. Windows ignores
 * the mode, so the folder's access list guards the file there.
 */
export async function writeAddress(
  root: string,
  address: AddressFile,
): Promise<void> {
  await ensureRunFolder(root)
  await writeRecord(addressPath(root), address, { mode: 0o600 })
}

/** The address file, or null when it is missing or does not read. */
export async function readAddress(root: string): Promise<AddressFile | null> {
  try {
    return await readRecord(addressPath(root), {
      schema: addressFileSchema,
      invalidCode: 'internal',
    })
  } catch {
    return null
  }
}

/** Removes the address file only while it still holds `token`, so a newer server's survives. */
export async function removeAddress(
  root: string,
  token: string,
): Promise<void> {
  try {
    const text = await readFile(addressPath(root), 'utf8')
    if ((JSON.parse(text) as { token?: unknown }).token !== token) return
    await rm(addressPath(root), { force: true })
  } catch (error) {
    if (isCode(error, 'ENOENT') || error instanceof SyntaxError) return
    throw error
  }
}

/**
 * Why a board has or lacks a live server. `unanswered` is a server whose pid
 * lives but whose health check timed out, such as one busy in its start
 * sweep. A refused connection, a dead pid, or another root reads as `none`.
 */
export type ServerProbe =
  | { state: 'live'; address: AddressFile }
  | { state: 'unanswered'; address: AddressFile }
  | { state: 'none' }

/** Reads the address file and asks its server for its health, saying why none answered. */
export async function probeServer(
  root: string,
  { timeoutMs = HEALTH_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<ServerProbe> {
  const address = await readAddress(root)
  if (!address || !isAlive(address.pid)) return { state: 'none' }
  try {
    const response = await fetch(`${address.url}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    })
    const health = (await response.json()) as { root?: unknown }
    return response.ok && health.root === root
      ? { state: 'live', address }
      : { state: 'none' }
  } catch (error) {
    return isTimeout(error)
      ? { state: 'unanswered', address }
      : { state: 'none' }
  }
}

/** Whether `error` is the abort `AbortSignal.timeout` raises, as opposed to a refused or reset connection. */
export function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError'
}

/**
 * The server recorded for this board when it is live: its pid answers and its
 * health check answers within 5000 ms with the same root. Anything else is
 * stale, and a new `serve` replaces it.
 */
export async function findLiveServer(
  root: string,
): Promise<AddressFile | null> {
  const probe = await probeServer(root)
  return probe.state === 'live' ? probe.address : null
}
