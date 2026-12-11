import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { type Command, Option } from 'commander'

import {
  findLiveServer,
  newAddress,
  removeAddress,
  writeAddress,
} from '@/server/address'
import { resolveBoard, startBoard } from '@/server/board/root'
import { openBoard } from '@/server/live/open-board'
import { DISPATCH_ENV } from '@/server/notes/dispatch'
import { recordBoard } from '@/server/servers/recent'
import { removeServerEntry, writeServerEntry } from '@/server/servers/registry'
import type { CliEntry } from '@/server/servers/spawn'
import { startServer } from '@/server/start'
import { FrameboardError } from '@/shared/errors'

import { postToBoard } from '../board-server'
import {
  act,
  addVerb,
  type CommonOptions,
  parsePort,
  type ProgramContext,
} from '../program'

const DEFAULT_PORT = 4173
/** How long a fresh server waits for a writing board tab left open by its predecessor to reconnect. */
const RECONNECT_WAIT_MS = 1000

interface ServeOptions extends CommonOptions {
  port: number
  open: boolean
  tokens?: string
  openRoute: boolean
  editButton: boolean
}

export function registerServe(
  program: Command,
  context: ProgramContext & { clientDir: string; facesDir: string },
): void {
  const { io } = context
  const command = addVerb(
    program,
    'serve',
    `Serve the board in a local browser. A note sent to a new session runs the shell command in ${DISPATCH_ENV}, read once at start, with the note in FRAMEBOARD_NOTE, FRAMEBOARD_NOTE_ID, FRAMEBOARD_SESSION, and FRAMEBOARD_ROOT. On Windows the command runs in cmd.exe, which expands %FRAMEBOARD_NOTE% before parsing, so a program there reads the note from its environment`,
  )
    .option(
      '-p, --port <port>',
      'port to listen on, falling back to a free one when the default is taken',
      parsePort,
      DEFAULT_PORT,
    )
    .option('--no-open', 'leave the browser alone')
    .option(
      '--tokens <path>',
      "a token sheet another tool manages, standing in for the board's tokens.css",
    )
    .option(
      '--edit-button',
      `offer a view-only tab an Edit button. Any program on this machine can then write to the board, send notes to a listening session, start one under ${DISPATCH_ENV}, generate images on the provider keys in the environment, open the phone link, and open or stop every other board running on the machine. What it was granted outlives the flag, until .run/board-key.json is deleted and the server restarts. A server already running keeps what it started with`,
      false,
    )
    // Hidden, since it makes any local browser a writer.
    .addOption(
      new Option(
        '--open-route',
        'answer /api/access/open with a fresh edit link per request',
      )
        .default(false)
        .hideHelp(),
    )

  act<ServeOptions>(command, context, async (_args, options, self) => {
    const tokens =
      options.tokens === undefined ? undefined : resolve(io.cwd, options.tokens)
    if (tokens !== undefined && !isFile(tokens)) {
      throw new FrameboardError(
        'tokens-not-found',
        `No token sheet at ${tokens}.`,
        { tokens },
      )
    }
    // Refused before the board starts, so it leaves nothing behind.
    const existing = await resolveBoard({
      root: options.root,
      cwd: io.cwd,
    }).catch(() => null)
    if (existing === null || (await findLiveServer(existing)) === null) {
      void context.clientDir
    }
    const { root, created } = await startBoard({
      root: options.root,
      cwd: io.cwd,
    })

    const live = await findLiveServer(root)
    if (live) {
      // The live server owns the tabs, so it decides whether one needs opening.
      const opened =
        options.open &&
        (
          (await postToBoard(live, '/api/open', {}).catch(() => null)) as {
            opened?: boolean
          } | null
        )?.opened === true
      return {
        data: {
          url: live.url,
          port: live.port,
          pid: live.pid,
          root,
          reused: true,
          // A different --tokens shows as a mismatch rather than a second server.
          tokens: live.tokens ?? null,
          created,
          opened,
        },
        human: `Frameboard is already serving ${root} on ${live.url}`,
      }
    }

    // Set before the address is written, since a bearer can reach the route from then on.
    let stop = () => {}
    const server = await startServer({
      clientDir: context.clientDir,
      facesDir: context.facesDir,
      root,
      tokens,
      port: options.port,
      strictPort: self.getOptionValueSource('port') !== 'default',
      openUrl: io.openUrl,
      dispatch: dispatchCommand(io.cwd),
      openRoute: options.openRoute,
      editButton: options.editButton,
      shutdown: () => stop(),
      env: io.env,
      cliEntry: resolveCliEntry(),
    })
    const address = newAddress({
      root,
      host: server.hostname,
      port: server.port,
      tokens,
    })
    let stopping: Promise<void> | undefined
    stop = () => {
      stopping ??= Promise.all([
        removeAddress(root, address.token),
        removeServerEntry(address, io.env),
      ]).then(server.close, server.close)
    }
    // A spawner asks for a ticket the moment it reads the address, so the
    // token works before the file exists and nothing else knows it yet.
    server.authorize(address.token)
    await writeAddress(root, address)
    await writeServerEntry(address, io.env)
    await recordBoard(root, io.env)
    io.signal?.addEventListener('abort', stop, { once: true })

    const opened =
      options.open &&
      (await openBoard({
        tabs: server.tabs,
        url: server.boardUrl,
        open: io.openUrl,
        graceMs: RECONNECT_WAIT_MS,
      }))

    return {
      data: {
        url: address.url,
        port: address.port,
        pid: address.pid,
        root,
        reused: false,
        tokens: tokens ?? null,
        created,
        opened,
      },
      human: `Frameboard is serving ${root} on ${address.url}`,
    }
  })
}

/**
 * The developer's dispatch command, read from this process's environment
 * alone, never from a file a repository carries, so a cloned board cannot
 * make Send run anything.
 */
function dispatchCommand(
  cwd: string,
): { command: string; cwd: string; env: NodeJS.ProcessEnv } | undefined {
  const command = process.env[DISPATCH_ENV]?.trim()
  return command ? { command, cwd, env: process.env } : undefined
}

/**
 * The command a board the home rail starts runs `serve` through: the runtime
 * and the CLI's own entry, read off this module's place rather than the
 * process's script, which a dev server or a test runner owns instead.
 */
export function resolveCliEntry(moduleUrl: string = import.meta.url): CliEntry {
  // The bundle is one file, so a built run's module is the entry itself.
  const entry = moduleUrl.endsWith('.ts')
    ? new URL('../index.ts', moduleUrl)
    : new URL(moduleUrl)
  return [process.execPath, fileURLToPath(entry)]
}

/** True for a file, and false for a folder or a path that does not exist. */
function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false
}
