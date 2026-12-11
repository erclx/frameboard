import { frameUrl } from './board-urls'

export const THEMES = ['light', 'dark'] as const

export type Theme = (typeof THEMES)[number]

/** The query a frame is served with, which its injected script sets `data-theme` from. */
export const THEME_QUERY = 'theme'

/** The query naming a version an agent's write replaced, by its content hash. */
export const AT_QUERY = 'at'

/**
 * The attribute on every element the frame route injects. A reader counting
 * a live frame's elements skips the ones carrying it, so the live index
 * matches the file's.
 */
export const LOOK_MARKER = 'data-frameboard'

/**
 * The attribute on the injected style holding the SHA-256 hex of the bytes
 * the route served, so a live frame names the exact file an edit addresses.
 */
export const RENDERED_HASH = 'data-hash'

/**
 * What a Fill or Stroke `+` writes where the project names no color token: a
 * mid grey reading on a light and a dark frame alike, and a hex rather than
 * `currentcolor` so the row's opacity field stays live.
 */
export const TOKENLESS_COLOR = '#808080'

/** A theme or `system`, the choice a rail switch carries to the next board. */
export function isThemeChoice(value: unknown): value is Theme | 'system' {
  return value === 'system' || isTheme(value)
}

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark'
}

/**
 * Shows a frame's root in `theme`, using nothing outside its own body, since
 * the frame route embeds its source.
 */
export function setFrameTheme(root: HTMLElement, theme: Theme): void {
  root.setAttribute('data-theme', theme)
  root.style.colorScheme = theme
  root.classList.toggle('dark', theme === 'dark')
  root.classList.toggle('light', theme === 'light')
}

export function oppositeTheme(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark'
}

/**
 * Where a frame is served in one theme, with `version` naming the reload so
 * a changed file loads fresh, and `at` naming a version an agent's write
 * replaced by its content hash.
 */
export function frameThemeUrl(
  ref: string,
  theme: Theme,
  version?: number,
  at?: string,
): string {
  const query = new URLSearchParams({ [THEME_QUERY]: theme })
  if (version !== undefined) query.set('v', String(version))
  if (at !== undefined) query.set(AT_QUERY, at)
  return `${frameUrl(ref)}?${query}`
}
