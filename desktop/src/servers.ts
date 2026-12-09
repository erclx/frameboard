import { findLiveServer } from '@/server/address'
import { boardFolder, postTarget } from '@/server/routes/servers'
import type { FindLive } from '@/server/servers/registry'
import { type SpawnBoard, spawnBoard } from '@/server/servers/spawn'
import type { AddressFile } from '@/shared/records/address'

/** Posts to a board's bearer route, resolving its envelope, or null when it does not answer. */
export type PostTarget = (target: AddressFile, path: string) => Promise<unknown>

export interface ServersOptions {
  /** Starts a board's server when none answers for it. */
  spawn: SpawnBoard
  find?: FindLive
  post?: PostTarget
}

export interface Servers {
  /** A write link for the board, its server started when none answers, or null when it never did. */
  open(root: string): Promise<string | null>
  /** Stops the servers this app started, leaving one a terminal started running. */
  stopStarted(): Promise<void>
}

/**
 * The app's servers: a board already served is reused and left alone, and
 * one the app had to start is stopped on quit through its own bearer.
 */
export function createServers({
  spawn,
  find = findLiveServer,
  post = postTarget,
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
      const stopping = [...started.values()]
      started.clear()
      await Promise.all(stopping.map((live) => post(live, '/api/shutdown')))
    },
  }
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
