import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type Page } from '@playwright/test'

import type { ServerMessage } from '@/shared/live-messages'
import type { ListResult } from '@/shared/records/list'

import { wholeBoards } from '../../support/whole-boards'
import type { CaptureCase } from '../types'
import {
  agentChange,
  asWriter,
  AVATAR,
  boardsOnRail,
  both,
  browserSwept,
  chooseOnLoad,
  chosenTheme,
  focusOnLoad,
  hoverOnLoad,
  noAgentChanges,
  openOverlayOnLoad,
  pinnedClock,
  pressOnLoad,
  RAIL_BOARDS,
  readyWhen,
  ROW_FRAMES,
  seededChanges,
  SERVED_BOARD,
  STATE_ONLY,
} from './setup'

/**
 * Lists the tablet width on the `about` frame, so the board draws one linked
 * box beside it, and puts the layout back once the capture page closes so no
 * later case shows it.
 */
async function aboutAtTabletWidth(page: Page): Promise<void> {
  const path = join(SERVED_BOARD, 'webapp/home/layout.json')
  const original = readFileSync(path, 'utf8')
  const layout = JSON.parse(original)
  layout.frames.about.widths = [{ width: 834, height: 1194 }]
  writeFileSync(path, JSON.stringify(layout))
  page.once('close', () => writeFileSync(path, original))
}

/**
 * Holds the live socket open with no server behind it, so no board ever
 * arrives and the page stays on its loading shell.
 */
/** The rail rows a switch landing carries, the open board first. */
const SWITCH_ROWS = [
  {
    root: '/home/ada/basic',
    name: 'basic',
    folder: '~',
    running: true,
    self: true,
    missing: false,
  },
  {
    root: '/home/ada/compass',
    name: 'compass',
    folder: '~/repos',
    running: true,
    self: false,
    missing: false,
  },
  {
    root: '/home/ada/sketches',
    name: 'sketches',
    folder: '~/Desktop',
    running: false,
    self: false,
    missing: false,
  },
]

/** Stores the count of entries home drew on its last visit, before the page loads. */
function rememberedCount(count: number) {
  return async (page: Page): Promise<void> => {
    await page.addInitScript((stored) => {
      localStorage.setItem('frameboard.home.count', String(stored))
    }, count)
  }
}

async function neverConnects(page: Page): Promise<void> {
  await page.routeWebSocket('**/api/live', () => {})
}

/**
 * Clicks the loading view's held Shapes caret, then focuses it, so the capture
 * shows the inert trigger with its ring and no menu, marking the root once done.
 */
async function pressHeldCaret(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const press = () => {
      const caret = document.querySelector<HTMLElement>(
        '[aria-label="Shapes"][aria-disabled="true"]',
      )
      if (!caret) {
        requestAnimationFrame(press)
        return
      }
      caret.click()
      caret.focus()
      document.documentElement.dataset.heldPressed = ''
    }
    document.addEventListener('DOMContentLoaded', press)
  })
}

/**
 * Opens the menu of the full rail's row for `board` by a right click once the
 * list draws, as a developer acting on a board would.
 */
function railRowMenu(
  board: string,
  /** Rows Shift-clicked first, in order, so the menu opens on their selection. */
  shifted: readonly string[] = [],
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ board, shifted, frames }) => {
        let left = frames
        const find = (name: string) =>
          document.querySelector<HTMLElement>(
            `nav[aria-label="Boards"] li button[aria-label^="${name},"]`,
          )
        const run = () => {
          const row = find(board)
          // The loading view draws a rail of its own, whose menu goes with it.
          const loading = document.querySelector('main [data-placeholder]')
          if (loading || !row || row.getBoundingClientRect().width === 0) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error(`No rail row for ${board}`)
            return
          }
          for (const name of shifted) {
            find(name)?.dispatchEvent(
              new MouseEvent('click', { bubbles: true, shiftKey: true }),
            )
          }
          const box = row.getBoundingClientRect()
          row.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              button: 2,
              clientX: box.left + box.width * 0.6,
              clientY: box.top + box.height / 2,
            }),
          )
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { board, shifted, frames: ROW_FRAMES },
    )
  }
}

/**
 * Waits for writes, then opens the `webapp` card's menu by a right click on
 * its well, clear of the masked edited time, or its rename with F2.
 */
