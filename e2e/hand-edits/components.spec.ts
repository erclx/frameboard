import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { expect, type Locator, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { LIVE_PAGE } from '../support/frames'
import { undo } from '../support/history'

const HERO = 'webapp/home/hero'

/** `fb-button` exposing its parts, the label's own color inline, as the main view writes one. */
const MAIN = readFileSync(
  resolve('test/fixtures/frames/component-parts.html'),
  'utf8',
).replace('part="label"', 'part="label" style="color: rgb(0, 128, 0)"')

const GREEN = 'rgb(0, 128, 0)'
const RED = 'rgb(255, 0, 0)'

test.describe('a component copy', () => {
  let board: FixtureBoard
  let server: BoardServer
  let hero: string

  test.beforeEach(async () => {
    board = copyFixtureBoard('basic')
    hero = join(board.root, `${HERO}.html`)
    const mains = join(board.root, 'webapp/assets/components')
    mkdirSync(mains, { recursive: true })
    writeFileSync(join(mains, 'fb-button.html'), MAIN)
    writeFileSync(
      hero,
      readFileSync(hero, 'utf8').replace(
        '<p data-name="Caption">',
        '<div data-name="Actions"><fb-button>Save</fb-button> <fb-button>Cancel</fb-button></div><p data-name="Caption">',
      ),
    )
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  test("takes a part override of its own, keeping the field's focus and its Layers row, and undo drops it", async ({
    page,
  }) => {
    const before = readFileSync(hero, 'utf8')
    const frame = page.frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
    const label = (copy: number): Locator =>
      frame.locator('fb-button').nth(copy).locator('[part="label"]')
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    await expect(label(0)).toHaveCSS('color', GREEN)

    const box = await label(0).boundingBox()
    if (!box) throw new Error('The first copy draws no label')
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.up('ControlOrMeta')
    const row = page
      .getByRole('list', { name: 'Elements of hero' })
      .getByRole('button', { name: 'Save', exact: true })
    await expect(row).toBeVisible()
    const properties = page.getByRole('region', { name: 'Properties' })
    await properties.getByRole('button', { name: 'label' }).click()
    const color = properties.getByLabel('Text color')
    await color.fill(RED)
    await color.press('Enter')

    // The hero holds no sheet, so this write adds one ahead of the copy.
    await expect(label(0)).toHaveCSS('color', RED)
    await expect(label(1)).toHaveCSS('color', GREEN)
    await expect(color).toHaveValue(RED)
    await expect(color).toBeFocused()
    await expect(row).toBeVisible()
    expect(readFileSync(hero, 'utf8')).toContain(
      `#fb-button-1::part(label) {\n      color: ${RED};\n    }`,
    )

    await color.blur()
    await undo(page)

    await expect.poll(() => readFileSync(hero, 'utf8')).toBe(before)
    await expect(label(0)).toHaveCSS('color', GREEN)
  })
})

test.describe('a drawn component copy', () => {
  let board: FixtureBoard
  let server: BoardServer

  test.beforeEach(async () => {
    board = copyFixtureBoard('basic')
    const drive = resolve('scripts/lib/drive-components')
    const mains = join(board.root, 'webapp/assets/components')
    mkdirSync(mains, { recursive: true })
    writeFileSync(
      join(mains, 'fb-button.html'),
      readFileSync(join(drive, 'fb-button.html'), 'utf8'),
    )
    writeFileSync(
      join(board.root, `${HERO}.html`),
      readFileSync(join(drive, 'settings.html'), 'utf8'),
    )
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  test('keeps its drawn size through a click and a double-click into it', async ({
    page,
  }) => {
    const copy = page
      .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .locator('fb-button')
      .first()
    const button = copy.locator('button')
    const size = async (): Promise<string> => {
      const box = await button.boundingBox()
      return box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'none'
    }
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    await expect(button).toBeVisible()
    const drawn = await button.boundingBox()
    if (!drawn) throw new Error('The Save changes copy draws no button')
    const before = await size()
    const center = {
      x: drawn.x + drawn.width / 2,
      y: drawn.y + drawn.height / 2,
    }

    // A click picks Actions, the frame's own child, a double-click steps into the copy, and the next opens the slot's text for typing.
    const row = (name: string) =>
      page.getByRole('button', { name, exact: true })
    await page.mouse.click(center.x, center.y)
    await expect(row('Actions')).toHaveAttribute('aria-current', 'true')
    const clicked = await size()
    await page.mouse.dblclick(center.x, center.y)
    await expect(row('Save changes')).toHaveAttribute('aria-current', 'true')
    await expect(copy).not.toHaveAttribute('data-frameboard-editing')
    await page.mouse.dblclick(center.x, center.y)
    await expect(copy).toHaveAttribute('data-frameboard-editing')
    await expect(page.getByRole('region', { name: 'Properties' })).toBeVisible()
    const entered = await size()

    expect({ clicked, entered }).toEqual({ clicked: before, entered: before })
  })
})

test.describe('where a component copy stands', () => {
  let board: FixtureBoard
  let server: BoardServer
  const path = () => join(board.root, `${HERO}.html`)
  const read = () => readFileSync(path(), 'utf8')

  test.beforeEach(() => {
    board = copyFixtureBoard('basic')
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  /** Opens the hero, a plain frame, holding `markup` last in its body. */
  async function open(page: Page, markup: string) {
    writeFileSync(path(), read().replace('</body>', `${markup}\n  </body>`))
    server = await serveBoard(board.root)
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    return page.frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
  }

  async function boxOf(locator: Locator) {
    const box = await locator.boundingBox()
    if (!box) throw new Error('Nothing is drawn there')
    return box
  }

  /** The left edge, NaN while a reload has nothing drawn there yet. */
  const leftOf = async (locator: Locator) =>
    (await locator.boundingBox())?.x ?? Number.NaN

  test('a copy dragged in a plain frame stays where it is dropped, and one undo returns it', async ({
    page,
  }) => {
    const mains = join(board.root, 'webapp/assets/components')
    mkdirSync(mains, { recursive: true })
    writeFileSync(join(mains, 'fb-button.html'), MAIN)
    const frame = await open(page, '<fb-button>Save</fb-button>')
    const original = read()
    const button = frame.locator('fb-button button')
    const start = await boxOf(button)
    const center = {
      x: start.x + start.width / 2,
      y: start.y + start.height / 2,
    }
    await page.mouse.click(center.x, center.y)
    await expect(
      page.locator('[data-element-selection]').locator('[data-chip]'),
    ).toBeVisible()

    await page.mouse.move(center.x, center.y)
    await page.mouse.down()
    await page.mouse.move(center.x + 120, center.y + 40, { steps: 6 })
    await page.mouse.up()

    await expect
      .poll(read)
      .toMatch(
        /<fb-button style="position: absolute; left: \d+px; top: \d+px; display: block">Save/,
      )
    await expect.poll(() => leftOf(button)).toBeCloseTo(start.x + 120, -0.5)
    expect((await boxOf(button)).y).toBeCloseTo(start.y + 40, -0.5)
    expect((await boxOf(button)).width).toBeCloseTo(start.width, 0)

    await undo(page)

    await expect.poll(read).toBe(original)
    await expect.poll(() => leftOf(button)).toBeCloseTo(start.x, 0)
  })

  test('a component made from a placed card stands where the card did, and copies from Assets draw apart', async ({
    page,
  }) => {
    const frame = await open(
      page,
      '<div data-name="Card" style="position: absolute; left: 40px; top: 160px; width: 120px; height: 60px; background: var(--muted)"></div>',
    )
    const card = await boxOf(frame.locator('[data-name="Card"]'))
    await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2)
    await page
      .getByRole('button', { name: 'Create component', exact: true })
      .click()
    const dialog = page.getByRole('dialog', { name: 'Create component' })
    await dialog.getByLabel('Name').fill('fb-card')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toBeHidden()

    const copies = frame.locator('fb-card [data-name="Card"]')
    await expect(copies).toHaveCount(1)
    const made = await boxOf(copies.first())
    expect(made.x).toBeCloseTo(card.x, 0)
    expect(made.y).toBeCloseTo(card.y, 0)
    expect(made.width).toBeCloseTo(card.width, 0)

    await page.getByRole('tab', { name: 'Assets' }).click()
    const tile = page.getByRole('button', { name: /^Place a copy of fb-card/ })
    await tile.click()
    await expect(copies).toHaveCount(2)
    await tile.click()
    await expect(copies).toHaveCount(3)

    const second = await boxOf(copies.nth(1))
    const third = await boxOf(copies.nth(2))
    expect(second.x).not.toBeCloseTo(made.x, 0)
    expect(third.x - second.x).toBeCloseTo(16, -0.5)
    expect(third.y - second.y).toBeCloseTo(16, -0.5)
  })
})
