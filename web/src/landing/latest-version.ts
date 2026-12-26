const LATEST_RELEASE_URL =
  'https://api.github.com/repos/erclx/frameboard/releases/latest'

interface Options {
  /** Raises GitHub's limit past the 60 reads an hour one address gets without it. */
  readonly token?: string
  readonly timeoutMs?: number
  readonly request?: typeof fetch
}

/**
 * The version of the release marked latest, which the installer links serve, or
 * null when it cannot be read. A build never fails or hangs on this read.
 */
export async function latestVersion({
  token,
  timeoutMs = 5000,
  request = fetch,
}: Options = {}): Promise<string | null> {
  try {
    const response = await request(LATEST_RELEASE_URL, {
      headers: {
        accept: 'application/vnd.github+json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return null
    const release: unknown = await response.json()
    return versionOf(release)
  } catch {
    return null
  }
}

function versionOf(release: unknown): string | null {
  if (typeof release !== 'object' || release === null) return null
  if (!('tag_name' in release) || typeof release.tag_name !== 'string') {
    return null
  }
  return /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1] ?? null
}
