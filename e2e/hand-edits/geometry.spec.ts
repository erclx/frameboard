import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { frameLabel, liveCanvas } from '../support/canvas'
import { LIVE_PAGE } from '../support/frames'
import { undo } from '../support/history'

const MOBILE = '[data-frame="studio/home/mobile"]'
const CLI = resolve('dist/cli.js')
const run = promisify(execFile)

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('The element has no box on screen')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Opens the home page through a ticket and waits for the server to grant
 * this tab writes, which the inspector's fields show by enabling once the
 * unlocked hero is selected.
 */
async function openAsWriter(page: Page, server: BoardServer): Promise<void> {
  await page.goto(await server.ticketUrl())
  await page.goto(`${server.url}/p/studio/home`)
  const hero = await frameLabel(page.locator('[data-frame="studio/home/hero"]'))
  await page.mouse.click(hero.x, hero.y)
  await expect(page.getByRole('textbox', { name: 'X position' })).toBeEnabled()
}

async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
}

test.describe('frame geometry by hand', () => {
  let board: FixtureBoard
  let server: BoardServer

  const layout = () =>
    JSON.parse(
      readFileSync(join(board.root, 'studio/home/layout.json'), 'utf8'),
    ) as { frames: Record<string, Record<string, unknown>> }

  test.beforeEach(async () => {
    board = copyFixtureBoard('live')
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  test('a drag writes the layout once, on release', async ({ page }) => {
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    await expect(mobile).toBeVisible()
    const handle = await center(page.locator('[data-handle="ne"]'))
    await page.mouse.move(handle.x, handle.y)
    await expect(liveCanvas(page)).toHaveCSS('cursor', 'nesw-resize')
    const from = await frameLabel(mobile)

    await drag(page, from, { x: from.x + 120, y: from.y + 60 })
    const during = layout().frames.mobile
    await page.mouse.up()

    expect(during).toMatchObject({ x: 1520, y: 0 })
    await expect.poll(() => layout().frames.mobile?.x).not.toBe(1520)
    expect(layout().frames.mobile).toMatchObject({
      width: 390,
      height: 844,
    })
    await expect(mobile).toHaveAttribute('data-selected', 'true')
  })

  test('a marquee selects two frames and Alt+S aligns their bottoms', async ({
    page,
  }) => {
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    await expect(page.locator(MOBILE)).toBeVisible()
    const canvas = await liveCanvas(page).boundingBox()
    if (!canvas) throw new Error('The canvas has no box on screen')

    await drag(
      page,
      { x: canvas.x + 8, y: canvas.y + 8 },
      { x: canvas.x + canvas.width - 8, y: canvas.y + canvas.height - 120 },
    )
    await page.mouse.up()
    await expect(page.locator('[data-frame][data-selected]')).toHaveCount(2)
    await expect(page.getByRole('heading', { name: '2 frames' })).toBeVisible()
    await page.keyboard.press('Alt+KeyS')

    // The hero is 900 tall and the phone 844, so the phone drops by 56.
    await expect.poll(() => layout().frames.mobile?.y).toBe(56)
    expect(layout().frames.hero).toMatchObject({ y: 0 })
  })

  test('a drag on a linked width moves its frame', async ({ page }) => {
    const linked = layout()
    linked.frames.mobile = {
      ...linked.frames.mobile,
      widths: [{ width: 834, height: 1194 }],
    }
    writeFileSync(
      join(board.root, 'studio/home/layout.json'),
      JSON.stringify(linked),
    )
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const tablet = page.locator(
      '[data-linked-frame="studio/home/mobile"][data-linked-width="834"]',
    )
    await expect(tablet).toBeVisible()
    const from = await center(tablet)

    await drag(page, from, { x: from.x + 120, y: from.y + 60 })
    await page.mouse.up()

    await expect.poll(() => layout().frames.mobile?.x).toBeGreaterThan(1520)
    expect(layout().frames.mobile).toMatchObject({
      width: 390,
      widths: [{ width: 834, height: 1194 }],
    })
    await expect(page.locator(MOBILE)).toHaveAttribute('data-selected', 'true')
  })

  test('Scroll from the Height row, a rail drag scrolling its page, and back to Fixed', async ({
    page,
  }) => {
    writeFileSync(
      join(board.root, 'studio/home/mobile.html'),
      '<!doctype html><html><body style="margin:0"><div style="height:3000px">Tall</div></body></html>',
    )
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    const at = await frameLabel(mobile)
    await page.mouse.click(at.x, at.y)

    await page.getByRole('radio', { name: 'Scroll' }).click()
    await expect.poll(() => layout().frames.mobile?.scroll).toBe(true)

    const thumb = mobile.locator('[data-rail-thumb]')
    await expect(thumb).toBeVisible()
    const from = await center(thumb)
    await drag(page, from, { x: from.x, y: from.y + 60 })
    await page.mouse.up()
    const scrolled = () =>
      mobile
        .locator(`:scope > ${LIVE_PAGE}`)
        .contentFrame()
        .locator('html')
        .evaluate(() => window.scrollY)
    await expect.poll(scrolled).toBeGreaterThan(0)
    expect(layout().frames.mobile).toMatchObject({ x: 1520, y: 0 })

    await page.getByRole('radio', { name: 'Fixed' }).click()
    await expect.poll(() => layout().frames.mobile?.scroll).toBe(false)
  })

  test('an unselected scroll frame keeps its rail as the pointer crosses onto it', async ({
    page,
  }) => {
    writeFileSync(
      join(board.root, 'studio/home/mobile.html'),
      '<!doctype html><html><body style="margin:0"><div style="height:3000px">Tall</div></body></html>',
    )
    const scrolling = layout()
    scrolling.frames.mobile = { ...scrolling.frames.mobile, scroll: true }
    writeFileSync(
      join(board.root, 'studio/home/layout.json'),
      JSON.stringify(scrolling),
    )
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    await expect(mobile).not.toHaveAttribute('data-selected')
    const box = await mobile.boundingBox()
    if (!box) throw new Error('The frame has no box on screen')
    const y = box.y + box.height - 20
    await page.mouse.move(box.x + box.width - 10, y)
    const rail = mobile.locator(':scope > [data-rail]')
    await expect(rail).toBeVisible()

    await page.mouse.move(box.x + box.width + 4, y, { steps: 4 })
    const track = await rail.boundingBox()
    if (!track) throw new Error('The rail has no box on screen')
    await page.mouse.move(track.x + track.width / 2, y, { steps: 4 })
    await expect(rail).toBeVisible()
    await page.mouse.down()
    await page.mouse.up()

    await expect
      .poll(() =>
        mobile
          .locator(`:scope > ${LIVE_PAGE}`)
          .contentFrame()
          .locator('html')
          .evaluate(() => window.scrollY),
      )
      .toBeGreaterThan(0)
  })

  test('a locked frame selects and never moves', async ({ page }) => {
    const locked = layout()
    locked.frames.mobile = { ...locked.frames.mobile, locked: true }
    writeFileSync(
      join(board.root, 'studio/home/layout.json'),
      JSON.stringify(locked),
    )
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    await expect(mobile).toBeVisible()
    const before = await mobile.boundingBox()
    const from = await frameLabel(mobile)

    await drag(page, from, { x: from.x + 120, y: from.y + 60 })
    await page.mouse.up()

    await expect(mobile).toHaveAttribute('data-selected', 'true')
    // A later landing write bounds the wait, since a wrong move would arrive first.
    const hero = await frameLabel(
      page.locator('[data-frame="studio/home/hero"]'),
    )
    await page.mouse.click(hero.x, hero.y)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => layout().frames.hero?.x).toBe(1)

    expect(layout().frames.mobile).toEqual(locked.frames.mobile)
    expect(await mobile.boundingBox()).toEqual(before)
  })

  test('a frame named a foldable folds from the buttons under it, keeps its pose over a reload, and unfolds on undo', async ({
    page,
  }) => {
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    const bytes = readFileSync(join(board.root, 'studio/home/mobile.html'))
    const at = await frameLabel(mobile)
    await page.mouse.click(at.x, at.y)
    await page.getByRole('switch', { name: 'Show device' }).click()
    await page.getByRole('button', { name: 'Phone device' }).click()
    await page.getByRole('menuitemradio', { name: 'Foldable' }).click()
    await expect
      .poll(() => layout().frames.mobile)
      .toMatchObject({ foldable: true, pose: 'closed', width: 466 })
    const poses = page.getByRole('group', { name: 'Pose of mobile' })

    // Pressed through the hit layer, as a hand reaches the button.
    const open = await center(poses.getByRole('button', { name: 'Open' }))
    await page.mouse.click(open.x, open.y)

    await expect
      .poll(() => layout().frames.mobile)
      .toMatchObject({ pose: 'open', width: 890, height: 626 })
    await expect(
      mobile.locator('[data-bezel="foldable"] [data-bezel-fold="open"]'),
    ).toBeAttached()

    await page.reload()
    const reloaded = await frameLabel(mobile)
    await page.mouse.click(reloaded.x, reloaded.y)

    await expect(poses.getByRole('button', { name: 'Open' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await undo(page)

    await expect
      .poll(() => layout().frames.mobile)
      .toMatchObject({ pose: 'closed', width: 466, height: 678 })
    await expect(poses.getByRole('button', { name: 'Closed' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(readFileSync(join(board.root, 'studio/home/mobile.html'))).toEqual(
      bytes,
    )
  })

  test("an element picked in a phone frame is outlined on itself, under the phone's status bar", async ({
    page,
  }) => {
    const written = layout()
    written.frames.mobile = { ...written.frames.mobile, showDevice: true }
    writeFileSync(
      join(board.root, 'studio/home/layout.json'),
      JSON.stringify(written),
    )
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    const status = mobile.locator('[data-bezel-status]')
    const heading = page.frameLocator(`${MOBILE} ${LIVE_PAGE}`).locator('h1')
    await expect(heading).toBeVisible()
    const bar = await status.boundingBox()
    const shown = await heading.boundingBox()
    if (!bar || !shown) throw new Error('The phone frame has no box on screen')
    expect(shown.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1)

    await page.mouse.dblclick(
      shown.x + shown.width / 2,
      shown.y + shown.height / 2,
    )

    const outline = page.locator('[data-element-selection]')
    await expect(outline).toHaveCount(1)
    await expect
      .poll(async () => {
        const box = await outline.boundingBox()
        return box && [box.x, box.y, box.width, box.height].map(Math.round)
      })
      .toEqual([shown.x, shown.y, shown.width, shown.height].map(Math.round))
  })

  test.describe('an element by its handles', () => {
    const HERO_FILE = () => join(board.root, 'studio/home/hero.html')
    const readHero = () => readFileSync(HERO_FILE(), 'utf8')
    // Text alone inside resizes as text, taking the horizontal drag alone.
    const boxHtml = (text = '') =>
      `<div data-name="Box" style="position: absolute; left: 200px; top: 400px; width: 120px; height: 80px; background: #888">${text}</div>`

    /** Serves the hero holding a placed Box and selects it, answering its outline on screen. */
    async function selectBox(page: Page, text?: string) {
      writeFileSync(
        HERO_FILE(),
        readHero().replace(
          '<h1>Studio</h1>',
          `<h1>Studio</h1>\n    ${boxHtml(text)}`,
        ),
      )
      server = await serveBoard(board.root)
      await openAsWriter(page, server)
      const drawn = page
        .frameLocator(`[data-frame="studio/home/hero"] ${LIVE_PAGE}`)
        .locator('[data-name="Box"]')
      await expect(drawn).toBeVisible()
      const at = await center(drawn)
      await page.mouse.click(at.x, at.y)
      const outline = page.locator('[data-element-selection]')
      await expect(outline).toBeVisible()
      const box = await outline.boundingBox()
      if (!box) throw new Error('The Box draws no outline')
      return box
    }

    test('a corner dragged past its opposite flips it, and one undo puts it back', async ({
      page,
    }) => {
      const box = await selectBox(page)
      const before = readHero()

      await drag(
        page,
        { x: box.x + box.width, y: box.y + box.height },
        { x: box.x - 60, y: box.y - 40 },
      )
      await page.mouse.up()

      await expect
        .poll(readHero)
        .toMatch(/data-name="Box" style="[^"]*scale: -1 -1/)
      expect(readHero()).not.toMatch(/data-name="Box" style="[^"]*width: 1px/)
      await undo(page)
      await expect.poll(readHero).toBe(before)
    })

    test('a double-click on an edge hugs that axis alone and keeps the selection', async ({
      page,
    }) => {
      const box = await selectBox(page, 'Box')

      await page.mouse.dblclick(box.x + box.width, box.y + box.height / 2)

      await expect
        .poll(readHero)
        .not.toMatch(/data-name="Box" style="[^"]*width: 120px/)
      expect(readHero()).toMatch(/data-name="Box" style="[^"]*height: 80px/)
      await expect(page.locator('[data-element-selection]')).toBeVisible()
      await expect(page.locator('[data-element-editing]')).toHaveCount(0)
    })

    test('a drag from just outside a corner turns it, Shift snapping to 15 degrees', async ({
      page,
    }) => {
      const box = await selectBox(page)
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      const reach = { x: box.width / 2 + 12, y: box.height / 2 + 12 }

      await page.keyboard.down('Shift')
      // A quarter turn clockwise, from past the bottom right to past the bottom left.
      await drag(
        page,
        { x: middle.x + reach.x, y: middle.y + reach.y },
        { x: middle.x - reach.y, y: middle.y + reach.x },
      )
      await page.mouse.up()
      await page.keyboard.up('Shift')

      await expect
        .poll(readHero)
        .toMatch(/data-name="Box" style="[^"]*rotate: 90deg/)
      await expect(page.locator('[data-element-selection]')).toBeVisible()
    })

    test('Resize to fit hugs a frame on both axes in one step', async ({
      page,
    }) => {
      server = await serveBoard(board.root)
      await openAsWriter(page, server)

      await page.keyboard.press('ControlOrMeta+Alt+Shift+KeyR')

      await expect
        .poll(() => layout().frames.hero)
        .toMatchObject({ hugWidth: true, hugHeight: true })
      await undo(page)
      await expect.poll(() => layout().frames.hero?.hugWidth).toBeFalsy()
    })
  })

  test('Cmd+Z puts a dragged frame back at once', async ({ page }) => {
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const mobile = page.locator(MOBILE)
    const before = await mobile.boundingBox()
    const from = await frameLabel(mobile)
    await drag(page, from, { x: from.x + 120, y: from.y + 60 })
    await page.mouse.up()
    await expect.poll(() => layout().frames.mobile?.x).not.toBe(1520)
    await expect(
      page.getByRole('button', { name: 'Undo' }),
    ).not.toHaveAttribute('aria-disabled')

    await undo(page)

    await expect
      .poll(() => layout().frames.mobile)
      .toMatchObject({
        x: 1520,
        y: 0,
      })
    // The undone box draws well inside the 2 s a landed box would otherwise stay pending.
    await expect
      .poll(async () => (await mobile.boundingBox())?.x, { timeout: 1000 })
      .toBe(before?.x)
  })

  test("an agent's later move refuses the undo of a hand move", async ({
    page,
  }) => {
    server = await serveBoard(board.root)
    await openAsWriter(page, server)
    const from = await frameLabel(page.locator(MOBILE))
    await drag(page, from, { x: from.x + 120, y: from.y + 60 })
    await page.mouse.up()
    await expect.poll(() => layout().frames.mobile?.x).not.toBe(1520)

    await run('node', [
      CLI,
      'frame',
      'move',
      'studio/home/mobile',
      '--x',
      '3000',
      '--root',
      board.root,
    ])
    await expect(
      page.getByRole('button', { name: 'Undo' }),
    ).not.toHaveAttribute('aria-disabled')
    await undo(page)

    await expect(page.getByText('Undo skipped')).toBeVisible()
    expect(layout().frames.mobile).toMatchObject({ x: 3000 })
  })
})
