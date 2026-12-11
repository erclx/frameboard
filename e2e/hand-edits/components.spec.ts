import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { expect, type Locator, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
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
    const frame = page.frameLocator(`[data-frame="${HERO}"] iframe`)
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
      .frameLocator(`[data-frame="${HERO}"] iframe`)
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

    await page.mouse.click(center.x, center.y)
    const clicked = await size()
    // A double-click steps into Actions, then the copy, then opens the slot's text for typing.
    const row = (name: string) =>
      page.getByRole('button', { name, exact: true })
    await page.mouse.dblclick(center.x, center.y)
    await expect(row('Actions')).toHaveAttribute('aria-current', 'true')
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
