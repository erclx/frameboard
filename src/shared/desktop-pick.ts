/** Which system picker the desktop app opens: a folder to open, or one for a new board. */
export type DesktopPickKind = 'open' | 'new'

/**
 * The token the desktop app appends to its windows' user agent, so a board
 * page knows it runs inside the app. A browser can send it too, so it gates a
 * convenience and never a permission.
 */
export const DESKTOP_AGENT_TOKEN = 'FrameboardDesktop/'

/**
 * The loopback path a board page inside the app navigates to so the app opens
 * its system picker. The server never serves it, and the app cancels the
 * navigation, so the page never learns what was picked.
 */
export function desktopPickPath(kind: DesktopPickKind): string {
  return `/_desktop/pick/${kind}`
}