function onHomeCard(act: 'menu' | 'rename'): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ act, frames }) => {
        let left = frames
        const run = () => {
          const add = document.querySelector(
            'button[aria-label="New project"]:not([aria-disabled])',
          )
          const card = [
            ...document.querySelectorAll<HTMLAnchorElement>('main li a'),
          ].find((link) => link.textContent?.startsWith('webapp'))
          if (!add || !card) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error('The home view never granted writes')
            return
          }
          if (act === 'rename') {
            card.focus()
            card.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'F2', bubbles: true }),
            )
            return
          }
          const box = card.getBoundingClientRect()
          card.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              button: 2,
              clientX: box.left + box.width * 0.53,
              clientY: box.top + 30,
            }),
          )
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { act, frames: ROW_FRAMES },
    )
  }
}

/**
 * Waits for writes, then Shift-clicks the `marketing` and `webapp` cards into
 * a selection and opens the menu on `webapp` over it.
 */
async function menuOverBoth(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    let left = frames
    const link = (name: string) =>
      document.querySelector<HTMLElement>(
        `main [data-project-link][data-project="${name}"]`,
      )
    const run = () => {
      const add = document.querySelector(
        'button[aria-label="New project"]:not([aria-disabled])',
      )
      const from = link('marketing')
      const to = link('webapp')
      if (!add || !from || !to) {
        if (--left > 0) requestAnimationFrame(run)
        else console.error('The home view never granted writes')
        return
      }
      for (const each of [from, to]) {
        each.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            button: 0,
            shiftKey: true,
          }),
        )
      }
      const box = to.getBoundingClientRect()
      to.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: box.left + box.width * 0.53,
          clientY: box.top + 30,
        }),
      )
    }
    document.addEventListener('DOMContentLoaded', () =>
      requestAnimationFrame(run),
    )
  }, ROW_FRAMES)
}

/**
 * Waits for New project to light, then ticks `webapp`'s checkbox alone, so
 * `marketing` draws the empty box every project shows while one is selected.
 */
async function tickWebapp(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    let left = frames
    const run = () => {
      const add = document.querySelector(
        'button[aria-label="New project"]:not([aria-disabled])',
      )
      const box = document.querySelector<HTMLElement>(
        'main button[role="checkbox"][aria-label="Select webapp"]',
      )
      if (!add || !box) {
        if (--left > 0) requestAnimationFrame(run)
        else console.error('The home view never granted writes')
        return
      }
      box.click()
    }
    document.addEventListener('DOMContentLoaded', () =>
      requestAnimationFrame(run),
    )
  }, ROW_FRAMES)
}

/**
 * Waits for New project to light, then ticks the boxes named, a folder's by
 * its name, and opens the menu on the `menuOn` project's card over them.
 */
function tickBoxes(
  names: readonly string[],
  menuOn?: string,
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ names, menuOn, frames }) => {
        let left = frames
        const box = (name: string) =>
          document.querySelector<HTMLElement>(
            `main button[role="checkbox"][aria-label="Select ${name}"]`,
          )
        const run = () => {
          const add = document.querySelector(
            'button[aria-label="New project"]:not([aria-disabled])',
          )
          const boxes = names.map(box)
          if (!add || boxes.some((each) => !each)) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error(`No boxes for ${names.join(', ')}`)
            return
          }
          for (const each of boxes) each?.click()
          if (!menuOn) return
          const link = document.querySelector<HTMLElement>(
            `main [data-project-link][data-project="${menuOn}"]`,
          )
          if (!link) {
            console.error(`No card for ${menuOn}`)
            return
          }
          const at = link.getBoundingClientRect()
          link.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              button: 2,
              clientX: at.left + at.width * 0.53,
              clientY: at.top + 30,
            }),
          )
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { names, menuOn, frames: ROW_FRAMES },
    )
  }
}

/**
 * Waits for New project to light, then picks up the `marketing` card or row
 * and holds it over the `webapp` one, never dropped, until the target raises
 * its hint. Both are found by name, since the fixture's order can change.
 */
