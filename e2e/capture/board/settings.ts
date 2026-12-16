import { type Page } from '@playwright/test'

import {
  DESKTOP_EVENT,
  type DesktopState,
  type UpdateState,
} from '@/shared/desktop-pick'

import type { CaptureCase } from '../types'
import {
  AVATAR,
  openOverlayOnLoad,
  readyWhen,
  STATE_ONLY,
  themedFor,
} from './setup'

const SHEET = '[role="dialog"] h2'

/** The version row in a browser tab, which each release moves. */
const TAB_VERSION = '[role="dialog"] h3:first-of-type + div p:first-child'

/**
 * Says what the desktop app would once the page listens, its last check at
 * 09:12 the same day so the line reads alike in every zone.
 */
function inDesktopApp(
  update: Partial<UpdateState>,
  captureBrowser: DesktopState['captureBrowser'] = 'installed',
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ event, said, browser }) => {
        if (window !== window.top) return
        document.addEventListener('DOMContentLoaded', () => {
          const morning = new Date()
          morning.setHours(9, 12)
          const state = {
            version: '0.73.0',
            update: {
              mode: 'auto',
              automatic: true,
              known: { status: 'current' },
              checking: false,
              failed: false,
              checkedAt: morning.toISOString(),
              ...said,
            },
            captureBrowser: browser,
          }
          window.dispatchEvent(
            new CustomEvent(event, { detail: { type: 'state', state } }),
          )
        })
      },
      { event: DESKTOP_EVENT, said: update, browser: captureBrowser },
    )
  }
}

const RELEASE = {
  version: '0.74.0',
  url: 'https://github.com/erclx/frameboard/releases/tag/v0.74.0',
}

/** Each state of the app the sheet draws, over a copy that installs updates unless it says otherwise. */
const STATES: readonly [
  section: string,
  update: Partial<UpdateState>,
  captureBrowser?: DesktopState['captureBrowser'],
][] = [
  ['settings-current', {}],
  ['settings-checking', { checking: true }, 'installing'],
  ['settings-failed', { failed: true, automatic: false }, 'missing'],
  ['settings-ready', { known: { status: 'ready', version: RELEASE.version } }],
  [
    'settings-link',
    { mode: 'link', known: { status: 'available', ...RELEASE } },
  ],
  ['settings-off', { mode: 'off', known: null, checkedAt: null }],
]

export function settingsCases(theme: 'light' | 'dark'): CaptureCase[] {
  const themed = themedFor(theme)
  const sheet: Omit<CaptureCase, 'section' | 'setup'> = {
    theme,
    route: '/p/webapp/home',
    evidence: true,
    excludeViewports: STATE_ONLY,
    mask: [AVATAR],
  }
  const open = async (page: Page) => {
    await openOverlayOnLoad('settings')(page)
    await readyWhen(SHEET)(page)
  }
  return [
    {
      ...sheet,
      section: 'settings-tab',
      mask: [AVATAR, TAB_VERSION],
      setup: themed(open),
    },
    ...STATES.map(([section, update, captureBrowser]): CaptureCase => ({
      ...sheet,
      section,
      setup: themed(async (page) => {
        await inDesktopApp(update, captureBrowser)(page)
        await open(page)
      }),
    })),
  ]
}
