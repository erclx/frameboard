import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'

import type { Command } from 'commander'

import { findLiveServer } from '@/server/address'
import { resolveBoard } from '@/server/board/root'
import { listServers, type ServerEntry } from '@/server/servers/registry'
import { FrameboardError } from '@/shared/errors'

import { postToBoard } from '../board-server'
import {
  act,
  addVerb,
  type CommonOptions,
  type ProgramContext,
} from '../program'

/** One running server as the verb prints it, `self` marking the board this command resolved. */
export interface ListedServer {
  url: string
  root: string
  pid: number
  startedAt: string
  version: string
  self: boolean
}

export function registerServers(
  program: Command,
  context: ProgramContext,
): void {
  const { io } = context
  const servers = addVerb(
    program,
    'servers',
    'List the Frameboard servers running on this machine, oldest first',
  ).enablePositionalOptions()

  act<CommonOptions>(servers, context, async (_args, options) => {
    const own = await resolveBoard({ root: options.root, cwd: io.cwd }).catch(
      () => null,
    )
    const listed = (await listServers({ env: io.env })).map(
      (entry): ListedServer => ({
        url: entry.url,
        root: entry.root,
        pid: entry.pid,
        startedAt: entry.startedAt,
        version: entry.frameboard,
        self: entry.root === own,
      }),
    )
    return {
      data: { servers: listed },
      human:
        listed.length === 0
          ? 'No Frameboard servers are running.'
          : listed
              .map(
                (server) =>
                  `${server.url}  ${server.root}${server.self ? '  (this board)' : ''}`,
              )
              .join('\n'),
    }
  })

  act<CommonOptions>(
    addVerb(
      servers,
      'stop',
      'Stop a running Frameboard server, named by its board folder or its url',
    ).argument(
      '<board>',
      'the board folder the server shows, the folder holding it, or its url',
    ),
    context,
    async ([board = ''], _options) => {
      const entry = await findEntry(board, await listServers({ env: io.env }))
      const live = entry && (await findLiveServer(entry.root))
      if (!entry || !live) {
        throw new FrameboardError(
          'server-not-running',
          `No Frameboard server is running for ${board}. Run frameboard servers to list them.`,
          { board },
        )
      }
      await postToBoard(live, '/api/shutdown', {})
      return {
        data: { url: live.url, root: live.root, pid: live.pid, stopped: true },
        human: `Stopped the Frameboard server for ${live.root} on ${live.url}`,
      }
    },
  )

  /** The listed server a url or a board folder names, matched by origin or by real path. */
  async function findEntry(
    board: string,
    listed: ServerEntry[],
  ): Promise<ServerEntry | undefined> {
    const origin = originOf(board)
    if (origin !== null) {
      return listed.find((entry) => originOf(entry.url) === origin)
    }
    const path = resolve(io.cwd, board)
    const real = await realpath(path).catch(() => path)
    // A repository folder names the board serve finds from it, as the palette shows it.
    const found =
      listed.find((entry) => entry.root === real) ??
      (await resolveBoard({ cwd: real }).then(
        (root) => listed.find((entry) => entry.root === root),
        () => undefined,
      ))
    return found
  }
}

function originOf(text: string): string | null {
  if (!/^https?:\/\//.test(text)) return null
  try {
    return new URL(text).origin
  } catch {
    return null
  }
}