async function holdDragOverWebapp(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    let left = frames
    const item = (name: string) =>
      [...document.querySelectorAll<HTMLAnchorElement>('main li a')].find(
        (link) => link.textContent?.startsWith(name),
      )
    const dataTransfer = new DataTransfer()
    const on = (link: HTMLElement) => {
      const box = link.getBoundingClientRect()
      return {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        dataTransfer,
      }
    }
    const hold = (over: HTMLElement) => {
      over.dispatchEvent(new DragEvent('dragover', on(over)))
      if (document.querySelector('li[data-drop-over]')) return
      if (--left > 0) requestAnimationFrame(() => hold(over))
      else console.error('The webapp item never raised its drop hint')
    }
    const run = () => {
      const add = document.querySelector(
        'button[aria-label="New project"]:not([aria-disabled])',
      )
      const source = item('marketing')
      const target = item('webapp')
      if (!add || !source || !target) {
        if (--left > 0) requestAnimationFrame(run)
        else console.error('The home view never granted writes')
        return
      }
      source.dispatchEvent(new DragEvent('dragstart', on(source)))
      requestAnimationFrame(() => {
        target.dispatchEvent(new DragEvent('dragenter', on(target)))
        hold(target)
      })
    }
    document.addEventListener('DOMContentLoaded', () =>
      requestAnimationFrame(run),
    )
  }, ROW_FRAMES)
}

type ProjectRecord = ListResult['projects'][number]

/** A copy of `source` under `name`, every page and frame ref moved with it. */
function renamedProject(source: ProjectRecord, name: string): ProjectRecord {
  return {
    ...source,
    name,
    path: source.path.replace(/[^/]+$/, name),
    pages: source.pages.map((page) => ({
      ...page,
      ref: `${name}/${page.name}`,
      project: name,
      frames: page.frames.map((frame) => ({
        ...frame,
        ref: `${name}/${page.name}/${frame.name}`,
        project: name,
      })),
    })),
  }
}

/**
 * Files `webapp` and two copies in Client A by rewriting the socket's board
 * message, so the fixture keeps no folder. A copy's well draws boxes alone.
 */
function filedBoard({
  archived = false,
  empty = false,
}: {
  archived?: boolean
  /** Adds an empty Dev folder, newest of all. */
  empty?: boolean
} = {}): (page: Page) => Promise<void> {
  return async (page) => {
    await page.routeWebSocket('**/api/live', (socket) => {
      const server = socket.connectToServer()
      server.onMessage((message) => {
        const parsed = JSON.parse(String(message)) as ServerMessage
        if (parsed.type !== 'board') {
          socket.send(message)
          return
        }
        const webapp = parsed.data.projects.find(
          (project) => project.name === 'webapp',
        )
        if (!webapp) {
          socket.send(message)
          return
        }
        const filed = (project: ProjectRecord): ProjectRecord => ({
          ...project,
          group: 'Client A',
        })
        const projects = [
          ...parsed.data.projects.map((project) =>
            project.name === 'webapp' ? filed(project) : project,
          ),
          filed(renamedProject(webapp, 'client-app')),
          filed(renamedProject(webapp, 'client-email')),
          ...(archived
            ? [{ ...renamedProject(webapp, 'old-site'), archived: true }]
            : []),
        ]
        const folders = [
          { name: 'Client A', createdAt: '2026-01-01T00:00:00.000Z' },
          ...(empty
            ? [{ name: 'Dev', createdAt: '2026-01-15T11:48:00.000Z' }]
            : []),
        ]
        socket.send(
          JSON.stringify({
            ...parsed,
            data: { ...parsed.data, projects, folders },
          }),
        )
      })
      socket.onMessage((message) => server.send(wholeBoards(message)))
    })
  }
}

/** Sets a home view choice the browser keeps before the page loads. */
function homeStored(key: string, value: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ key, value }) => localStorage.setItem(key, value),
      { key, value },
    )
  }
}

/** Runs `pinnedClock` ahead of the case's own setup, so its edited lines need no mask. */
function withPinnedClock(captureCase: CaptureCase): CaptureCase {
  const { setup } = captureCase
  return {
    ...captureCase,
    setup: setup ? both(pinnedClock, setup) : pinnedClock,
  }
}

/** Clicks the named folder's card or row once home draws it. */
function openFolder(name: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ name, frames }) => {
        let left = frames
        const run = () => {
          const folder = [
            ...document.querySelectorAll<HTMLButtonElement>(
              'main button[data-project-link]',
            ),
          ].find((button) => button.textContent?.startsWith(name))
          if (folder) folder.click()
          else if (--left > 0) requestAnimationFrame(run)
          else console.error(`The ${name} folder never drew`)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { name, frames: ROW_FRAMES },
    )
  }
}

const openClientFolder = openFolder('Client A')

