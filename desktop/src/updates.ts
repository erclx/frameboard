import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import type {
  KnownUpdate,
  UpdateMode,
  UpdateState,
} from '@/shared/desktop-pick'

import { releaseUrl } from './links'
import type { ReleaseAnswer } from './release-check'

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

/** What a newer version offers, null while there is nothing to take. */
export function offerOf(known: KnownUpdate | null): UpdateOffer | null {
  if (known?.status === 'ready')
    return { action: 'restart', version: known.version }
  if (known?.status === 'available')
    return { action: 'download', version: known.version, url: known.url }
  return null
}

/** The part of electron-updater's updater this module drives. */
export interface UpdateSource {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  on(
    event: 'update-downloaded',
    listener: (info: { version: string }) => void,
  ): UpdateSource
  on(event: 'error', listener: (error: Error) => void): UpdateSource
  checkForUpdates(): Promise<{
    isUpdateAvailable: boolean
    updateInfo: { version: string }
    downloadPromise?: Promise<unknown> | null
  } | null>
}

/** One look for a newer release, `known` null when the look learned nothing. */
interface Look {
  known: KnownUpdate | null
  checkedAt: string | null
  failed: boolean
}

/** Where a copy asks about releases, its own updater or GitHub's latest release. */
export interface ReleaseSource {
  look: (forced: boolean) => Promise<Look>
  /** Reports what a download came to, for a source that downloads. */
  watch?: (changed: (known: KnownUpdate) => void) => void
  setAutomatic?: (on: boolean) => void
}

const FAILED_LOOK: Look = { known: null, checkedAt: null, failed: true }

/**
 * Asks electron-updater, which downloads what it finds while automatic updates
 * are on. A failed download links the release, so a person can still take it.
 */
export function installSource(
  updater: UpdateSource,
  now: () => Date = () => new Date(),
): ReleaseSource {
  let changed: (known: KnownUpdate) => void = () => {}
  // The app installs on quit itself, since the updater decides that once, as a download ends.
  updater.autoInstallOnAppQuit = false
  // electron-updater throws an error event nobody listens for.
  updater.on('error', () => {})
  updater.on('update-downloaded', ({ version }) =>
    changed({ status: 'ready', version }),
  )
  return {
    async look() {
      const result = await updater.checkForUpdates().catch(() => null)
      if (!result) return FAILED_LOOK
      const checkedAt = now().toISOString()
      if (!result.isUpdateAvailable)
        return { known: { status: 'current' }, checkedAt, failed: false }
      const { version } = result.updateInfo
      const available: KnownUpdate = {
        status: 'available',
        version,
        url: releaseUrl(version),
      }
      result.downloadPromise?.catch(() => changed(available))
      return {
        known: result.downloadPromise
          ? { status: 'downloading', version }
          : available,
        checkedAt,
        failed: false,
      }
    },
    watch(listener) {
      changed = listener
    },
    setAutomatic(on) {
      updater.autoDownload = on
    },
  }
}

/** Asks GitHub for the latest release, for a copy that cannot install one. */
export function linkSource(
  check: (forced: boolean) => Promise<ReleaseAnswer>,
): ReleaseSource {
  return {
    async look(forced) {
      const { release, checkedAt, failed } = await check(forced)
      if (release)
        return {
          known: { status: 'available', ...release },
          checkedAt,
          failed,
        }
      return {
        known: checkedAt === null ? null : { status: 'current' },
        checkedAt,
        failed,
      }
    },
  }
}

export type UpdateAnswer = KnownUpdate | { status: 'failed' | 'off' }

export interface UpdatesOptions {
  mode: UpdateMode
  automatic: boolean
  source: ReleaseSource
  onChange: (state: UpdateState) => void
  /** Called once per offer, `asked` when a person's own check found it, so nothing tells them twice. */
  onOffer: (offer: UpdateOffer, found: { asked: boolean }) => void
}

export type Updates = ReturnType<typeof createUpdates>

/**
 * The one update state the menu, its dialogs, and the settings sheet read. A
 * check never runs beside another, and none runs once an update is downloaded.
 */
export function createUpdates({
  mode,
  automatic,
  source,
  onChange,
  onOffer,
}: UpdatesOptions) {
  let state: UpdateState = {
    mode,
    automatic,
    known: null,
    checking: false,
    failed: false,
    checkedAt: null,
  }
  let pending: Promise<UpdateAnswer> | null = null
  let asked = false
  let offered = ''

  const change = (next: Partial<UpdateState>) => {
    state = { ...state, ...next }
    onChange(state)
    const offer = offerOf(state.known)
    const name = offer ? `${offer.action} ${offer.version}` : ''
    if (!offer || name === offered) return
    offered = name
    onOffer(offer, { asked })
  }

  const ask = async (forced: boolean): Promise<UpdateAnswer> => {
    change({ checking: true })
    const look = await source.look(forced)
    // A cached download can finish before its own check answers.
    const known =
      state.known?.status === 'ready'
        ? state.known
        : (look.known ?? state.known)
    change({
      checking: false,
      failed: look.failed,
      known,
      checkedAt: look.checkedAt ?? state.checkedAt,
    })
    return look.failed || !known ? { status: 'failed' } : known
  }

  const check = (forced: boolean): Promise<UpdateAnswer> => {
    if (state.known?.status === 'ready') return Promise.resolve(state.known)
    pending ??= ask(forced).finally(() => {
      pending = null
      asked = false
    })
    return pending
  }

  source.setAutomatic?.(automatic)
  source.watch?.((known) => change({ known }))

  return {
    state: () => state,

    /** A person's own check, which always answers. */
    check(): Promise<UpdateAnswer> {
      if (mode === 'off') return Promise.resolve({ status: 'off' })
      asked = true
      return check(true)
    },

    setAutomatic(on: boolean): void {
      if (mode === 'off' || on === state.automatic) return
      source.setAutomatic?.(on)
      change({ automatic: on })
      // A check already out may have been told not to download, so ask once more after it.
      if (on) void Promise.resolve(pending).then(() => check(false))
    },

    /** Whether a plain quit installs, which the choice as it stands then decides. */
    installsOnQuit(): boolean {
      return state.automatic && state.known?.status === 'ready'
    },

    /** Checks at once and on every interval, while automatic updates are on. */
    start(everyMs: number): void {
      if (mode === 'off') return
      const run = () => {
        if (state.automatic) void check(false)
      }
      run()
      setInterval(run, everyMs).unref()
    },
  }
}
