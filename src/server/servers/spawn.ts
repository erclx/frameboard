import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

import type { AddressFile } from '@/shared/records/address'

import { findLiveServer } from '../address'
import type { FindLive } from './registry'

/** The running CLI as a command and its leading arguments, such as `[process.execPath, 'dist/cli.js']`. */
export type CliEntry = readonly [string, ...string[]]

/** Starts a board's server, resolving its address, or null when it never answered. */
export type SpawnBoard = (root: string) => Promise<AddressFile | null>

export interface SpawnOptions {
  entry: CliEntry
  /** The environment the server runs in, which picks its state folder. */
  env: NodeJS.ProcessEnv
  /** The folder the server runs in, where a dispatched session starts. */
  cwd: string
  find?: FindLive
  timeoutMs?: number
}

const SPAWN_TIMEOUT_MS = 10_000
const POLL_MS = 100

/**
 * Starts `serve --root <root>` detached, so it outlives the server that
 * started it, and waits for the address file it writes. A serve that finds
 * a live server for the root exits having reused it, which reads the same.
 */
export async function spawnBoard(
  root: string,
  {
    entry,
    env,
    cwd,
    find = findLiveServer,
    timeoutMs = SPAWN_TIMEOUT_MS,
  }: SpawnOptions,
): Promise<AddressFile | null> {
  const [command, ...leading] = entry
  const child = spawn(
    command,
    [...leading, 'serve', '--root', root, '--no-open', '--json'],
    { cwd, env, detached: true, stdio: 'ignore' },
  )
  let failed = false
  child.once('error', () => {
    failed = true
  })
  child.once('exit', (code) => {
    if (code !== 0) failed = true
  })
  child.unref()

  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline && !failed) {
    const live = await find(root)
    if (live) return live
    await sleep(POLL_MS)
  }
  return failed ? null : find(root)
}