/** Opens the Client A folder, then its pen, so the panel header holds the open rename field. */
async function renameClientFolder(page: Page): Promise<void> {
  await openClientFolder(page)
  await page.addInitScript((frames) => {
    let left = frames
    const run = () => {
      const pen = document.querySelector<HTMLButtonElement>(
        '[role="dialog"] button[aria-label="Rename folder"]',
      )
      if (pen) pen.click()
      else if (--left > 0) requestAnimationFrame(run)
      else console.error('The folder pen never drew')
    }
    document.addEventListener('DOMContentLoaded', () =>
      requestAnimationFrame(run),
    )
  }, ROW_FRAMES)
}

/**
 * Opens the header's New menu once the tab may write, so its rows draw lit,
 * then picks `choose` from it when one is named.
 */
function newMenu(choose?: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ frames, choose }) => {
        let left = frames
        const pick = () => {
          const row = [
            ...document.querySelectorAll<HTMLElement>(
              '[role="menuitem"]:not([aria-disabled="true"])',
            ),
          ].find((item) => item.textContent?.trim() === choose)
          if (row) row.click()
          else if (--left > 0) requestAnimationFrame(pick)
          else console.error(`The New menu's ${choose} never lit`)
        }
        const open = () => {
          const lit = document.querySelector(
            'button[aria-label="New project"]:not([aria-disabled])',
          )
          const caret = document.querySelector<HTMLButtonElement>(
            'button[aria-label="More to add"]',
          )
          if (!lit || !caret) {
            if (--left > 0) requestAnimationFrame(open)
            else console.error('The New menu never lit')
            return
          }
          caret.click()
          if (choose) requestAnimationFrame(pick)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(open),
        )
      },
      { frames: ROW_FRAMES, choose },
    )
  }
}

/**
 * A card well whose capture has loaded, which the home case waits on beside
 * `CARD_UNCAPTURED`, since a box with its image still loading pulses grey.
 */
const CARD_CAPTURED = '[data-skeleton] rect[data-capture="drawn"]'

/** A frame in a card's well showing still grey, its frame having no capture. */
const CARD_UNCAPTURED = 'main li [data-skeleton] g:not(:has(image))'

/**
 * Deletes `webapp` from its card, answered in the browser so the served board
 * keeps the project.
 */
const projectDeleted = both(
  async (page) => {
    await page.route('**/api/project/delete', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { deleted: 'webapp' } }),
      }),
    )
  },
  focusOnLoad('main a[href^="/p/webapp"]', 'Backspace'),
)

/** The hint on the one home item a held project is over. */
const DROP_HINT = 'li[data-drop-over] > [role="status"]'

/**
 * The home bundle's focus and toast states. The delete is answered in the
 * browser, so the served board keeps its project.
 */
