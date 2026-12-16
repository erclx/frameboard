import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const LATEST_URL =
  'https://api.github.com/repos/erclx/frameboard/releases/latest'
const DAY_MS = 24 * 60 * 60 * 1000
const REQUEST_TIMEOUT_MS = 10_000

/** A release newer than the running app, which the menu links to. */
export interface NewRelease {
  version: string
  url: string
}

interface CheckState {
  checkedAt: string
  latest: NewRelease | null
}

export interface ReleaseAnswer {
  /** The newest release this check or the last one knew, null when the app runs it. */
  release: NewRelease | null
  /** When a request last got an answer, null before any did. */
  checkedAt: string | null
  failed: boolean
}

export interface ReleaseCheckOptions {
  /** The running app's version. */
  version: string
  /** Where the last check is kept, so the app asks at most once a day. */
  statePath: string
  /** Asks whatever the daily limit says, as a person's own check does. */
  forced?: boolean
  fetch?: typeof globalThis.fetch
  now?: Date
}

/**
 * The latest GitHub release when it is newer than the app, asked at most once
 * a day unless forced. It never downloads, and a failed request keeps what the
 * last one learned.
 */
export async function checkRelease({
  version,
  statePath,
  forced = false,
  fetch = globalThis.fetch,
  now = new Date(),
}: ReleaseCheckOptions): Promise<ReleaseAnswer> {
  const last = await readState(statePath)
  const known = {
    release: newerOf(last?.latest ?? null, version),
    checkedAt: last?.checkedAt ?? null,
  }
  if (!forced && last && now.getTime() - Date.parse(last.checkedAt) < DAY_MS) {
    return { ...known, failed: false }
  }
  const latest = await fetchLatest(fetch)
  if (latest === undefined) return { ...known, failed: true }
  const checkedAt = now.toISOString()
  await writeState(statePath, { checkedAt, latest })
  return { release: newerOf(latest, version), checkedAt, failed: false }
}

/** True when `candidate` is a later `major.minor.patch` than `current`, a leading `v` allowed. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parts(candidate)
  const b = parts(current)
  if (!a || !b) return false
  for (const [index, value] of a.entries()) {
    const other = b[index] ?? 0
    if (value !== other) return value > other
  }
  return false
}

function newerOf(
  release: NewRelease | null,
  version: string,
): NewRelease | null {
  return release && isNewer(release.version, version) ? release : null
}

/** The latest release, null when there is none, or undefined when the request failed. */
async function fetchLatest(
  fetch: typeof globalThis.fetch,
): Promise<NewRelease | null | undefined> {
  try {
    const response = await fetch(LATEST_URL, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'frameboard-desktop',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (response.status === 404) return null
    if (!response.ok) return undefined
    const body = (await response.json()) as {
      tag_name?: unknown
      html_url?: unknown
    }
    if (typeof body.tag_name !== 'string' || typeof body.html_url !== 'string')
      return undefined
    return { version: body.tag_name.replace(/^v/, ''), url: body.html_url }
  } catch {
    return undefined
  }
}

function parts(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())
  return match ? match.slice(1).map(Number) : null
}

async function readState(path: string): Promise<CheckState | null> {
  try {
    const state = JSON.parse(await readFile(path, 'utf8')) as CheckState
    return typeof state.checkedAt === 'string' ? state : null
  } catch {
    return null
  }
}

async function writeState(path: string, state: CheckState): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, `${JSON.stringify(state, null, 2)}\n`)
  } catch {
    // An unwritable state folder costs the daily limit, never the check.
  }
}
