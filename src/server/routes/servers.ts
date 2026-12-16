import { homedir } from 'node:os'
import { basename, sep } from 'node:path'

import { type Context, Hono } from 'hono'
import { z } from 'zod'

import type { AddressFile } from '@/shared/records/address'

import { type Access, isWriter, requireWriter } from '../access/guard'
import { findLiveServer } from '../address'
import { boardTitle } from '../board/root'
import {
  type FindLive,
  listServers,
  type ServerEntry,
} from '../servers/registry'
import { answerRefusal, parseBody } from './envelope'

/** Long enough for the answer to leave before the server closes its connections. */
const SHUTDOWN_DELAY_MS = 50
/** How long another board's server has to answer before it reads as gone. */
const TARGET_TIMEOUT_MS = 5000

const TargetBody = z.object({ root: z.string().min(1) })

/** Another running board as a browser tab lists it. */
export interface OtherBoard {
  url: string
  root: string
  /** The board's title, else the folder it belongs to, the one above any dot-named folder holding it. */
  name: string
  /** Where that folder sits, with the home folder as `~`. */
  folder: string
  port: number
  startedAt: string
  version: string
}

export interface ServersRouteOptions {
  /** Removes this server's records and closes it, absent where nothing owns the process. */
  shutdown?: () => void
  /** The environment the machine-wide folder resolves from. */
  env?: NodeJS.ProcessEnv
  /** Finds a board's live server, which a test replaces. */
  find?: FindLive
}

/**
 * Lists, opens, and stops other boards with each one's own address file token,
 * and closes this server on `POST /api/shutdown` for its bearer alone, never a cookie.
 */
export function serversRoutes(
  root: string,
  access: Access,
  {
    shutdown,
    env = process.env,
    find = findLiveServer,
  }: ServersRouteOptions = {},
): Hono {
  const app = new Hono()
  app.onError(answerRefusal)
  app.use('/api/servers/*', requireWriter(access))

  const others = async (): Promise<ServerEntry[]> =>
    (await listServers({ env, find })).filter((entry) => entry.root !== root)

  const home = env.HOME || homedir()
  // A POST, since a same-origin GET carries no Origin and the guard needs one.
  app.post('/api/servers/list', async (c) =>
    c.json({
      ok: true,
      data: {
        servers: await Promise.all(
          (await others()).map((entry) => otherBoard(entry, home)),
        ),
      },
    }),
  )

  app.post('/api/servers/open', async (c) => {
    const target = await liveTarget(c)
    if (target instanceof Response) return target
    const minted = await postTarget(target, '/api/access/ticket')
    const url = (minted as { data?: { url?: unknown } } | null)?.data?.url
    if (typeof url !== 'string') return gone(c, target.root)
    return c.json({ ok: true, data: { root: target.root, url } })
  })

  app.post('/api/servers/stop', async (c) => {
    const target = await liveTarget(c)
    if (target instanceof Response) return target
    if ((await postTarget(target, '/api/shutdown')) === null) {
      return gone(c, target.root)
    }
    return c.json({ ok: true, data: { root: target.root, stopped: true } })
  })

  /** The listed board the body names, with its token, or the refusal to answer. */
  async function liveTarget(c: Context): Promise<AddressFile | Response> {
    const { root: wanted } = await parseBody(c.req.raw, TargetBody)
    const listed = (await others()).some((entry) => entry.root === wanted)
    const live = listed ? await find(wanted) : null
    return live ?? gone(c, wanted)
  }

  if (shutdown) {
    app.post('/api/shutdown', (c) => {
      if (!isWriter({ authorization: c.req.header('authorization') }, access)) {
        return c.json(
          {
            ok: false,
            error: {
              code: 'unauthorized',
              message: 'Stopping a server needs its address file token.',
            },
          },
          401,
        )
      }
      setTimeout(shutdown, SHUTDOWN_DELAY_MS)
      return c.json({ ok: true, data: { root, stopping: true } })
    })
  }

  return app
}

/** Posts to another board's bearer route, resolving its envelope, or null when it does not answer. */
export async function postTarget(
  target: AddressFile,
  path: string,
): Promise<unknown> {
  try {
    const response = await fetch(`${target.url}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${target.token}` },
      signal: AbortSignal.timeout(TARGET_TIMEOUT_MS),
    })
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

function gone(c: Context, root: string): Response {
  return c.json(
    {
      ok: false,
      error: {
        code: 'server-not-running',
        message: `No Frameboard server is running for ${root} any more.`,
        details: { root },
      },
    },
    404,
  )
}

/** How a board reads in a list: its title, else the folder it belongs to by name, and where that folder sits. */
export async function boardLabel(
  root: string,
  home: string,
): Promise<{ name: string; folder: string }> {
  const folder = boardFolder(root)
  return {
    name: (await boardTitle(root)) ?? (basename(folder) || folder),
    folder: tilde(folder, home),
  }
}

async function otherBoard(
  entry: ServerEntry,
  home: string,
): Promise<OtherBoard> {
  return {
    url: entry.url,
    root: entry.root,
    ...(await boardLabel(entry.root, home)),
    port: Number(new URL(entry.url).port),
    startedAt: entry.startedAt,
    version: entry.frameboard,
  }
}

/**
 * The folder above a dot-named folder ending the root or holding its last
 * folder, so `compass/.frameboard` and `frameboard/.canon/board` read as their
 * repositories, else the root itself, whatever dot-named folder sits higher.
 */
export function boardFolder(root: string): string {
  const parts = root.split(sep)
  const last = parts.length - 1
  const dotted = [last, last - 1].find(
    (index) => index > 1 && parts[index]?.startsWith('.'),
  )
  return dotted === undefined ? root : parts.slice(0, dotted).join(sep)
}

function tilde(path: string, home: string): string {
  return path === home || path.startsWith(`${home}${sep}`)
    ? `~${path.slice(home.length)}`
    : path
}
