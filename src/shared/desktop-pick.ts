/** Which system picker the desktop app opens: a folder to open, or one for a new board. */
export type DesktopPickKind = 'open' | 'new'

/**
 * The token the desktop app appends to its windows' user agent, so a board
 * page knows it runs inside the app. A browser can send it too, so it gates a
 * convenience and never a permission.
 */
export const DESKTOP_AGENT_TOKEN = 'FrameboardDesktop/'

/** Everything a board page inside the app can ask it for, each by its own reserved path. */
export const DESKTOP_REQUESTS = [
  'pick/open',
  'pick/new',
  'update/check',
  'update/restart',
  'updates/on',
  'updates/off',
  'capture-browser/install',
] as const

export type DesktopRequest = (typeof DESKTOP_REQUESTS)[number]

/**
 * The loopback path a board page inside the app navigates to as a request. The
 * server never serves it and the app cancels the navigation, so the page
 * learns no picked path, and hears the rest as a `DesktopMessage`.
 */
export function desktopPath(request: DesktopRequest): string {
  return `/_desktop/${request}`
}

/**
 * How this copy of the app learns of a new release. `auto` downloads and
 * installs it, `link` points at the release page, and `off` does neither.
 */
export type UpdateMode = 'auto' | 'link' | 'off'

/** What the app last learned about its version, a failed check leaving it as it was. */
export type KnownUpdate =
  | { status: 'current' }
  | { status: 'downloading'; version: string }
  | { status: 'ready'; version: string }
  | { status: 'available'; version: string; url: string }

export interface UpdateState {
  mode: UpdateMode
  /** The automatic updates choice, which turns off a copy's own checks as well as its downloads. */
  automatic: boolean
  /** Null until a check answers. */
  known: KnownUpdate | null
  checking: boolean
  /** The last check got no answer. */
  failed: boolean
  /** When a check last got an answer, as an ISO time. */
  checkedAt: string | null
}

/** Whether the browser that draws home's project pictures is on this machine. */
export type CaptureBrowserState = 'installed' | 'missing' | 'installing'

/** What the app tells a board page about itself. */
export interface DesktopState {
  version: string
  update: UpdateState
  captureBrowser: CaptureBrowserState
}

/** The window event the app raises in a board page, carrying a `DesktopMessage`. */
export const DESKTOP_EVENT = 'frameboard:desktop'

export type DesktopMessage =
  | { type: 'state'; state: DesktopState }
  | {
      type: 'open'
      sheet: 'settings' | 'shortcuts'
      /** Opened by the menu item's key, which a frame holding focus keeps. */
      byKey: boolean
    }
