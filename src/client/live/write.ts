import { liveStore } from './store'

/** A write the server answered with an error envelope, carrying its code and details. */
export class BoardWriteError extends Error {
  readonly code: string
  /** What the refusal names, such as the held frame and its `expiresAt` for `frame-claimed`. */
  readonly details: Readonly<Record<string, unknown>>

  constructor(
    code: string,
    message: string,
    details: Readonly<Record<string, unknown>> = {},
  ) {
    super(message)
    this.name = 'BoardWriteError'
    this.code = code
    this.details = details
  }
}

type Envelope<T> =
  | { ok: true; data: T }
  | {
      ok: false
      error: {
        code: string
        message: string
        details?: Record<string, unknown>
      }
    }

/** The calls no undo takes back, the undo and redo calls among them. */
const UNRECORDED = [
  /^\/api\/(undo|redo|selection|author|clipboard\/copy|frames\/clipboard)$/,
  /^\/api\/(notes|claims|access|preview|servers|boards)(\/|$)/,
  /^\/api\/projects\/[^/]+\/(assets|sourcing\/(save|models\/save|generate))$/,
]

/** The writes sent and not yet answered that an undo could take back. */
const out = new Set<Promise<unknown>>()
/** Each frame edit from its press to its turn's end, which can read the frame before and after its write. */
const turns = new Set<{ frame: string; ended: Promise<unknown> }>()
let refused = 0

/** An edit held on another session's claim has sent nothing, so no undo waits on it. */
function isClaimed(frame: string): boolean {
  return frame in liveStore.getState().claims
}

function pending(): Promise<unknown>[] {
  const running = [...turns].filter(({ frame }) => !isClaimed(frame))
  return [...out, ...running.map(({ ended }) => ended)]
}

/** Resolves once all of `work` ended, or sooner on a claims message, which can free the wait of a turn. */
function endedOrClaimed(work: Promise<unknown>[]): Promise<void> {
  return new Promise((resolve) => {
    const stop = liveStore.subscribe((state, previous) => {
      if (state.claims !== previous.claims) finish()
    })
    const finish = () => {
      stop()
      resolve()
    }
    void Promise.allSettled(work).then(finish)
  })
}

/**
 * Resolves once no write is out or in its turn, answering whether every one
 * that ended meanwhile landed. An undo waits on it, since a write records its
 * step last and a sooner press would take the step under it.
 */
export async function writesLanded(): Promise<boolean> {
  const before = refused
  for (let work = pending(); work.length > 0; work = pending()) {
    await endedOrClaimed(work)
    // Lets a write queued behind the one that landed go out first.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return refused === before
}

/** Holds an undo for a frame edit's whole turn, one answering null having written nothing. */
export function trackTurn(frame: string, ended: Promise<object | null>): void {
  const turn = { frame, ended }
  turns.add(turn)
  const end = (landed: object | null) => {
    turns.delete(turn)
    if (landed === null && !isClaimed(frame)) refused += 1
  }
  ended.then(end, () => end(null))
}

/**
 * The board's one write path, cookie-carrying and token-free, a 401 marking the
 * tab read-only, since its cookie no longer opens the server.
 */
export function writeBoard<T = unknown>(
  path: string,
  body: unknown,
  method = 'POST',
  send: typeof fetch = fetch,
): Promise<T> {
  const answer = sendWrite<T>(path, body, method, send)
  if (UNRECORDED.some((call) => call.test(path))) return answer
  out.add(answer)
  answer.then(
    () => out.delete(answer),
    () => {
      out.delete(answer)
      refused += 1
    },
  )
  return answer
}

async function sendWrite<T>(
  path: string,
  body: unknown,
  method: string,
  send: typeof fetch,
): Promise<T> {
  // A form goes as given, so the browser writes the multipart boundary itself.
  const response = await send(
    path,
    body instanceof FormData
      ? { method, body }
      : {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  )
  if (response.status === 401) liveStore.setState({ canWrite: false })
  const envelope = (await response
    .json()
    .catch(() => null)) as Envelope<T> | null
  if (envelope === null) {
    throw new BoardWriteError(
      'internal',
      `The board answered ${response.status}.`,
    )
  }
  if (!envelope.ok) {
    throw new BoardWriteError(
      envelope.error.code,
      envelope.error.message,
      envelope.error.details,
    )
  }
  return envelope.data
}
