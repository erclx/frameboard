import { Hono } from 'hono'

import { type Access, isWriter } from '../access/guard'

/** Long enough for the answer to leave before the server closes its connections. */
const SHUTDOWN_DELAY_MS = 50

export interface ServersRouteOptions {
  /** Removes this server's records and closes it, absent where nothing owns the process. */
  shutdown?: () => void
}

/**
 * `POST /api/shutdown`, closing this server for the address file's bearer
 * alone, so no browser tab reaches it with the board's cookie.
 */
export function serversRoutes(
  root: string,
  access: Access,
  { shutdown }: ServersRouteOptions = {},
): Hono {
  const app = new Hono()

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
