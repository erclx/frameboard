import { execFile } from 'node:child_process'
import { win32 } from 'node:path'
import { promisify } from 'node:util'

import { findLiveServer } from '@/server/address'
import { boardFolder, postTarget } from '@/server/routes/servers'
import type { FindLive } from '@/server/servers/registry'
import { type SpawnBoard, spawnBoard } from '@/server/servers/spawn'
import type { AddressFile } from '@/shared/records/address'

const execFileAsync = promisify(execFile)

/** Posts to a board's bearer route, resolving its envelope, or null when it does not answer. */
export type PostTarget = (target: AddressFile, path: string) => Promise<unknown>

export interface ServersOptions {
  /** Starts a board's server when none answers for it. */
  spawn: SpawnBoard
  find?: FindLive
  post?: PostTarget
  /** The running servers, each without its token. */
  list: () => Promise<{ root: string; pid: number }[]>
  /** True for a server process running on the app's own binary. */
  ownedPid: (pid: number) => Promise<boolean>
}

export interface Servers {
  /** A write link for the board, its server started when none answers, or null when it never did. */
  open(root: string): Promise<string | null>
  /** Stops the servers this app started, leaving one a terminal started running. */
  stopStarted(): Promise<void>
}

/**
 * The app's servers: a board already served is reused and left alone, and
 * one the app started is stopped on quit through its own bearer. A board the
 * home rail started inside the app runs on the app's binary too, so it stops.
 */
export function createServers({
  spawn,
  find = findLiveServer,
  post = postTarget,
  list,
  ownedPid,
}: ServersOptions): Servers {
  const started = new Map<string, AddressFile>()
  return {
    async open(root) {
      let live = await find(root)
      if (!live) {
        live = await spawn(root)
        if (live) started.set(root, live)
      }
      if (!live) return null
      const minted = await post(live, '/api/access/ticket')
      const url = (minted as { data?: { url?: unknown } } | null)?.data?.url
      return typeof url === 'string' ? url : null
    },
    async stopStarted() {
      const stopping = [...started.values(), ...(await railStarted())]
      started.clear()
      await Promise.all(stopping.map((live) => post(live, '/api/shutdown')))
    },
  }

  /** Live servers on the app's binary that the app did not start itself, with their tokens. */
  async function railStarted(): Promise<AddressFile[]> {
    const running = await list().catch(() => [])
    const found = await Promise.all(
      running
        .filter((entry) => !started.has(entry.root))
        .map(async (entry) => {
          if (!(await ownedPid(entry.pid))) return null
          const live = await find(entry.root)
          return live?.pid === entry.pid ? live : null
        }),
    )
    return found.filter((live): live is AddressFile => live !== null)
  }
}

/**
 * True when the process was started through `binary`, read off its command
 * line, or on Windows off its image name. A process that is gone, or a `ps`
 * or `tasklist` that fails, reads as false.
 */
export async function runsOn(pid: number, binary: string): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync('tasklist', [
        '/FI',
        `PID eq ${pid}`,
        '/FO',
        'CSV',
        '/NH',
      ])
      return imageIs(stdout, binary)
    }
    const { stdout } = await execFileAsync('ps', [
      '-p',
      String(pid),
      '-o',
      'args=',
    ])
    return stdout.trim().startsWith(binary)
  } catch {
    return false
  }
}

/**
 * True when a `tasklist /FO CSV /NH` row names the image `binary` runs as,
 * without case. A missing process prints an `INFO:` line rather than a row.
 */
export function imageIs(stdout: string, binary: string): boolean {
  const image = /^"([^"]*)"/.exec(stdout.trim())?.[1]
  return image?.toLowerCase() === win32.basename(binary).toLowerCase()
}

export interface AppSpawnOptions {
  /** The bundled `cli.js`. */
  cli: string
  env: NodeJS.ProcessEnv
  /** The app's own binary, which runs the CLI as Node. */
  execPath?: string
  timeoutMs?: number
}

/**
 * Starts `serve` on the bundled CLI with the app's binary running as Node,
 * so no Node install is needed. The flag reaches every board the home rail
 * starts from that server too, since each runs `serve` through the same binary.
 */
export function appSpawn({
  cli,
  env,
  execPath = process.execPath,
  timeoutMs,
}: AppSpawnOptions): SpawnBoard {
  return (root) =>
    spawnBoard(root, {
      entry: [execPath, cli],
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      cwd: boardFolder(root),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    })
}