export const HOME_BUNDLE_CASES: CaptureCase[] = (['light', 'dark'] as const)
  .flatMap((theme): CaptureCase[] => [
    {
      section: 'unseen-next-tooltip',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: both(
        browserSwept,
        chosenTheme(theme),
        seededChanges([
          agentChange('webapp/home/about', 1),
          agentChange('webapp/home/hero', 2),
          agentChange('webapp/settings/profile', 3),
        ]),
        focusOnLoad('[data-change-toast] button[aria-label="Next"]'),
        readyWhen('[data-slot="tooltip-content"]'),
      ),
    },
    {
      section: 'home-folder-pen',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        openClientFolder,
        focusOnLoad('[role="dialog"] button[aria-label="Rename folder"]'),
        readyWhen(
          '[role="dialog"] button[aria-label="Rename folder"]:focus-visible',
        ),
      ),
    },
    {
      section: 'home-selected-folder-menu',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        tickBoxes(['Client A', 'marketing'], 'marketing'),
        readyWhen('[data-slot="context-menu-content"]'),
      ),
    },
    {
      section: 'home-selected-folder-list',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        homeStored('frameboard.home.layout', 'list'),
        tickBoxes(['Client A']),
        readyWhen('main [data-selected][data-folder]'),
      ),
    },
    {
      section: 'home-folder-card-ring',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        openClientFolder,
        focusOnLoad('[role="dialog"] a[href^="/p/"]'),
        readyWhen('[role="dialog"] a[href^="/p/"]:focus-visible'),
      ),
    },
    {
      section: 'home-folder-opened',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        openClientFolder,
        readyWhen('[role="dialog"] li:first-child a[data-project-link]:focus'),
      ),
    },
    {
      section: 'home-folder-arrow',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        openClientFolder,
        focusOnLoad('[role="dialog"] a[data-project-link]', 'ArrowRight', true),
        readyWhen(
          '[role="dialog"] li:nth-child(2) a[data-project-link]:focus-visible',
        ),
      ),
    },
    {
      section: 'home-folder-rename',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        renameClientFolder,
        readyWhen('[role="dialog"] input[aria-label="Rename folder Client A"]'),
      ),
    },
    {
      section: 'switch-project-folders',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        filedBoard(),
        pressOnLoad('^Project menu$'),
        chooseOnLoad('^Switch project$'),
        chooseOnLoad('^Client A'),
        readyWhen('[role="menuitem"][aria-current="true"]'),
      ),
    },
    {
      section: 'home-deleted-toast',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        projectDeleted,
        readyWhen('[data-slot="toast"]:not([data-starting-style])'),
      ),
    },
    {
      // The pointer on a toast with an action, so its close button draws.
      section: 'home-deleted-toast-hover',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        projectDeleted,
        hoverOnLoad('[data-slot="toast"]:not([data-starting-style])'),
        readyWhen('[data-slot="toast"]:not([data-starting-style]):hover'),
      ),
    },
    {
      section: 'home-pinned',
      theme,
      route: '/',
      evidence: true,
      setup: both(
        chosenTheme(theme),
        homeStored('frameboard.home.pins', JSON.stringify(['webapp'])),
        readyWhen('[data-pin-label]'),
      ),
    },
    {
      section: 'home-card-corner',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        homeStored('frameboard.home.pins', JSON.stringify(['webapp'])),
        focusOnLoad('main a[href^="/p/webapp"]'),
        readyWhen('main a[href^="/p/webapp"]:focus-visible'),
      ),
    },
    {
      section: 'home-folder-focus',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        focusOnLoad('main button[data-project-link]'),
        readyWhen('main button[data-project-link]:focus-visible'),
      ),
    },
    {
      section: 'home-folder-more-focus',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        focusOnLoad('main button[aria-label^="Folder actions"]'),
        readyWhen('main button[aria-label^="Folder actions"]:focus-visible'),
      ),
    },
    {
      section: 'home-folder-more-menu',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        focusOnLoad('main button[aria-label^="Folder actions"]', 'ArrowDown'),
        readyWhen('[data-slot="dropdown-menu-content"]'),
      ),
    },
    {
      section: 'home-folder-card-rename',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        asWriter,
        filedBoard(),
        focusOnLoad('main button[data-project-link]', 'F2'),
        readyWhen('main input[aria-label="Rename folder Client A"]'),
      ),
    },
    {
      section: 'home-pinned-list',
      theme,
      route: '/',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme(theme),
        homeStored('frameboard.home.pins', JSON.stringify(['webapp'])),
        homeStored('frameboard.home.layout', 'list'),
        readyWhen('[data-pin-label]'),
      ),
    },
  ])
  .map((captureCase) =>
    captureCase.route === '/' ? withPinnedClock(captureCase) : captureCase,
  )

/** The home view and the loading shells, in both themes, then the home bundle. */
/** The rail collapsed to its strip, the second `Boards` nav, which the full rail hides behind. */
const STRIP = 'nav[aria-label="Boards"] ~ nav[aria-label="Boards"]'

/** Opens home with the rail collapsed to its strip, as a viewer who collapsed it last visit would. */
async function railCollapsed(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('frameboard.home.rail', 'strip')
  })
}

/**
 * Answers Open folder's browse with a Documents folder holding other files,
 * so the dialog asks a board folder name and shows no real machine's folders.
 */
async function documentsBrowsed(page: Page): Promise<void> {
  const folder = (name: string, board = false) => ({
    name,
    path: `/home/ada/Documents/${name}`,
    board,
  })
  await page.route('**/api/boards/browse', (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: {
          path: '/home/ada/Documents',
          parent: '/home/ada',
          home: '/home/ada',
          board: null,
          populated: true,
          folders: [
            folder('Client work'),
            folder('Invoices'),
            folder('Moodboards', true),
            folder('Photos'),
            folder('Taxes 2025'),
          ],
          truncated: false,
        },
      },
    }),
  )
}

