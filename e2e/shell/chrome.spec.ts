import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { liveCanvas, liveLayer } from '../support/canvas'
import { LIVE_PAGE } from '../support/frames'

const BOARD = '/p/webapp/home'

function leftPanel(page: Page) {
  return page.getByRole('complementary', { name: 'Pages and layers' })
}

/**
 * Answers -1 while the panel has no box, since a throw would end the
 * `expect.poll` around it at once rather than let it poll again.
 */
async function widthOf(page: Page): Promise<number> {
  const box = await leftPanel(page).boundingBox()
  return box ? Math.round(box.width) : -1
}

function nextFrame(page: Page): Promise<unknown> {
  return page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))
}

/**
 * A place on screen once two reads a frame apart agree, since the canvas
 * draws a load's fit and a zoom key's step in later frames.
 */
async function settled(
  page: Page,
  read: () => Promise<{ x: number; y: number }>,
): Promise<{ x: number; y: number }> {
  let place = await read()
  await expect
    .poll(
      async () => {
        const before = place
        await nextFrame(page)
        place = await read()
        return place.x === before.x && place.y === before.y
      },
      { timeout: 5_000 },
    )
    .toBe(true)
  return place
}

/**
 * Wheels down over the panel's middle until `last` stands at its foot, which
 * a short window leaves below the panel until then.
 */
async function wheelTo(
  page: Page,
  panel: Locator,
  last: Locator,
): Promise<void> {
  await expect(last).not.toBeInViewport({ ratio: 1 })
  const box = await panel.boundingBox()
  if (!box) throw new Error('The panel has no box to wheel over')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(async () => {
    await page.mouse.wheel(0, 400)
    await expect(last).toBeInViewport({ ratio: 1, timeout: 200 })
  }).toPass({ timeout: 10_000 })
}

/**
 * How far the panel and everything around it can scroll, 0 when only a body
 * inside it scrolls. Past 0 a wheel slides the panel off the canvas behind it.
 */
function slack(panel: Locator): Promise<number> {
  return panel.evaluate((element) => {
    let most = 0
    for (let box: Element | null = element; box; box = box.parentElement)
      most = Math.max(most, box.scrollHeight - box.clientHeight)
    return most
  })
}

async function edgeCenter(page: Page): Promise<[number, number]> {
  const separator = page.getByRole('separator', {
    name: 'Resize the left panel',
  })
  await expect(separator).toBeVisible()
  const edge = await separator.boundingBox()
  if (!edge) throw new Error('The left panel has no edge to drag')
  return [edge.x + edge.width / 2, edge.y + edge.height / 2]
}

/** Drags the left panel's edge sideways by `dx` pixels. */
async function dragEdge(page: Page, dx: number): Promise<void> {
  const [x, y] = await edgeCenter(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 8 })
  await page.mouse.up()
}

test.describe('the board shell', () => {
  test('keeps a resized panel width across a reload', async ({ page }) => {
    await page.goto(BOARD)
    await expect.poll(() => widthOf(page), { timeout: 5_000 }).toBe(240)

    await dragEdge(page, 80)
    await expect.poll(() => widthOf(page), { timeout: 5_000 }).toBe(320)
    await page.reload()

    await expect.poll(() => widthOf(page), { timeout: 5_000 }).toBe(320)
  })

  test('stops a panel at 400 and resets it on a double-click', async ({
    page,
  }) => {
    await page.goto(BOARD)
    await expect.poll(() => widthOf(page), { timeout: 5_000 }).toBe(240)

    await dragEdge(page, 400)
    await expect.poll(() => widthOf(page), { timeout: 5_000 }).toBe(400)
    await page.mouse.dblclick(...(await edgeCenter(page)))

    await expect.poll(() => widthOf(page), { timeout: 5_000 }).toBe(240)
  })

  test('keeps each frame where it was on screen as Hide UI hides and shows the panels', async ({
    page,
  }) => {
    await page.goto(BOARD)
    const frame = liveCanvas(page).locator('[data-frame]').first()
    await expect(frame).toBeVisible()
    const box = async () => {
      const { x, y } = (await frame.boundingBox()) ?? { x: NaN, y: NaN }
      return { x: Math.round(x), y: Math.round(y) }
    }
    const fitted = await settled(page, box)
    // Off 100 %, so a pan counted in board pixels would miss.
    await page.keyboard.press('ControlOrMeta+Equal')
    await expect.poll(box, { timeout: 5_000 }).not.toEqual(fitted)
    const shown = await settled(page, box)

    // Each press reads once, since a frame that jumps and returns is a fault.
    await page.keyboard.press('ControlOrMeta+Backslash')
    await expect(leftPanel(page)).toHaveCount(0)
    await nextFrame(page)
    expect(await box()).toEqual(shown)

    await page.keyboard.press('ControlOrMeta+Backslash')
    await expect(leftPanel(page)).toBeVisible()
    await nextFrame(page)
    expect(await box()).toEqual(shown)
  })

  test('opens with its UI hidden on a window under 1024 wide', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 800 })

    await page.goto(BOARD)

    await expect(
      page.getByRole('button', { name: 'Pages and layers' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Inspector' })).toBeVisible()
    await expect(page.getByRole('complementary')).toHaveCount(0)
  })
})

