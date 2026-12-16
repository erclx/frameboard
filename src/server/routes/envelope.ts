import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { z } from 'zod'

import { type ErrorCode, FrameboardError } from '@/shared/errors'

/** The status each refusal of a structure or history write answers with. */
const STATUS: Partial<Record<ErrorCode, ContentfulStatusCode>> = {
  usage: 400,
  'invalid-name': 400,
  'project-required': 400,
  'project-not-found': 404,
  'page-not-found': 404,
  'group-not-found': 404,
  'frame-not-found': 404,
  'section-not-found': 404,
  'asset-not-found': 404,
  'name-taken': 409,
  'stale-layout': 409,
  'stale-address': 409,
  'invalid-utf8': 422,
  'frame-claimed': 409,
  'asset-held': 409,
  'asset-type-refused': 400,
  'undo-overtaken': 409,
  'nothing-to-undo': 409,
  'tokens-exist': 409,
  'stale-tokens': 409,
  'invalid-edit': 409,
  'frame-locked': 423,
  'layout-invalid': 422,
  'project-file-invalid': 422,
  'board-file-invalid': 422,
  'fit-unbounded': 422,
  'fit-scroll': 422,
  'claims-invalid': 422,
  'lock-timeout': 503,
  'browser-not-found': 503,
  'board-not-found': 404,
  'server-not-running': 404,
  'root-populated': 409,
  'invalid-component-name': 400,
  'component-not-found': 404,
  'component-exists': 409,
}

/**
 * Answers a refusal in the CLI's `{ ok, error }` envelope, for a route
 * module's `onError`. Anything else is a fault and goes on to Hono.
 */
export function answerRefusal(error: Error, c: Context): Response {
  if (!(error instanceof FrameboardError)) throw error
  return c.json(
    {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    },
    STATUS[error.code] ?? 500,
  )
}

/** The request's JSON body as the schema reads it, or `usage` naming what failed. */
export async function parseBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    throw new FrameboardError('usage', `The body ${parsed.error.message}`)
  }
  return parsed.data
}
