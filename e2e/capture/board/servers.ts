import { type Page } from '@playwright/test'

import type { CaptureCase } from '../types'
import {
  asWriter,
  AVATAR,
  both,
  chooseOnLoad,
  openOverlayOnLoad,
  PRESS_FRAMES,
  pressOnLoad,
  readyWhen,
  STATE_ONLY,
  themedFor,
} from './setup'

/** The two stand-in boards the palette's running boards arm lists beside this one. */
const OTHER_BOARDS = [
  {
    url: 'http://127.0.0.1:4174',
    root: '/home/ada/repos/compass/.frameboard',
    name: 'compass',
    folder: '~/repos/compass',
    port: 4174,
    startedAt: '2026-11-30T10:00:00.000Z',
    version: '0.56.1',
  },
  {
    url: 'http://127.0.0.1:4175',
    root: '/home/ada/repos/canon/.frameboard',
    name: 'canon',
    folder: '~/repos/canon',
    port: 4175,
    startedAt: '2026-11-30T10:05:00.000Z',
    version: '0.56.1',
  },
]

/**
 * Answers the running boards list with `boards`, so the capture reads the
 * same on every machine rather than whatever else is served there.
 */
function runningBoards(
  boards: typeof OTHER_BOARDS,
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.route('**/api/servers/list', (route) =>
      route.fulfill({ json: { ok: true, data: { servers: boards } } }),
    )
  }
}

/** Selects the palette row whose cmdk value is `value` once the palette draws it. */
function selectRowOnLoad(value: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ target, frames }) => {
        let left = frames
        const select = () => {
          const row = document.querySelector<HTMLElement>(
            `[cmdk-item][data-value="${target}"]`,
          )
          if (row) row.click()
          else if (--left > 0) requestAnimationFrame(select)
          else console.error(`No palette row ${target} to select`)
        }
        document.addEventListener('DOMContentLoaded', select)
      },
      { target: value, frames: PRESS_FRAMES },
    )
  }
}

/** A board row in either running boards list, drawn once the list answers. */
const BOARD_ROW = '[cmdk-item][data-value^="board:"]'

export function serversCases(theme: 'light' | 'dark'): CaptureCase[] {
  const themed = themedFor(theme)
  const palette = (
    section: string,
    setup: (page: Page) => Promise<void>,
  ): CaptureCase => ({
    section,
    theme,
    route: '/p/webapp/home',
    evidence: true,
    excludeViewports: STATE_ONLY,
    mask: [AVATAR],
    setup: themed(setup),
  })
  return [
    // The root's two rows, each hinting how many other boards run.
    palette(
      'running-boards-root',
      both(
        asWriter,
        runningBoards(OTHER_BOARDS),
        openOverlayOnLoad('commands', 'running'),
        readyWhen(
          '[cmdk-item][data-value="action:boards.open"] .text-muted-foreground',
        ),
      ),
    ),
    palette(
      'running-boards-open',
      both(
        asWriter,
        runningBoards(OTHER_BOARDS),
        openOverlayOnLoad('commands'),
        selectRowOnLoad('action:boards.open'),
        readyWhen(BOARD_ROW),
      ),
    ),
    palette(
      'running-boards-stop',
      both(
        asWriter,
        runningBoards(OTHER_BOARDS),
        openOverlayOnLoad('commands'),
        selectRowOnLoad('action:boards.stop'),
        readyWhen(BOARD_ROW),
      ),
    ),
    palette(
      'running-boards-none',
      both(
        asWriter,
        runningBoards([]),
        openOverlayOnLoad('commands'),
        selectRowOnLoad('action:boards.open'),
        readyWhen('[data-slot="command-empty"]'),
      ),
    ),
    {
      section: 'running-boards-menu',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: themed(
        both(
          asWriter,
          runningBoards(OTHER_BOARDS),
          pressOnLoad('^Project menu$'),
          chooseOnLoad('^Running boards$'),
          readyWhen('[role="group"] > [role="menuitem"]:not([data-disabled])'),
        ),
      ),
    },
    {
      section: 'running-boards-menu-none',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: themed(
        both(
          asWriter,
          runningBoards([]),
          pressOnLoad('^Project menu$'),
          chooseOnLoad('^Running boards$'),
          readyWhen('[role="group"] > [role="menuitem"][data-disabled]'),
        ),
      ),
    },
  ]
}