export function homeCases(): CaptureCase[] {
  return [
    // A switch carried dark onto a board whose own choice reads light.
    {
      section: 'home-theme-carried',
      theme: 'dark',
      route: '/?theme=dark',
      evidence: true,
      excludeViewports: STATE_ONLY,
      setup: both(
        chosenTheme('light'),
        readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
      ),
    },
    ...(['light', 'dark'] as const).flatMap((theme): CaptureCase[] => [
      {
        section: 'home',
        theme,
        route: '/',
        evidence: true,
        setup: both(
          chosenTheme(theme),
          readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-rail',
        theme,
        route: '/',
        evidence: true,
        setup: both(
          chosenTheme(theme),
          asWriter,
          readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-rail-strip',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          railCollapsed,
          asWriter,
          readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-rail-tooltip',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          railCollapsed,
          asWriter,
          hoverOnLoad(`${STRIP} li:nth-child(3) button`),
          readyWhen('[data-slot="tooltip-content"]'),
        ),
      },
      {
        section: 'home-rail-row-tooltip',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          hoverOnLoad('nav[aria-label="Boards"] li:nth-child(2) > button'),
          readyWhen('[data-slot="tooltip-content"]'),
        ),
      },
      {
        section: 'home-rail-one',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          boardsOnRail(RAIL_BOARDS.slice(0, 1)),
          readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-rail-row-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          pressOnLoad('More for Portfolio'),
          readyWhen('[data-slot="dropdown-menu-content"]'),
        ),
      },
      {
        section: 'home-rail-row-context-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          railRowMenu('client-site'),
          readyWhen('[data-slot="context-menu-content"]'),
        ),
      },
      {
        section: 'home-rail-self-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          railRowMenu('studio'),
          readyWhen('[data-slot="context-menu-content"]'),
        ),
      },
      {
        section: 'home-rail-rename',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          focusOnLoad(
            ':has(> div > main li:not([data-placeholder])) > nav[aria-label="Boards"] button[aria-current="true"]',
            'F2',
          ),
          readyWhen('nav input[aria-label="Rename studio"]'),
        ),
      },
      {
        section: 'home-rail-missing-hover',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          hoverOnLoad(
            'nav[aria-label="Boards"] li > button[aria-label^="sketches,"]',
          ),
          readyWhen('[data-slot="tooltip-content"]'),
        ),
      },
      {
        section: 'home-rail-missing-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          railRowMenu('sketches'),
          readyWhen('[data-slot="context-menu-content"]'),
        ),
      },
      {
        section: 'home-rail-selection-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          railRowMenu('sketches', ['Portfolio', 'sketches']),
          readyWhen('[data-slot="context-menu-content"]'),
        ),
      },
      {
        section: 'home-open-folder',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          documentsBrowsed,
          pressOnLoad('Open folder…'),
          readyWhen('[role="dialog"] input'),
        ),
      },
      {
        section: 'shortcuts-home',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
          openOverlayOnLoad('shortcuts', '', 'main li'),
        ),
      },
      {
        section: 'home-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          onHomeCard('menu'),
          readyWhen('[data-slot="context-menu-content"]', CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-selected',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          tickWebapp,
          readyWhen('main [data-selected]', CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-list-hover',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.layout', 'list'),
          hoverOnLoad('main a[data-project="webapp"]'),
          readyWhen('main a[data-project="webapp"]:hover'),
        ),
      },
      {
        section: 'home-selected-list',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.layout', 'list'),
          tickWebapp,
          readyWhen('main [data-selected]'),
        ),
      },
      {
        section: 'home-selected-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          menuOverBoth,
          readyWhen('[data-slot="context-menu-content"]', CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-rename',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          onHomeCard('rename'),
          readyWhen(
            'input[aria-label="Rename project webapp"]',
            CARD_UNCAPTURED,
          ),
        ),
      },
      {
        section: 'home-folders',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          filedBoard(),
          readyWhen('main button[data-project-link]'),
        ),
      },
      {
        section: 'home-folder-open',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          filedBoard(),
          openClientFolder,
          readyWhen('[role="dialog"] li a'),
        ),
      },
      {
        section: 'home-folders-list',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.layout', 'list'),
          filedBoard(),
          openClientFolder,
          readyWhen('ul[aria-label="Client A"] li a'),
        ),
      },
      {
        section: 'home-folder-list-hover',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.layout', 'list'),
          filedBoard(),
          hoverOnLoad('main button[data-folder]'),
          readyWhen('main button[data-folder]:hover'),
        ),
      },
      {
        section: 'home-folder-empty',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          filedBoard({ empty: true }),
          readyWhen('main button[data-folder="dev"]'),
        ),
      },
      {
        section: 'home-folder-empty-open',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          filedBoard({ empty: true }),
          openFolder('Dev'),
          readyWhen('[role="dialog"] button[aria-label^="Folder actions"]'),
        ),
      },
      {
        section: 'home-folder-empty-list',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.layout', 'list'),
          filedBoard({ empty: true }),
          readyWhen('main button[data-folder="dev"]'),
        ),
      },
      {
        section: 'home-drop-hint',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          holdDragOverWebapp,
          readyWhen(DROP_HINT, CARD_UNCAPTURED),
        ),
      },
      {
        section: 'home-drop-hint-list',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.layout', 'list'),
          // A mask paints above the hint, which sits over the row's date columns.
          holdDragOverWebapp,
          readyWhen(DROP_HINT),
        ),
      },
      {
        section: 'home-filter',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          homeStored('frameboard.home.filter', 'client'),
          filedBoard(),
          readyWhen('main li a[href*="client-app"]'),
        ),
      },
      {
        section: 'home-archived',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          filedBoard({ archived: true }),
          readyWhen('#home-archived'),
        ),
      },
      {
        section: 'home-new-menu',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          newMenu(),
          readyWhen('[role="menuitem"]:not([aria-disabled="true"])'),
        ),
      },
      {
        section: 'home-new-folder',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        setup: both(
          chosenTheme(theme),
          asWriter,
          newMenu('New folder'),
          readyWhen('[role="dialog"] input[type="checkbox"]'),
        ),
      },
      {
        section: 'home-new-project',
        theme,
        route: '/',
        evidence: true,
        excludeViewports: STATE_ONLY,
        sections: [
          { name: 'button', selector: 'button[aria-label="New project"]' },
        ],
        setup: both(
          chosenTheme(theme),
          asWriter,
          readyWhen(CARD_CAPTURED, CARD_UNCAPTURED),
        ),
      },
      {
        section: 'board',
        theme,
        route: '/p/webapp/home',
        evidence: true,
        mask: [AVATAR],
        setup: both(browserSwept, chosenTheme(theme)),
      },
      {
        section: 'home-loading',
        theme,
        route: '/',
        evidence: true,
        setup: both(
          chosenTheme(theme),
          neverConnects,
          readyWhen('main li[data-placeholder]'),
        ),
      },
      {
        // A switch landing, which draws the rail and its carried rows beside the placeholders.
        section: 'home-loading-switch',
        theme,
        route: `/?landing=home&boards=${encodeURIComponent(JSON.stringify(SWITCH_ROWS))}`,
        evidence: true,
        setup: both(
          chosenTheme(theme),
          neverConnects,
          readyWhen('nav[aria-label="Boards"] li'),
        ),
      },
      {
        // Seven entries remembered from the last visit, so seven placeholders pulse.
        section: 'home-loading-remembered',
        theme,
        route: '/',
        evidence: true,
        setup: both(
          chosenTheme(theme),
          rememberedCount(7),
          neverConnects,
          readyWhen('main li[data-placeholder]'),
        ),
      },
      {
        section: 'board-loading',
        theme,
        route: '/p/webapp/home',
        evidence: true,
        mask: [AVATAR],
        setup: both(
          chosenTheme(theme),
          neverConnects,
          readyWhen('main [data-placeholder]'),
        ),
      },
      {
        section: 'board-loading-held-menu',
        theme,
        route: '/p/webapp/home',
        evidence: true,
        excludeViewports: STATE_ONLY,
        mask: [AVATAR],
        setup: both(
          chosenTheme(theme),
          neverConnects,
          pressHeldCaret,
          readyWhen('[data-held-pressed]'),
        ),
      },
      {
        section: 'linked-widths',
        writes: 'board',
        theme,
        route: '/p/webapp/home',
        evidence: true,
        excludeViewports: STATE_ONLY,
        mask: [AVATAR],
        setup: both(
          aboutAtTabletWidth,
          noAgentChanges,
          browserSwept,
          chosenTheme(theme),
          readyWhen('[data-linked-width="834"] iframe'),
        ),
      },
    ]),
  ].map(withPinnedClock)
}
