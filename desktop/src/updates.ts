import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * How this copy learns of a new release. `auto` downloads and installs it,
 * `link` points at the release page, and `off` does neither.
 */
export type UpdateMode = 'auto' | 'link' | 'off'

/**
 * Windows NSIS and the AppImage update themselves. macOS updates only a
 * signed app, and a deb update asks for a password, so both link instead.
 */
export function updateMode(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
): UpdateMode {
  if (env.FRAMEBOARD_UPDATES === 'off') return 'off'
  if (platform === 'win32') return 'auto'
  if (platform === 'linux' && env.APPIMAGE) return 'auto'
  return 'link'
}

/** What the menu and the notification offer for a newer version. */
export type UpdateOffer =
  | { action: 'restart'; version: string }
  | { action: 'download'; version: string; url: string }

/**
 * True the first time a version is noticed, keeping it on disk so a relaunch
 * stays quiet. An unreadable file notices again, which costs one notification.
 */
export async function firstNotice(
  version: string,
  noticePath: string,
): Promise<boolean> {
  if ((await readNoticed(noticePath)) === version) return false
  try {
    await mkdir(dirname(noticePath), { recursive: true })
    await writeFile(noticePath, `${JSON.stringify({ version })}\n`)
  } catch {
    // An unwritable profile repeats the notice on the next check.
  }
  return true
}

async function readNoticed(path: string): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      typeof parsed.version === 'string'
    ) {
      return parsed.version
    }
  } catch {
    // A missing or corrupt file reads as nothing noticed.
  }
  return null
}

/** The part of electron-updater's updater this module drives. */
export interface UpdateSource {
  on(
    event: 'update-downloaded',
    listener: (info: { version: string }) => void,
  ): UpdateSource
  on(event: 'error', listener: (error: Error) => void): UpdateSource
  checkForUpdates(): Promise<unknown>
}

export interface WatchOptions {
  updater: UpdateSource
  /** Called with the version once its download finishes. */
  onReady: (version: string) => void
  everyMs: number
}

/**
 * Checks at once and on every interval, downloading in the background. A failed
 * check or an updater error reads as no news, since the release's metadata
 * lands minutes after the release itself and the next check retries.
 */
export function watchUpdates({
  updater,
  onReady,
  everyMs,
}: WatchOptions): void {
  updater.on('update-downloaded', (info) => onReady(info.version))
  updater.on('error', () => {})
  const check = () => {
    updater.checkForUpdates().catch(() => {})
  }
  check()
  setInterval(check, everyMs).unref()
}
