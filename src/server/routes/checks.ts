import { Hono } from 'hono'
import { z } from 'zod'

import type { BrowserRun, Finding } from '@/shared/records/check'

import { type Access, requireWriter } from '../access/guard'

/** What the route reads off the server's warm checker and its held findings. */
export interface BrowserChecks {
  /**
   * Queues every frame that changed, `refs` at the front, and takes in a write
   * to any of `refs` the watcher has not batched yet.
   */
  refresh: (refs: string[]) => Promise<void>
  /** Resolves once no check of `refs` is pending and no write to one waits out its grace. */
  settle: (refs: string[]) => Promise<void>
  /** Hears that the caller left before its answer on `refs`, as one past its own time limit does. */
  unheard: (refs: string[]) => void
  /** The browser findings held for each of `refs`. */
  rendered: (refs: string[]) => Record<string, Finding[]>
  /** The findings each of `refs` holds from its last agent write, which need no browser. */
  changed: (refs: string[]) => Record<string, Finding[]>
  /** `browser-not-found` while the checker could not launch a browser. */
  unavailable: () => 'browser-not-found' | null
}

const bodySchema = z.object({
  refs: z.array(z.string().min(1).max(1024)).max(100_000),
})

/**
 * `POST /api/checks`, which `check` calls for the browser findings a static run
 * cannot reach, answering once no recheck of the frames is pending.
 */
export function checkRoutes(access: Access, checks: BrowserChecks): Hono {
  const app = new Hono()
  app.use('/api/checks', requireWriter(access))

  app.post('/api/checks', async (c) => {
    const body = bodySchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) {
      return c.json(
        {
          ok: false,
          error: {
            code: 'usage',
            message: 'Send { "refs": [<frame-ref>, ...] }.',
          },
        },
        400,
      )
    }
    const { refs } = body.data
    const { signal } = c.req.raw
    signal.addEventListener('abort', () => checks.unheard(refs), { once: true })
    await checks.refresh(refs)
    await checks.settle(refs)
    const reason = checks.unavailable()
    const browser: BrowserRun =
      reason === null ? { ran: true } : { ran: false, reason }
    const findings = [
      ...Object.values(checks.changed(refs)).flat(),
      ...(reason === null ? Object.values(checks.rendered(refs)).flat() : []),
    ]
    return c.json({ ok: true, data: { findings, browser } })
  })

  return app
}
