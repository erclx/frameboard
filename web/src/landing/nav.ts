type Theme = 'light' | 'dark'

const STORAGE_KEY = 'theme'

/**
 * Wires every theme button on the page. `public/theme-init.js` sets a stored
 * choice as `data-theme` before first paint, else the system theme applies.
 * A click on any button switches and stores the theme and relabels them all.
 */
export function wireThemeButtons(
  buttons: readonly HTMLButtonElement[],
  root: HTMLElement = document.documentElement,
): void {
  const label = (): void => {
    const next = currentTheme(root) === 'dark' ? 'light' : 'dark'
    for (const button of buttons) {
      button.setAttribute('aria-label', `Switch to ${next} theme`)
    }
  }
  const toggle = (): void => {
    const next: Theme = currentTheme(root) === 'dark' ? 'light' : 'dark'
    root.setAttribute('data-theme', next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // A blocked store still switches this visit, it just is not kept.
    }
    syncThemedSources(root)
    label()
  }
  syncThemedSources(root)
  label()
  for (const button of buttons) button.addEventListener('click', toggle)
}

/** Calls back each time the theme on screen may have changed. */
export function onThemeChange(
  callback: () => void,
  root: HTMLElement = document.documentElement,
): void {
  new MutationObserver(callback).observe(root, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  matchMedia('(prefers-color-scheme: dark)').addEventListener(
    'change',
    callback,
  )
}

/** Fills the bar and draws its bottom line once the page has scrolled at all. */
export function wireBarLine(bar: HTMLElement): void {
  const edge = (): void => {
    bar.toggleAttribute('data-scrolled', window.scrollY > 0)
  }
  window.addEventListener('scroll', edge, { passive: true })
  edge()
}

/** The theme on screen, a stored choice beating the system's. */
export function currentTheme(
  root: HTMLElement = document.documentElement,
): Theme {
  const stored = storedTheme(root)
  if (stored) return stored
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function storedTheme(root: HTMLElement): Theme | undefined {
  const value = root.getAttribute('data-theme')
  return value === 'light' || value === 'dark' ? value : undefined
}

/**
 * Points each `data-dark-media` source at the stored theme, since a `<source>`
 * media query reads the system theme and never `data-theme`.
 */
function syncThemedSources(root: HTMLElement): void {
  const stored = storedTheme(root)
  for (const source of root.ownerDocument.querySelectorAll<HTMLSourceElement>(
    'source[data-dark-media]',
  )) {
    source.dataset.systemMedia ??= source.getAttribute('media') ?? ''
    const media =
      stored === 'dark'
        ? (source.dataset.darkMedia ?? '')
        : stored === 'light'
          ? 'not all'
          : source.dataset.systemMedia
    source.setAttribute('media', media)
  }
}