test.describe('a pinch off the canvas', () => {
  let board: FixtureBoard
  let server: BoardServer

  test.beforeEach(async ({ page }) => {
    board = copyFixtureBoard('basic')
    server = await serveBoard(board.root)
    // Runs ahead of the board's own listeners and reads the wheel once they all ran.
    await page.addInitScript(() => {
      window.addEventListener(
        'wheel',
        (event) =>
          setTimeout(() => {
            document.documentElement.dataset.wheelCancelled = String(
              event.defaultPrevented,
            )
          }),
        { capture: true, passive: true },
      )
    })
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  /** Sends the Ctrl wheel a trackpad's pinch arrives as over a surface's middle, expecting it cancelled there. */
  async function expectHeld(page: Page, surface: Locator): Promise<void> {
    await expect(surface).toBeVisible()
    const box = await surface.boundingBox()
    if (!box) throw new Error('The surface has no box to pinch over')
    const root = page.locator('html')
    await root.evaluate((html) => delete html.dataset.wheelCancelled)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -10)
    await page.keyboard.up('Control')
    await expect(root).toHaveAttribute('data-wheel-cancelled', 'true')
  }

  test('never reaches the browser over the toolbar, a panel, or a note card', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}${BOARD}`)
    const toolbar = page.getByRole('toolbar', { name: 'Tools' })
    await expect(
      page.frameLocator(`${LIVE_PAGE}[title="hero"]`).locator('body'),
    ).toBeVisible()
    const view = () =>
      liveLayer(page).evaluate((layer) => layer.style.transform)
    const shown = await view()

    await expectHeld(page, toolbar)
    await expectHeld(page, leftPanel(page))
    await expectHeld(
      page,
      page.getByRole('complementary', { name: 'Inspector' }),
    )
    expect(await view()).toBe(shown)

    await toolbar.getByRole('button', { name: 'Note', exact: true }).click()
    const hero = page.locator('[data-frame="webapp/home/hero"]')
    await hero.click({ position: { x: 200, y: 200 }, force: true })
    await expectHeld(
      page,
      page.getByRole('region', { name: 'New note on hero' }),
    )
  })

  test('never reaches the browser while the board loads', async ({ page }) => {
    await page.routeWebSocket('**/api/live', () => {})
    await page.goto(`${server.url}${BOARD}`)

    await expect(page.getByRole('status')).toBeVisible()
    await expectHeld(page, leftPanel(page))
  })
})

test.describe('a side panel taller than the window', () => {
  test.use({ viewport: { width: 1280, height: 300 } })

  test('scrolls Theme under the project name and the tabs, with the panel filling the window', async ({
    page,
  }) => {
    await page.goto(BOARD)
    const panel = leftPanel(page)
    await panel.getByRole('tab', { name: 'Theme' }).click()
    await expect(panel.getByRole('button', { name: /^Colors, / })).toBeVisible()

    await wheelTo(page, panel, panel.getByRole('button', { name: /theme…$/ }))

    expect(await panel.boundingBox()).toMatchObject({ y: 0, height: 300 })
    expect(await slack(panel)).toBe(0)
    await expect(panel.getByRole('button', { name: 'Hide UI' })).toBeInViewport(
      { ratio: 1 },
    )
    await expect(panel.getByRole('tab', { name: 'Theme' })).toBeInViewport({
      ratio: 1,
    })
    await panel.getByRole('tab', { name: 'Design' }).click()
    await expect(panel.getByRole('region', { name: 'Layers' })).toBeVisible()
  })

  test('scrolls the inspector under its header and the tabs, with the panel filling the window', async ({
    page,
  }) => {
    await page.goto(BOARD)
    await leftPanel(page).getByRole('button', { name: 'Select hero' }).click()
    const panel = page.getByRole('complementary', { name: 'Inspector' })
    const colors = panel
      .getByRole('region', { name: /^Selection colors/ })
      .getByRole('button')
    await expect(colors).not.toHaveCount(0)

    await wheelTo(page, panel, colors.last())

    expect(await panel.boundingBox()).toMatchObject({ y: 0, height: 300 })
    expect(await slack(panel)).toBe(0)
    await expect(panel.getByRole('tab', { name: 'Design' })).toBeInViewport({
      ratio: 1,
    })
    await panel.getByRole('tab', { name: 'Export' }).click()
    await expect(panel.getByRole('region', { name: 'Export' })).toBeVisible()
  })
})

test.describe('the command palette', () => {
  let board: FixtureBoard
  let server: BoardServer

  test.beforeEach(async () => {
    board = copyFixtureBoard('live')
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  test('jumps to a frame on another page, selected and in view', async ({
    page,
  }) => {
    await page.goto(`${server.url}/p/studio/home`)
    await expect(page.locator('[data-frame="studio/home/hero"]')).toBeVisible()

    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox').fill('plans')
    await page.keyboard.press('Enter')

    const plans = page.locator('[data-frame="studio/pricing/plans"]')
    await expect(page).toHaveURL(/\/p\/studio\/pricing$/)
    await expect(plans).toHaveAttribute('data-selected', /.*/)
    await expect(plans).toBeInViewport({ ratio: 0.9 })
  })
})

test.describe('Play', () => {
  let board: FixtureBoard
  let server: BoardServer

  test.beforeEach(async () => {
    board = copyFixtureBoard('basic')
    writeFileSync(
      join(board.root, 'webapp/home/hero.html'),
      `<!doctype html><html lang="en"><head><title>hero</title></head><body>
<button type="button" onclick="this.textContent = 'Started'">Get started</button>
<div style="height: 4000px"></div>
</body></html>`,
    )
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  test('moves the board until a frame is entered, which then takes the wheel and clicks, and Esc leaves it then Play', async ({
    page,
  }) => {
    await page.goto(`${server.url}${BOARD}`)
    const iframe = page.locator(`${LIVE_PAGE}[title="hero"]`)
    const hero = page.frameLocator(`${LIVE_PAGE}[title="hero"]`)
    const start = hero.getByRole('button', { name: 'Get started' })
    await expect(start).toBeVisible()
    const frame = await (await iframe.elementHandle())?.contentFrame()
    if (!frame) throw new Error('The hero frame has no document')
    const scrollY = () => frame.evaluate(() => window.scrollY)
    const view = () =>
      liveLayer(page).evaluate((layer) => layer.style.transform)
    const tag = page.getByText('In frame, Esc to leave')

    await page.getByRole('button', { name: 'Play' }).click()
    const button = await start.boundingBox()
    if (!button) throw new Error('The hero button is not on screen')
    const at = {
      x: button.x + button.width / 2,
      y: button.y + button.height / 2,
    }
    const before = await view()
    await page.mouse.move(at.x, at.y + 60)
    await page.mouse.wheel(0, 100)
    await expect.poll(view).not.toBe(before)
    expect(await scrollY()).toBe(0)

    const shown = await start.boundingBox()
    if (!shown) throw new Error('The hero button left the screen')
    await page.mouse.click(
      shown.x + shown.width / 2,
      shown.y + shown.height / 2,
    )
    await expect(tag).toBeVisible()
    await expect(start).toBeVisible()
    await start.click()
    await expect(hero.getByRole('button', { name: 'Started' })).toBeVisible()

    const entered = await view()
    await page.mouse.move(shown.x + shown.width / 2, shown.y + 80)
    await page.mouse.wheel(0, 100)
    await expect.poll(scrollY).toBeGreaterThan(0)
    expect(await view()).toBe(entered)

    await page.keyboard.press('Escape')
    await expect(tag).toBeHidden()
    await expect(page.getByRole('button', { name: 'Play' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.keyboard.press('Escape')

    await expect(page.getByRole('button', { name: 'Edit' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})
