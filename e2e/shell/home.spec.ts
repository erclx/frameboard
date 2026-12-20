import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test'
import { PNG } from 'pngjs'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { undoAtHome } from '../support/history'
import { openSheetAtDesktop } from '../support/shortcuts-sheet'

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>

/** The box of a shown element, raising rather than letting an overlap read false on nothing. */
async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error(`No box for ${locator}`)
  return box
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

test('home page loads', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/.+/)
})

test('reduced motion reaches the page', async ({ page }) => {
  await page.goto('/')
  const isReduced = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  expect(isReduced).toBe(true)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`the home shortcuts sheet in ${colorScheme}`, () => {
    test.use({ colorScheme })

    test('keeps every label and chip on one line in a wider first column', async ({
      page,
    }) => {
      await page.goto('/')

      const { first, second } = await openSheetAtDesktop(page)

      expect(first / second).toBeCloseTo(1.3, 1)
    })
  })
}

test.describe('projects by hand from the home view', () => {
  let board: FixtureBoard
  let server: BoardServer

  const at = (path: string) => join(board.root, path)

  test.beforeEach(async () => {
    board = copyFixtureBoard('live')
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  /** Opens home through a ticket and waits for New project to light, which needs write access. */
  async function openAsWriter(page: Page): Promise<void> {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/`)
    await expect(
      page.getByRole('button', { name: 'New project' }),
    ).not.toHaveAttribute('aria-disabled')
  }

  /** The card of `name` alone, never a copy whose name starts with it. */
  function card(page: Page, name: string) {
    return page.getByRole('link', { name: new RegExp(`^${name}(?![-\\w])`) })
  }

  async function runFromMenu(page: Page, name: string, item: string) {
    await card(page, name).click({ button: 'right' })
    await page.getByRole('menuitem', { name: item }).click()
  }

  test('creates, renames, duplicates, and deletes a project, and undo restores the delete', async ({
    page,
  }) => {
    const asset = readFileSync(at('studio/assets/dot.svg'))
    await openAsWriter(page)

    await page.getByRole('button', { name: 'New project' }).click()
    await expect(
      page.getByRole('textbox', { name: 'Rename project untitled' }),
    ).toBeFocused()
    await page.keyboard.type('brand')
    await page.keyboard.press('Enter')
    await expect(card(page, 'brand')).toBeVisible()
    expect(existsSync(at('untitled'))).toBe(false)

    await runFromMenu(page, 'studio', 'Duplicate')
    await expect(card(page, 'studio-2')).toBeVisible()
    expect(readFileSync(at('studio-2/assets/dot.svg'))).toEqual(asset)

    await runFromMenu(page, 'studio', 'Delete')
    await expect(card(page, 'studio')).toHaveCount(0)
    expect(existsSync(at('studio'))).toBe(false)
    const deleted = page
      .locator('[data-slot="toast"]')
      .filter({ hasText: 'Deleted studio' })

    await deleted.getByRole('button', { name: 'Undo' }).click()

    await expect(card(page, 'studio')).toBeVisible()
    await expect(deleted).toHaveCount(0)
    expect(readFileSync(at('studio/assets/dot.svg'))).toEqual(asset)
    await expect(page).toHaveURL(`${server.url}/`)
  })

  test('titles a new project with a space, moves its folder, and undo puts both back', async ({
    page,
  }) => {
    await openAsWriter(page)

    await page.getByRole('button', { name: 'New project' }).click()
    await expect(
      page.getByRole('textbox', { name: 'Rename project untitled' }),
    ).toBeFocused()
    await page.keyboard.type('Manual drive')
    await page.keyboard.press('Enter')
    await expect(card(page, 'Manual drive')).toBeVisible()
    expect(
      JSON.parse(readFileSync(at('manual-drive/project.json'), 'utf8')).title,
    ).toBe('Manual drive')

    await undoAtHome(page)

    await expect(card(page, 'untitled')).toBeVisible()
    expect(existsSync(at('manual-drive'))).toBe(false)
    expect(
      JSON.parse(readFileSync(at('untitled/project.json'), 'utf8')).title,
    ).toBeUndefined()
  })

  test('drags a card onto another to make a folder, and undo takes it apart', async ({
    page,
  }) => {
    mkdirSync(at('brand/home'), { recursive: true })
    writeFileSync(
      at('brand/project.json'),
      JSON.stringify({ version: 1, pages: ['home'] }),
    )
    const groupOf = (name: string) =>
      JSON.parse(readFileSync(at(`${name}/project.json`), 'utf8')).group
    await openAsWriter(page)

    await card(page, 'brand').dragTo(card(page, 'studio'))

    await expect(
      page.getByRole('textbox', { name: 'Rename folder Folder' }),
    ).toBeFocused()
    expect([groupOf('studio'), groupOf('brand')]).toEqual(['Folder', 'Folder'])
    await page.keyboard.press('Escape')
    await expect(
      page.getByRole('button', { name: /^Folder\s*2 projects/ }),
    ).toBeVisible()

    await undoAtHome(page)

    await expect(card(page, 'studio')).toBeVisible()
    await expect(card(page, 'brand')).toBeVisible()
    expect([groupOf('studio'), groupOf('brand')]).toEqual([
      undefined,
      undefined,
    ])
  })

  test('drags a row onto a filed row in an open list folder to file it there once', async ({
    page,
  }) => {
    writeFileSync(
      at('studio/project.json'),
      JSON.stringify({
        version: 1,
        pages: ['home', 'pricing'],
        group: 'Client',
      }),
    )
    mkdirSync(at('brand/home'), { recursive: true })
    writeFileSync(
      at('brand/project.json'),
      JSON.stringify({ version: 1, pages: ['home'] }),
    )
    const groupOf = (name: string) =>
      JSON.parse(readFileSync(at(`${name}/project.json`), 'utf8')).group
    await page.addInitScript(() =>
      localStorage.setItem('frameboard.home.layout', 'list'),
    )
    await openAsWriter(page)
    await page.getByRole('button', { name: /^Client/ }).click()
    const filings: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('/api/project/group')) {
        filings.push(request.postData() ?? '')
      }
    })

    await card(page, 'brand').dragTo(card(page, 'studio'))

    await expect.poll(() => groupOf('brand')).toBe('Client')
    await undoAtHome(page)
    await expect.poll(() => groupOf('brand')).toBeUndefined()
    expect(filings).toEqual([
      JSON.stringify({ refs: ['brand'], group: 'Client' }),
    ])
  })

  /** Adds a project in no folder, enough to drag or to drop on. */
  function addProject(name: string): void {
    mkdirSync(at(`${name}/home`), { recursive: true })
    writeFileSync(
      at(`${name}/project.json`),
      JSON.stringify({ version: 1, pages: ['home'] }),
    )
  }

  function overlaps(a: Box, b: Box): boolean {
    return (
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height
    )
  }

  /** The hint of the one item a held project is over. */
  function dropHint(page: Page) {
    return page.locator('li[data-drop-over] > [role="status"]')
  }

  /** Picks `source` up and holds it over `target`, never dropped, until the target says what a drop does. */
  async function holdOver(
    page: Page,
    source: Locator,
    target: Locator,
  ): Promise<void> {
    await source.hover()
    await page.mouse.down()
    await moveOver(page, target)
  }

  // Forced, since the drag library's honey pot under the pointer fails the hit check.
  async function moveOver(page: Page, target: Locator): Promise<void> {
    await target.hover({ force: true })
    await target.hover({ force: true })
    await expect(
      page.locator('li[data-drop-over]').filter({ has: target }),
    ).toBeVisible()
    await expect(dropHint(page)).toBeVisible()
  }

  test("keeps a target card's name and edited line clear of the drop hint", async ({
    page,
  }) => {
    addProject('brand')
    await openAsWriter(page)
    const target = card(page, 'studio')

    await holdOver(page, card(page, 'brand'), target)

    const hint = await boxOf(dropHint(page))
    const name = await boxOf(target.locator('[title="studio"]'))
    const edited = await boxOf(target.locator('[data-edited]'))
    expect(overlaps(hint, name)).toBe(false)
    expect(overlaps(hint, edited)).toBe(false)
  })

  test('keeps the drop hint for a long project name inside its card', async ({
    page,
  }) => {
    const long = 'a-project-name-long-enough-to-run-past-the-card-edge'
    addProject('brand')
    addProject(long)
    await openAsWriter(page)
    const target = card(page, long)

    await holdOver(page, card(page, 'brand'), target)

    const hint = await boxOf(dropHint(page))
    const box = await boxOf(target)
    expect(hint.x).toBeGreaterThanOrEqual(box.x)
    expect(hint.x + hint.width).toBeLessThanOrEqual(box.x + box.width)
  })

  test('keeps every list name clear of the drop hint, in and on an open folder', async ({
    page,
  }) => {
    writeFileSync(
      at('studio/project.json'),
      JSON.stringify({
        version: 1,
        pages: ['home', 'pricing'],
        group: 'Client',
      }),
    )
    addProject('brand')
    addProject('cover')
    await page.addInitScript(() =>
      localStorage.setItem('frameboard.home.layout', 'list'),
    )
    await openAsWriter(page)
    const folder = page.getByRole('button', { name: /^Client/ })
    await folder.click()
    const member = card(page, 'studio')
    const memberName = await boxOf(member.locator('[title="studio"]'))
    const folderBand = await boxOf(folder)

    await holdOver(page, card(page, 'brand'), card(page, 'cover'))
    const onRow = await boxOf(dropHint(page))
    const coverName = await boxOf(
      card(page, 'cover').locator('[title="cover"]'),
    )
    expect(overlaps(onRow, coverName)).toBe(false)

    await moveOver(page, folder)
    const onFolder = await boxOf(dropHint(page))
    expect(overlaps(onFolder, folderBand)).toBe(true)
    expect(overlaps(onFolder, memberName)).toBe(false)

    await moveOver(page, member)
    const onMember = await boxOf(dropHint(page))
    expect(overlaps(onMember, memberName)).toBe(false)
  })

  test("draws a list row's drop ring inside the row, where the list's clip cannot cut it", async ({
    page,
  }) => {
    addProject('brand')
    addProject('cover')
    await page.addInitScript(() =>
      localStorage.setItem('frameboard.home.layout', 'list'),
    )
    await openAsWriter(page)
    const target = card(page, 'cover')

    await holdOver(page, card(page, 'brand'), target)

    await expect(target).toHaveCSS('box-shadow', /inset/)
  })

  test("draws a card's frame capture and redraws it once the frame changes", async ({
    page,
  }) => {
    await page.goto(`${server.url}/`)
    const hero = card(page, 'studio').locator(
      '[data-skeleton] image[href*="ref=studio%2Fhome%2Fhero&"]',
    )
    // A capture renders on the server's browser after the first ask.
    await expect(hero).toHaveCount(1, { timeout: 15_000 })
    const first = (await hero.getAttribute('href')) ?? ''
    const served = await page.request.get(`${server.url}${first}`)
    expect([served.status(), served.headers()['content-type']]).toEqual([
      200,
      'image/png',
    ])

    writeFileSync(at('studio/home/hero.html'), '<h1>Changed</h1>')

    // The old capture goes stale at once, and the new one lands under a new stamp.
    await expect
      .poll(
        () =>
          hero.evaluateAll((images) =>
            images.map((image) => image.getAttribute('href')),
          ),
        { timeout: 15_000 },
      )
      .toEqual([expect.not.stringMatching(`^${escapeRegExp(first)}$`)])
  })
})

for (const deviceScaleFactor of [1.25, 1.5]) {
  test.describe(`a hovered folder tab at a ${deviceScaleFactor} display scale`, () => {
    // An odd width puts the grid's columns, and so the tabs, on fractional pixels.
    test.use({ deviceScaleFactor, viewport: { width: 1283, height: 1100 } })

    let board: FixtureBoard
    let server: BoardServer

    test.beforeEach(async () => {
      board = copyFixtureBoard('live')
      for (const count of [1, 2, 3, 4, 5, 6, 7, 8]) {
        mkdirSync(join(board.root, `p${count}/home`), { recursive: true })
        writeFileSync(
          join(board.root, `p${count}/project.json`),
          JSON.stringify({ version: 1, pages: ['home'], group: `F${count}` }),
        )
      }
      server = await serveBoard(board.root)
    })

    test.afterEach(async () => {
      await server.stop()
      board.cleanup()
    })

    test('leaves no ring under any tab for the scale to show through', async ({
      page,
    }) => {
      await page.goto(`${server.url}/`)
      const folders = page.getByRole('button', { name: /^F\d/ })
      await expect(folders).toHaveCount(8)

      const seams = await ringsUnderTabs(page, folders)

      expect(seams).toEqual([])
    })
  })
}

/**
 * Hovers each folder card with its tab hidden and names the ones whose ring
 * runs under the tab, read as a row off the page's fill in the band just
 * above the card's top edge, inside the tab's side lines.
 */
async function ringsUnderTabs(
  page: Page,
  folders: Locator,
): Promise<{ folder: number; rows: number[] }[]> {
  const seams: { folder: number; rows: number[] }[] = []
  for (const [index, folder] of (await folders.all()).entries()) {
    const tab = folder.locator('xpath=preceding-sibling::span[1]')
    await tab.evaluate((element: HTMLElement) => {
      element.style.visibility = 'hidden'
    })
    await folder.hover()
    const [tabBox, cardBox] = await Promise.all([
      tab.boundingBox(),
      folder.boundingBox(),
    ])
    if (!tabBox || !cardBox) throw new Error('A folder card drew no box.')
    const shot = PNG.sync.read(
      await page.screenshot({
        clip: {
          x: tabBox.x + 2,
          y: cardBox.y - 4,
          width: tabBox.width - 4,
          height: 3,
        },
        animations: 'disabled',
      }),
    )
    const rows = rowsOffFill(shot)
    if (rows.length > 0) seams.push({ folder: index, rows })
  }
  return seams
}

/** The rows holding a pixel off the fill the top left pixel reads, such as a ring showing through. */
function rowsOffFill(png: PNG): number[] {
  const fill = pixelAt(png, 0, 0)
  const rows = Array.from({ length: png.height }, (_, y) => y)
  return rows.filter((y) =>
    Array.from({ length: png.width }, (_, x) => pixelAt(png, x, y)).some(
      (pixel) => distance(pixel, fill) > 12,
    ),
  )
}

function pixelAt(png: PNG, x: number, y: number): [number, number, number] {
  const at = (y * png.width + x) * 4
  return [png.data[at] ?? 0, png.data[at + 1] ?? 0, png.data[at + 2] ?? 0]
}

function distance(a: readonly number[], b: readonly number[]): number {
  return Math.max(
    ...a.map((channel, index) => Math.abs(channel - (b[index] ?? 0))),
  )
}

test.describe('a board switch landing', () => {
  let board: FixtureBoard
  let server: BoardServer

  test.beforeEach(async () => {
    board = copyFixtureBoard('basic')
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  test('takes the carried strip, list layout, single keys, and rail rows before the rail reads its own', async ({
    page,
  }) => {
    // Held, so every row shown came from the link.
    await page.route('**/api/boards/list', () => {})
    const carried = {
      root: '/home/ada/elsewhere',
      name: 'elsewhere',
      folder: '~',
      running: true,
      self: false,
      missing: false,
    }
    const link = new URL(await server.ticketUrl())
    link.searchParams.set('landing', 'home')
    link.searchParams.set('rail', 'strip')
    link.searchParams.set('layout', 'list')
    link.searchParams.set('keys', 'off')
    link.searchParams.set('boards', JSON.stringify([carried]))

    await page.goto(link.toString())

    const strip = page.getByRole('navigation', { name: 'Boards' })
    await expect(
      strip.getByRole('button', { name: /^elsewhere,/ }),
    ).toBeVisible()
    await expect(page.getByText('Name', { exact: true })).toBeVisible()
    expect(
      await page.evaluate(() =>
        localStorage.getItem('frameboard.characterKeys'),
      ),
    ).toBe('off')
    expect(new URL(page.url()).search).toBe('')
  })
})

/** The most any box's edge or size changed between two reads, in pixels. */
function farthestMove(before: Box[], after: Box[]): number {
  return Math.max(
    ...before.flatMap((box, index) =>
      (['x', 'y', 'width', 'height'] as const).map((side) =>
        Math.abs(box[side] - (after[index]?.[side] ?? Infinity)),
      ),
    ),
  )
}

test.describe('the static home shell', () => {
  let board: FixtureBoard
  let server: BoardServer

  test.beforeEach(async () => {
    board = copyFixtureBoard('basic')
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  /** A landing on this board, through its own single-use link, carrying `params`. */
  async function landingLink(params: Record<string, string>): Promise<string> {
    const link = new URL(await server.ticketUrl())
    for (const [name, value] of Object.entries(params)) {
      link.searchParams.set(name, value)
    }
    return link.toString()
  }

  /** A fresh tab on `link` whose rail list read never answers, after `hold` holds back its part. */
  async function shoot(
    browser: Browser,
    link: string,
    hold: (page: Page) => Promise<void>,
    drawn: (page: Page) => Promise<void>,
  ): Promise<PNG> {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    await page.route('**/api/boards/list', () => {})
    await hold(page)
    await page.goto(link)
    await drawn(page)
    await page.evaluate(() => document.fonts.ready)
    const shot = PNG.sync.read(await page.screenshot())
    await context.close()
    return shot
  }

  /** The page with every script but the inline ones held back, so the static shell alone draws. */
  function staticShell(browser: Browser, link: string): Promise<PNG> {
    return shoot(
      browser,
      link,
      async (page) => {
        await page.route('**/assets/*.js', (route) => route.abort())
      },
      (page) => expect(page.locator('#root [data-shell-slots]')).toHaveCount(1),
    )
  }

  /** The page with its socket held shut, so React stays on the loading home it draws first. */
  function reactShell(browser: Browser, link: string): Promise<PNG> {
    return shoot(
      browser,
      link,
      (page) => page.routeWebSocket('**/api/live', () => {}),
      async (page) => {
        await expect(page.locator('#root [data-shell-slots]')).toHaveCount(0)
        await expect(page.locator('[data-placeholder]').first()).toBeVisible()
      },
    )
  }

  function differingPixels(first: PNG, second: PNG): number {
    let differing = 0
    for (let at = 0; at < first.data.length; at += 4) {
      if (first.data.readUInt32BE(at) !== second.data.readUInt32BE(at)) {
        differing += 1
      }
    }
    return differing
  }

  const boards = JSON.stringify([
    {
      root: '/home/ada/basic',
      name: 'basic',
      folder: '~/basic',
      running: true,
      self: true,
      missing: false,
    },
    {
      root: '/home/ada/elsewhere',
      name: 'elsewhere',
      folder: '~',
      running: false,
      self: false,
      missing: false,
    },
  ])

  const VARIANTS: [string, Record<string, string>][] = [
    ['the rail over the grid', { landing: 'home', boards }],
    ['the rail over the list', { landing: 'home', layout: 'list', boards }],
    ['the strip', { landing: 'home', rail: 'strip', boards }],
    ['a tab no switch landed, with no rail', {}],
  ]

  for (const [name, params] of VARIANTS) {
    test(`draws ${name} as React's first frame draws it`, async ({
      browser,
    }) => {
      const shell = await staticShell(browser, await landingLink(params))
      const react = await reactShell(browser, await landingLink(params))

      expect(differingPixels(shell, react)).toBe(0)
    })
  }

  test("holds home's header still when Geist lands over its fallback", async ({
    page,
  }) => {
    let land = () => {}
    const held = new Promise<void>((release) => {
      land = release
    })
    await page.route('**/*geist*.woff2', async (route) => {
      await held
      await route.continue()
    })
    // The shell alone, so nothing but the font can move a control.
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.goto(await landingLink({ landing: 'home', boards }), {
      waitUntil: 'commit',
    })
    const controls = [
      page.getByRole('searchbox'),
      page.getByRole('group', { name: 'Layout' }),
      page.getByRole('button', { name: 'New project' }),
    ]
    const geistLanded = () =>
      page.evaluate(() =>
        [...document.fonts].some(
          (face) =>
            face.family.includes('Geist Variable') && face.status === 'loaded',
        ),
      )
    const read = () => Promise.all(controls.map(boxOf))
    for (const control of controls) await expect(control).toBeVisible()
    const before = await read()
    expect(await geistLanded()).toBe(false)

    land()

    await expect.poll(geistLanded).toBe(true)
    const after = await read()
    expect(farthestMove(before, after)).toBeLessThanOrEqual(2.5)
  })
})
