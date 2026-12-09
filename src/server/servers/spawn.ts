import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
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
  /** The folder the server runs in, where a dispatched session starts, else the nearest one above it that exists. */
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
    // A detached child on Windows opens a console window of its own unless hidden.
    {
      cwd: existing(cwd),
      env,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    },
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

/** The folder, or the nearest above it that exists, since a new board's folder is made by the serve it starts. */
function existing(folder: string): string {
  let dir = folder
  while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir)
  return dir
}
