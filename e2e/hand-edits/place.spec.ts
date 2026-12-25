import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { frameLabel, liveCanvas, liveLayer } from '../support/canvas'
import { LIVE_PAGE } from '../support/frames'
import { undo } from '../support/history'
import { colorsAt, paintedDuring } from '../support/painted'

const HERO = 'webapp/home/hero'
const ROW =
  '<div data-name="Row" style="display: flex; gap: 40px"><div data-name="One" style="width: 80px; height: 40px; background: var(--muted)"></div><div data-name="Two" style="width: 80px; height: 40px; background: var(--muted)"></div></div>'

/** What the outline test adds to each page, calling back with what every paint shows and when. */
interface PaintWindow {
  onEachPaint: (read: (at: number) => void) => void
}

test.describe('placing text and shapes into a frame', () => {
  let board: FixtureBoard
  let server: BoardServer

  const path = () => join(board.root, `${HERO}.html`)
  const read = () => readFileSync(path(), 'utf8')

  test.beforeEach(async () => {
    board = copyFixtureBoard('basic')
    // A flex row under the headline, whose gap a shape lands in.
    writeFileSync(path(), read().replace('</h1>', `</h1>\n    ${ROW}`))
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  /** The hash of the bytes the hero's iframe shows, off the stamp the frame route puts on it. */
  const shownHash = (page: Page) =>
    hero(page).locator('style[data-frameboard]').getAttribute('data-hash')
  const tools = (page: Page) => page.getByRole('toolbar', { name: 'Tools' })
  const hero = (page: Page) =>
    page.frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)

  /** The screen point at the center of the hero's element matching `selector`. */
  async function centerOf(page: Page, selector: string) {
    const box = await hero(page).locator(selector).boundingBox()
    if (!box) throw new Error(`${selector} has no box on screen`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  /** The screen point on the hero's bare body under all it holds, where a Text lands free. */
  async function belowAll(page: Page) {
    const last = await hero(page).locator('[data-name="Caption"]').boundingBox()
    if (!last) throw new Error('The caption has no box on screen')
    return { x: last.x + last.width / 2, y: last.y + last.height + 40 }
  }

  /** Waits for the hero's iframe to show the bytes its file holds. */
  const showsFile = (page: Page) =>
    expect
      .poll(() => shownHash(page))
      .toBe(createHash('sha256').update(read()).digest('hex'))

  test('a rectangle lands between two children of a row as one tag, is selected, and undoes to its frame', async ({
    page,
  }) => {
    // The inspector asks for the styles of what is selected, which a stale index refuses.
    const refused: string[] = []
    page.on('response', (response) => {
      if (response.url().includes('/api/frames/') && response.status() >= 400)
        refused.push(`${response.status()} ${response.url()}`)
    })
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const one = await hero(page).locator('[data-name="One"]').boundingBox()
    if (!one) throw new Error('The row draws no first child')

    await tools(page).getByRole('button', { name: 'Rectangle' }).click()
    // In the 40px gap past the first child, on the row's own background.
    await page.mouse.click(one.x + one.width + 20, one.y + one.height / 2)

    await expect
      .poll(read)
      .toBe(
        original.replace(
          '<div data-name="Two"',
          '<div data-name="Rectangle" style="width: 100px; height: 100px; background: var(--muted)"></div><div data-name="Two"',
        ),
      )
    await expect(
      tools(page).getByRole('button', { name: 'Rectangle' }),
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('[data-element-selection]')).toBeVisible()

    await undo(page)

    await expect.poll(read).toBe(original)
    await expect(page.locator('[data-element-selection]')).toBeHidden()
    await expect(page.locator(`[data-frame="${HERO}"]`)).toHaveAttribute(
      'data-selected',
      'true',
    )
    expect(refused).toEqual([])
  })

  test('a desktop frame placed by hand keeps its 900 height once a rectangle lands in it', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const below = await page.locator(`[data-frame="${HERO}"]`).boundingBox()
    if (!below) throw new Error('The hero draws no box')

    await tools(page)
      .getByRole('button', { name: 'Frame', exact: true })
      .click()
    await page.mouse.click(below.x + 10, below.y + below.height + 80)
    await page.keyboard.press('Enter')
    const desktop = page.frameLocator(
      `[data-frame="webapp/home/desktop"] ${LIVE_PAGE}`,
    )
    const body = await desktop.locator('body').boundingBox()
    if (!body) throw new Error('The new frame draws no body')
    await tools(page).getByRole('button', { name: 'Rectangle' }).click()
    await page.mouse.click(body.x + 40, body.y + 40)

    const added = join(board.root, 'webapp/home/desktop.html')
    await expect
      .poll(() => readFileSync(added, 'utf8'))
      .toContain('data-name="Rectangle"')
    const layout = () =>
      JSON.parse(
        readFileSync(join(board.root, 'webapp/home/layout.json'), 'utf8'),
      ).frames.desktop
    await expect
      .poll(layout)
      .toMatchObject({ width: 1440, height: 900, hugHeight: false })
  })

  test('Layers lists a Text placed between two placed rectangles at once, highlighting it', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const elements = page.getByRole('list', { name: 'Elements of hero' })
    const rectangles = elements.getByRole('button', {
      name: 'Rectangle',
      exact: true,
    })
    /** The row gap just past the hero's first element named `name`, level with One, inside it at any zoom. */
    async function gapAfter(name: string) {
      // Layers lists a placed element before the frame reloads to draw it.
      await expect(
        hero(page).locator(`[data-name="${name}"]`).last(),
      ).toBeVisible()
      const [box, one] = await Promise.all([
        hero(page).locator(`[data-name="${name}"]`).first().boundingBox(),
        hero(page).locator('[data-name="One"]').boundingBox(),
      ])
      if (!box || !one) throw new Error(`${name} has no box on screen`)
      // A Text over the next shape would nest in it, so aim just past this edge.
      return { x: box.x + box.width + 3, y: one.y + one.height / 2 }
    }
    async function place(tool: string, at: { x: number; y: number }) {
      await tools(page).getByRole('button', { name: tool }).click()
      await page.mouse.click(at.x, at.y)
    }

    await place('Rectangle', await gapAfter('One'))
    await expect(rectangles).toHaveCount(1)
    await place('Rectangle', await gapAfter('Rectangle'))
    await expect(rectangles).toHaveCount(2)
    await place('Text', await gapAfter('Rectangle'))

    await expect(elements.locator('[aria-current="true"]')).toHaveText('Text')
    await expect(
      elements.getByRole('button', { name: /^(One|Rectangle|Text|Two)$/ }),
    ).toHaveText(['One', 'Rectangle', 'Text', 'Rectangle', 'Two'])
  })

  test('a shape picked from the Shapes menu lands on the first click', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const one = await hero(page).locator('[data-name="One"]').boundingBox()
    if (!one) throw new Error('The row draws no first child')

    await tools(page).getByRole('button', { name: 'Shapes' }).click()
    await page.getByRole('menuitemradio', { name: /Ellipse/ }).click()
    await page.mouse.click(one.x + one.width + 20, one.y + one.height / 2)

    await expect.poll(read).toContain('data-name="Ellipse"')
  })

  test('a Rectangle drag writes the size it drew, landing where it started, and a 2px drag stays a click', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const one = await hero(page).locator('[data-name="One"]').boundingBox()
    if (!one) throw new Error('The row draws no first child')
    const zoom = await liveLayer(page).evaluate(
      (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
    )
    const start = { x: one.x + one.width + 20, y: one.y + one.height / 2 }

    await tools(page).getByRole('button', { name: 'Rectangle' }).click()
    await page.mouse.move(start.x, start.y)
    const line = page.locator('[data-drop-line]')
    await expect(line).toBeVisible()
    const pressed = await line.boundingBox()
    await page.mouse.down()
    await page.mouse.move(start.x + 60, start.y + 30, { steps: 4 })
    await expect(page.locator('[data-shape-draft]')).toBeVisible()
    await page.mouse.move(start.x + 120, start.y + 60, { steps: 4 })
    // The line stays at the gap the shape lands in, not under the pointer.
    expect(await line.boundingBox()).toEqual(pressed)
    await page.mouse.up()

    await expect.poll(read).toMatch(/data-name="Rectangle" style="width: \d+px/)
    const [, width, height] =
      /data-name="Rectangle" style="width: (\d+)px; height: (\d+)px/.exec(
        read(),
      ) ?? []
    expect(Number(width)).toBeCloseTo(120 / zoom, -0.5)
    expect(Number(height)).toBeCloseTo(60 / zoom, -0.5)
    expect(read()).toContain('></div><div data-name="Two"')
    await expect(page.locator('[data-shape-draft]')).toHaveCount(0)

    await tools(page).getByRole('button', { name: 'Rectangle' }).click()
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 2, start.y)
    await page.mouse.up()

    await expect
      .poll(read)
      .toContain(
        '<div data-name="Rectangle" style="width: 100px; height: 100px;',
      )
  })

  test('a Rectangle drawn in the block body under Auto lands on the box drawn, and one undo takes it out', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const row = await hero(page).locator('[data-name="Row"]').boundingBox()
    if (!row) throw new Error('The hero draws no row')
    // Below the row, on the body's own background.
    const start = { x: row.x + 60, y: row.y + row.height + 40 }

    await tools(page).getByRole('button', { name: 'Rectangle' }).click()
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 120, start.y + 60, { steps: 8 })
    await page.mouse.up()

    await expect
      .poll(read)
      .toMatch(
        /data-name="Rectangle" style="width: \d+px; height: \d+px; background: var\(--muted\); position: absolute; left: [\d.]+px; top: [\d.]+px"><\/div><\/body>/,
      )
    await expect(hero(page).locator('[data-name="Rectangle"]')).toBeVisible()
    const placed = await hero(page)
      .locator('[data-name="Rectangle"]')
      .boundingBox()
    if (!placed) throw new Error('The Rectangle draws no box')
    // On screen it covers the box the drag drew, whatever the zoom.
    expect(placed.x).toBeCloseTo(start.x, -0.5)
    expect(placed.y).toBeCloseTo(start.y, -0.5)
    expect(placed.width).toBeCloseTo(120, -0.5)
    expect(placed.height).toBeCloseTo(60, -0.5)
    expect(read()).not.toContain('position: relative')

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('a Rectangle clicked into a flex row joins its flow, Absolute takes it out where it rendered with the row taking relative, and undo puts both back', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const one = await hero(page).locator('[data-name="One"]').boundingBox()
    if (!one) throw new Error('The row draws no first child')

    await tools(page).getByRole('button', { name: 'Rectangle' }).click()
    await page.mouse.click(one.x + one.width + 20, one.y + one.height / 2)
    await expect
      .poll(read)
      .toMatch(
        /data-name="Rectangle" style="width: 100px; height: 100px; background: var\(--muted\)"/,
      )
    const placed = read()
    await expect
      .poll(() => shownHash(page))
      .toBe(createHash('sha256').update(placed).digest('hex'))
    const flowed = await hero(page)
      .locator('[data-name="Rectangle"]')
      .boundingBox()
    if (!flowed) throw new Error('The Rectangle draws no box in the flow')
    await page
      .getByRole('group', { name: 'Placement' })
      .getByRole('button', { name: 'Absolute', exact: true })
      .click()

    await expect
      .poll(read)
      .toMatch(
        /<div data-name="Row" style="display: flex; gap: 40px; position: relative">.*data-name="Rectangle" style="width: 100px; height: 100px; background: var\(--muted\); position: absolute; left: -?[\d.]+px; top: -?[\d.]+px"/,
      )
    await expect
      .poll(() => shownHash(page))
      .toBe(createHash('sha256').update(read()).digest('hex'))
    const freed = await hero(page)
      .locator('[data-name="Rectangle"]')
      .boundingBox()
    if (!freed) throw new Error('The Rectangle draws no box once absolute')
    expect(freed.x).toBeCloseTo(flowed.x, 0)
    expect(freed.y).toBeCloseTo(flowed.y, 0)

    await undo(page)
    await expect.poll(read).toBe(placed)
    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('a corner drag on a placed Ellipse writes its width and height, and one undo puts both back', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const one = await hero(page).locator('[data-name="One"]').boundingBox()
    if (!one) throw new Error('The row draws no first child')
    const zoom = await liveLayer(page).evaluate(
      (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
    )
    await tools(page).getByRole('button', { name: 'Shapes' }).click()
    await page.getByRole('menuitemradio', { name: /Ellipse/ }).click()
    await page.mouse.click(one.x + one.width + 20, one.y + one.height / 2)
    const PLACED =
      'data-name="Ellipse" style="width: 100px; height: 100px; background: var(--muted); border-radius: 50%"'
    await expect.poll(read).toContain(PLACED)
    const placed = read()
    const outline = page.locator('[data-element-selection]')
    await expect(outline).toBeVisible()
    await expect(hero(page).locator('[data-name="Ellipse"]')).toBeVisible()
    const box = await outline.boundingBox()
    if (!box) throw new Error('The Ellipse draws no outline')
    const corner = { x: box.x + box.width, y: box.y + box.height }

    await page.mouse.move(corner.x, corner.y)
    await page.mouse.down()
    await page.mouse.move(corner.x + 80, corner.y + 40, { steps: 8 })
    await page.mouse.up()

    await expect.poll(read).not.toBe(placed)
    const [, width, height] =
      /data-name="Ellipse" style="width: (\d+)px; height: (\d+)px/.exec(
        read(),
      ) ?? []
    expect(Number(width)).toBeCloseTo(100 + 80 / zoom, -0.5)
    expect(Number(height)).toBeCloseTo(100 + 40 / zoom, -0.5)

    await undo(page)

    await expect.poll(read).toBe(placed)
  })

  test('a drag on a selected element moves it past its sibling in the file, the frame stays, and undo moves it back', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const layout = join(board.root, 'webapp/home/layout.json')
    const placed = readFileSync(layout, 'utf8')
    const one = await centerOf(page, '[data-name="One"]')
    const two = await hero(page).locator('[data-name="Two"]').boundingBox()
    if (!two) throw new Error('The row draws no second child')

    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(one.x, one.y)
    await page.keyboard.up('ControlOrMeta')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page.mouse.move(one.x, one.y)
    await page.mouse.down()
    // In the second child's right quarter, past its middle half where a carry nests, so the gap is the row's end.
    const drop = { x: two.x + two.width - 2, y: two.y + two.height / 2 }
    await page.mouse.move(drop.x, drop.y, { steps: 8 })
    await expect(page.locator('[data-drop-line]')).toBeVisible()
    await page.mouse.up()

    const ONE =
      '<div data-name="One" style="width: 80px; height: 40px; background: var(--muted)"></div>'
    const TWO =
      '<div data-name="Two" style="width: 80px; height: 40px; background: var(--muted)"></div>'
    await expect.poll(read).toContain(`${TWO}${ONE}</div>`)
    expect(readFileSync(layout, 'utf8')).toBe(placed)
    await expect(page.locator('[data-element-selection]')).toBeVisible()

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('a drag of an element out over bare canvas makes a hugging frame of its own that undo takes back', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const layout = () =>
      JSON.parse(
        readFileSync(join(board.root, 'webapp/home/layout.json'), 'utf8'),
      ).frames
    const placed = layout()
    const own = join(board.root, 'webapp/home/one.html')
    const one = await centerOf(page, '[data-name="One"]')
    const frame = await page.locator(`[data-frame="${HERO}"]`).boundingBox()
    if (!frame) throw new Error('The hero draws no box')

    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(one.x, one.y)
    await page.keyboard.up('ControlOrMeta')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page.mouse.move(one.x, one.y)
    await page.mouse.down()
    await page.mouse.move(one.x, frame.y + frame.height + 60, { steps: 8 })
    const ghost = page.locator('[data-drop-ghost]')
    await expect(ghost).toContainText('New frame, Hug × Hug')
    await expect(ghost).toContainText('one')
    await page.mouse.up()

    const ONE =
      '<div data-name="One" style="width: 80px; height: 40px; background: var(--muted)"></div>'
    await expect.poll(read).toBe(original.replace(ONE, ''))
    expect(readFileSync(own, 'utf8')).toContain(`${ONE}</body>`)
    await expect(
      page.locator('[data-frame="webapp/home/one"]'),
    ).toHaveAttribute('data-selected', 'true')
    await expect(
      page
        .frameLocator(`[data-frame="webapp/home/one"] ${LIVE_PAGE}`)
        .locator('[data-name="One"]'),
    ).toBeVisible()
    expect(layout().one).toMatchObject({ hugWidth: true, hugHeight: true })

    await undo(page)

    await expect.poll(read).toBe(original)
    await expect(page.locator('[data-frame="webapp/home/one"]')).toHaveCount(0)
    expect(existsSync(own)).toBe(false)
    expect(layout()).toEqual(placed)
  })

  test('a placed Text opens for typing, and a double-click on a selected text element edits it the same way', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const headline = await centerOf(page, 'h1')
    const bare = await belowAll(page)

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    const placed = hero(page).locator('[data-name="Text"]')
    await expect(placed).toBeFocused()
    // No word in it and no size chip around it.
    await expect(placed).toHaveText('')
    await expect(
      page.locator('[data-element-selection] [data-chip]'),
    ).toHaveCount(0)
    await page.keyboard.type('Hello')
    await page.keyboard.press('Escape')

    // The block body places it where it was clicked.
    await expect
      .poll(read)
      .toMatch(
        /<p data-name="Text" style="font-family: var\(--font-text\); font-size: 32px; width: fit-content; margin: 0; position: absolute; left: [\d.]+px; top: [\d.]+px">Hello<\/p>/,
      )

    // The pick vouches only for bytes the frame shows, so it waits out the reload.
    await showsFile(page)
    // The first double-click selects the text, and the next opens it.
    await page.mouse.dblclick(headline.x, headline.y)
    // The placed Text was selected before, so its row, not an outline, says the step landed.
    await expect(
      page.getByRole('button', { name: 'Headline', exact: true }),
    ).toHaveAttribute('aria-current', 'true')
    await page.mouse.dblclick(headline.x, headline.y)
    await expect(hero(page).locator('h1')).toBeFocused()
    await page.keyboard.type('Wel')
    await page.keyboard.press('Enter')
    await page.keyboard.type('come')
    await page.keyboard.press('Escape')

    await expect
      .poll(read)
      .toContain(
        '<h1 data-name="Headline" style="white-space: pre-line">Wel\ncome</h1>',
      )
  })

  test('a placed Text left empty is taken out again on Esc', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const bare = await belowAll(page)

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    await expect(hero(page).locator('[data-name="Text"]')).toBeFocused()
    await expect.poll(read).toContain('data-name="Text"')
    await page.keyboard.press('Escape')

    await expect.poll(read).toBe(original)
  })

  test('a Text takes a size before its first letter, and the next one starts at it', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const bare = await belowAll(page)
    const placed = hero(page).locator('[data-name="Text"]')
    const size = page.getByRole('textbox', { name: 'Font size' })

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    await expect(placed).toBeFocused()
    await expect(size).toHaveValue('32')
    await size.click()
    await page.keyboard.type('48')
    await expect(placed).toHaveCount(1)
    await page.keyboard.press('Enter')

    // Its reload brings the caret back where the size was set.
    await expect(placed).toBeFocused()
    await page.keyboard.type('Big')
    await page.keyboard.press('Escape')
    await expect
      .poll(read)
      .toMatch(/<p data-name="Text" style="[^"]*font-size: 48px;[^"]*">Big</)
    await showsFile(page)

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y + 60)
    await expect.poll(() => read().match(/font-size: 48px/g)).toHaveLength(2)

    // Escape leaves the second with nothing to undo, so one Undo takes the first out, size and words together.
    await expect(placed.last()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(placed).toHaveCount(1)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(read).toBe(original)
  })

  test('a Text styled and then left blank leaves no mark in the file or on undo', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const bare = await belowAll(page)
    const placed = hero(page).locator('[data-name="Text"]')

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    await expect(placed).toBeFocused()
    await page.getByRole('textbox', { name: 'Font size' }).click()
    await page.keyboard.type('48')
    // The press on the canvas takes the field's value on its way.
    await page.mouse.click(bare.x + 80, bare.y + 60)

    await expect(placed).toHaveCount(0)
    await expect.poll(read).toBe(original)
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })

  for (const state of ['with its caret open', 'after a size was set']) {
    test(`a click on Undo takes a blank Text out alone ${state}`, async ({
      page,
    }) => {
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const bare = await belowAll(page)
      await tools(page).getByRole('button', { name: 'Rectangle' }).click()
      await page.mouse.click(bare.x - 100, bare.y + 60)
      await expect.poll(read).toContain('data-name="Rectangle"')
      await showsFile(page)
      const drawn = read()
      const placed = hero(page).locator('[data-name="Text"]')
      await tools(page).getByRole('button', { name: 'Text' }).click()
      await page.mouse.click(bare.x + 100, bare.y)
      await expect(placed).toBeFocused()
      if (state === 'after a size was set') {
        await page.getByRole('textbox', { name: 'Font size' }).click()
        await page.keyboard.type('48')
        await page.keyboard.press('Tab')
        await expect.poll(read).toContain('font-size: 48px')
      }

      await page.getByRole('button', { name: 'Undo' }).click()

      await expect(placed).toHaveCount(0)
      await expect.poll(read).toBe(drawn)

      await page.getByRole('button', { name: 'Undo' }).click()
      await expect.poll(read).not.toContain('data-name="Rectangle"')
    })
  }

  test('a press of the Text tool on a text opens it', async ({ page }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const headline = await centerOf(page, 'h1')

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(headline.x, headline.y)
    await expect(hero(page).locator('h1')).toBeFocused()
    await page.keyboard.type('Welcome')
    await page.keyboard.press('Escape')

    await expect.poll(read).toContain('<h1 data-name="Headline">Welcome</h1>')
    expect(read()).not.toContain('data-name="Text"')
  })

  test.describe('in a drawn rectangle', () => {
    /** Puts one 600 by 300 rectangle where the row was, holding `held`. */
    async function open(page: Page, look: string, held: string) {
      writeFileSync(
        path(),
        read().replace(
          ROW,
          `<div data-name="Card" style="width: 600px; height: 300px; background: var(--muted); ${look}">${held}</div>`,
        ),
      )
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const card = hero(page).locator('[data-name="Card"]')
      await expect(card).toBeVisible()
      const box = async () => {
        const drawn = await card.boundingBox()
        if (!drawn) throw new Error('The card has no box on screen')
        return drawn
      }
      return box()
    }

    test('a second Text lands where clicked and the first stays centered', async ({
      page,
    }) => {
      const card = await open(
        page,
        'display: flex; align-items: center; justify-content: center',
        '<p data-name="First" style="margin: 0">One</p>',
      )
      const first = await centerOf(page, '[data-name="First"]')
      const at = { x: card.x + card.width * 0.6, y: card.y + card.height * 0.8 }

      await tools(page).getByRole('button', { name: 'Text' }).click()
      await page.mouse.click(at.x, at.y)
      const placed = hero(page).locator('[data-name="Text"]')
      await expect(placed).toBeFocused()
      await page.keyboard.type('Two')
      await page.keyboard.press('Escape')
      await expect.poll(read).toContain('>Two</p>')
      await showsFile(page)

      const second = await placed.boundingBox()
      expect(Math.abs((second?.x ?? 0) - at.x)).toBeLessThan(2)
      expect(Math.abs((second?.y ?? 0) - at.y)).toBeLessThan(2)
      const after = await centerOf(page, '[data-name="First"]')
      expect(Math.abs(after.x - first.x)).toBeLessThan(1)
    })

    test('flipped, a new Text reads the right way round and a drag follows the pointer', async ({
      page,
    }) => {
      const card = await open(
        page,
        'position: relative; scale: -1 1',
        '<div data-name="Box" style="position: absolute; left: 40px; top: 40px; width: 100px; height: 80px; background: #999"></div>',
      )
      const dragged = hero(page).locator('[data-name="Box"]')
      const before = await dragged.boundingBox()
      if (!before) throw new Error('The box is not drawn')
      const center = await centerOf(page, '[data-name="Box"]')

      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(center.x, center.y)
      await page.keyboard.up('ControlOrMeta')
      await expect(page.locator('[data-element-selection]')).toBeVisible()
      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await page.mouse.move(center.x - 40, center.y + 20, { steps: 4 })
      await page.mouse.up()
      await expect.poll(read).not.toContain('left: 40px; top: 40px')
      await showsFile(page)
      const after = await dragged.boundingBox()
      expect(Math.abs((after?.x ?? 0) - (before.x - 40))).toBeLessThan(2)
      expect(Math.abs((after?.y ?? 0) - (before.y + 20))).toBeLessThan(2)

      const at = { x: card.x + card.width * 0.6, y: card.y + card.height * 0.8 }
      await tools(page).getByRole('button', { name: 'Text' }).click()
      await page.mouse.click(at.x, at.y)
      const placed = hero(page).locator('[data-name="Text"]')
      await expect(placed).toBeFocused()
      await page.keyboard.type('Read me')
      await page.keyboard.press('Escape')
      await expect.poll(read).toContain('>Read me</p>')
      await showsFile(page)

      // The first letter draws left of the last once both flips count.
      const letters = await placed.evaluate((element) => {
        const leftOf = (at: number) => {
          const range = document.createRange()
          const text = element.firstChild ?? element
          range.setStart(text, at)
          range.setEnd(text, at + 1)
          return range.getBoundingClientRect().left
        }
        return [leftOf(0), leftOf(6)]
      })
      expect(letters[0]).toBeLessThan(letters[1] ?? 0)
      const text = await placed.boundingBox()
      expect(Math.abs((text?.x ?? 0) + (text?.width ?? 0) - at.x)).toBeLessThan(
        2,
      )
    })
  })

  test('one click on a shape after a blank Text selects that shape', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const bare = await belowAll(page)
    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    await expect(hero(page).locator('[data-name="Text"]')).toBeFocused()
    const row = await centerOf(page, '[data-name="Row"]')

    await page.mouse.click(row.x, row.y)

    await expect.poll(read).toBe(original)
    await expect(
      page.getByRole('button', { name: 'Row', exact: true }),
    ).toHaveAttribute('aria-current', 'true')
    // The outline draws again once the frame reloads without the Text.
    const widths = async () => {
      const outline = page.locator('[data-element-selection]')
      const own = hero(page).locator('[data-name="Row"]')
      const boxes = [await outline.boundingBox(), await own.boundingBox()]
      return boxes.map((box) => Math.round(box?.width ?? 0))
    }
    await expect
      .poll(async () => {
        const [drawn = 0, own = 0] = await widths()
        return drawn > 0 && Math.abs(drawn - own) <= 1
      })
      .toBe(true)
  })

  test('a placed Text left empty through a board reload is taken out of the file', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const original = read()
    const bare = await belowAll(page)

    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    await expect(hero(page).locator('[data-name="Text"]')).toBeFocused()
    await expect.poll(read).toContain('data-name="Text"')
    await page.reload()

    await expect.poll(read).toBe(original)
  })

  test('a click inside a text open for typing moves the caret there, and a click outside ends the edit', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const headline = await centerOf(page, 'h1')
    // The first double-click selects the text, and the next opens it.
    await page.mouse.dblclick(headline.x, headline.y)
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page.mouse.dblclick(headline.x, headline.y)
    await expect(hero(page).locator('h1')).toBeFocused()

    // The screen point just inside the third character, read off the frame's own layout.
    const frame = await page
      .locator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .boundingBox()
    if (!frame) throw new Error('The hero draws no frame')
    const { left, top, height, width } = await hero(page)
      .locator('h1')
      .evaluate((h1) => {
        const range = document.createRange()
        range.setStart(h1.firstChild ?? h1, 2)
        range.setEnd(h1.firstChild ?? h1, 3)
        const box = range.getBoundingClientRect()
        return {
          left: box.left,
          top: box.top,
          height: box.height,
          width: document.documentElement.clientWidth,
        }
      })
    const k = frame.width / width
    await page.mouse.click(
      frame.x + (left + 1) * k,
      frame.y + (top + height / 2) * k,
    )
    // The caret moves by a message, which a key typed at once can beat to the frame.
    await expect
      .poll(() =>
        hero(page)
          .locator('h1')
          .evaluate(() => document.getSelection()?.isCollapsed),
      )
      .toBe(true)
    await expect(hero(page).locator('h1')).toBeFocused()
    await page.keyboard.type('X')

    const canvas = await liveCanvas(page).boundingBox()
    if (!canvas) throw new Error('The canvas draws no box')
    await page.mouse.click(canvas.x + 8, canvas.y + canvas.height - 8)

    await expect.poll(read).toContain('<h1 data-name="Headline">heXro</h1>')
  })

  test('a double-click on bare text beside a code edits that run in place, keeping the code', async ({
    page,
  }) => {
    writeFileSync(
      path(),
      read().replace(
        '</h1>',
        '</h1>\n    <ul><li>Wipes in beside it, <code>wipe</code> same press</li></ul>',
      ),
    )
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const code = await hero(page).locator('li code').boundingBox()
    if (!code) throw new Error('The code has no box on screen')

    // Past the code's right edge, on the run after it: a click picks the list, a double-click steps to its item, the next types.
    const run = { x: code.x + code.width + 24, y: code.y + code.height / 2 }
    const row = (name: string) =>
      page.getByRole('button', { name, exact: true })
    await page.mouse.click(run.x, run.y)
    await expect(row('ul')).toHaveAttribute('aria-current', 'true')
    await page.mouse.dblclick(run.x, run.y)
    await expect(row('li')).toHaveAttribute('aria-current', 'true')
    await page.mouse.dblclick(run.x, run.y)
    await expect(hero(page).locator('li')).toBeFocused()
    await page.keyboard.type(' same key')
    await page.keyboard.press('Escape')

    await expect
      .poll(read)
      .toContain(
        '<ul><li>Wipes in beside it, <code>wipe</code> same key</li></ul>',
      )
  })

  test('a placed Text set Absolute writes no size, so its box stays as wide as its words', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const bare = await belowAll(page)

    // The block body places the Text freely, so In flow puts it in the flow and Absolute is what takes it out again.
    await tools(page).getByRole('button', { name: 'Text' }).click()
    await page.mouse.click(bare.x, bare.y)
    await expect(hero(page).locator('[data-name="Text"]')).toBeFocused()
    await page.keyboard.type('Hello')
    await page.keyboard.press('Escape')
    await expect.poll(read).toContain('>Hello</p>')
    await expect
      .poll(() => shownHash(page))
      .toBe(createHash('sha256').update(read()).digest('hex'))

    const text = await centerOf(page, '[data-name="Text"]')
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(text.x, text.y)
    await page.keyboard.up('ControlOrMeta')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page
      .getByRole('group', { name: 'Placement' })
      .getByRole('button', { name: 'In flow', exact: true })
      .click()
    await expect
      .poll(read)
      .toContain(
        '<p data-name="Text" style="font-family: var(--font-text); font-size: 32px; width: fit-content; margin: 0">Hello</p>',
      )
    await expect
      .poll(() => shownHash(page))
      .toBe(createHash('sha256').update(read()).digest('hex'))
    await page
      .getByRole('group', { name: 'Placement' })
      .getByRole('button', { name: 'Absolute', exact: true })
      .click()

    await expect
      .poll(read)
      .toMatch(
        /<p data-name="Text" style="font-family: var\(--font-text\); font-size: 32px; width: fit-content; margin: 0; position: absolute; left: [\d.]+px; top: [\d.]+px; white-space: nowrap">Hello<\/p>/,
      )
    await expect
      .poll(() => shownHash(page))
      .toBe(createHash('sha256').update(read()).digest('hex'))
    const widths = await hero(page)
      .locator('[data-name="Text"]')
      .evaluate((element) => {
        const words = document.createRange()
        words.selectNodeContents(element)
        return {
          box: element.getBoundingClientRect().width,
          words: words.getBoundingClientRect().width,
        }
      })
    expect(widths.box).toBeLessThanOrEqual(Math.ceil(widths.words))
  })

  for (const [name, style] of [
    ['Centered', 'text-align: center'],
    ['Boxed', 'width: 320px; text-align: center'],
  ] as const) {
    test(`Absolute keeps ${name.toLowerCase()} text's words where they rendered`, async ({
      page,
    }) => {
      writeFileSync(
        path(),
        read().replace(
          '</h1>',
          `</h1>\n    <p data-name="${name}" style="${style}">Hi</p>`,
        ),
      )
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const words = () =>
        hero(page)
          .locator(`[data-name="${name}"]`)
          .evaluate((element) => {
            const range = document.createRange()
            range.selectNodeContents(element)
            return Math.round(range.getBoundingClientRect().left)
          })
      const before = await words()

      const text = await centerOf(page, `[data-name="${name}"]`)
      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(text.x, text.y)
      await page.keyboard.up('ControlOrMeta')
      await expect(page.locator('[data-element-selection]')).toBeVisible()
      await page
        .getByRole('group', { name: 'Placement' })
        .getByRole('button', { name: 'Absolute', exact: true })
        .click()

      await expect
        .poll(read)
        .toContain(`data-name="${name}" style="${style}; position: absolute`)
      await expect
        .poll(() => shownHash(page))
        .toBe(createHash('sha256').update(read()).digest('hex'))
      expect(Math.abs((await words()) - before)).toBeLessThanOrEqual(1)
    })
  }

  test.describe('an image or video from assets/', () => {
    /** A 1 by 1 PNG, small enough to inline and real enough to decode. */
    const PNG = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )

    test.beforeEach(() => {
      // An undecodable video places at the fallback size.
      const assets = join(board.root, 'webapp/assets')
      mkdirSync(assets, { recursive: true })
      writeFileSync(join(assets, 'hero.png'), PNG)
      writeFileSync(join(assets, 'demo.mp4'), 'not a video')
    })

    test('a picked image lands in a row gap as one img and undoes to its frame', async ({
      page,
    }) => {
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const original = read()
      const one = await hero(page).locator('[data-name="One"]').boundingBox()
      if (!one) throw new Error('The row draws no first child')

      await tools(page).getByRole('button', { name: 'Shapes' }).click()
      await page
        .getByRole('menuitem', { name: /Image, video, audio, or model/ })
        .click()
      await page.getByRole('button', { name: 'Place hero.png' }).click()
      await page.mouse.click(one.x + one.width + 20, one.y + one.height / 2)

      await expect
        .poll(read)
        .toBe(
          original.replace(
            '<div data-name="Two"',
            '<img data-name="hero.png" src="../assets/hero.png" alt="" style="width: 1px; height: 1px; object-fit: cover"><div data-name="Two"',
          ),
        )

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('a video tile dragged from Assets lands in a row gap as one video and undoes to its frame', async ({
      page,
    }) => {
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const original = read()
      await page.getByRole('tab', { name: 'Assets' }).click()
      const gap = await centerOf(page, '[data-name="One"]')
      const one = await hero(page).locator('[data-name="One"]').boundingBox()
      const layer = await page.locator('[data-hit-layer]').boundingBox()
      if (!one || !layer)
        throw new Error('The row or the hit layer draws no box')

      await page
        .getByRole('button', { name: /^Copy path of demo.mp4,/ })
        .dragTo(page.locator('[data-hit-layer]'), {
          targetPosition: {
            x: one.x + one.width + 20 - layer.x,
            y: gap.y - layer.y,
          },
        })

      await expect
        .poll(read)
        .toBe(
          original.replace(
            '<div data-name="Two"',
            '<video data-name="demo.mp4" src="../assets/demo.mp4" controls autoplay muted loop playsinline style="width: 240px; height: 135px; object-fit: cover"></video><div data-name="Two"',
          ),
        )

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('an image tile dragged by the middle of its picture lands in a row gap as one img', async ({
      page,
    }) => {
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const original = read()
      await page.getByRole('tab', { name: 'Assets' }).click()
      const gap = await centerOf(page, '[data-name="One"]')
      const one = await hero(page).locator('[data-name="One"]').boundingBox()
      const layer = await page.locator('[data-hit-layer]').boundingBox()
      if (!one || !layer)
        throw new Error('The row or the hit layer draws no box')

      await page
        .getByRole('button', { name: /^Copy path of hero.png,/ })
        .locator('img')
        .dragTo(page.locator('[data-hit-layer]'), {
          targetPosition: {
            x: one.x + one.width + 20 - layer.x,
            y: gap.y - layer.y,
          },
        })

      await expect
        .poll(read)
        .toBe(
          original.replace(
            '<div data-name="Two"',
            '<img data-name="hero.png" src="../assets/hero.png" alt="" style="width: 1px; height: 1px; object-fit: cover"><div data-name="Two"',
          ),
        )
    })
  })

  test.describe('a drag drawn as it goes', () => {
    const shape = (name: string, style: string) =>
      `<div data-name="${name}" style="${style}; background: var(--muted)"></div>`
    const named = (name: string) => `[data-name="${name}"]`
    const outline = (page: Page) => page.locator('[data-element-selection]')

    /** Opens the hero holding `markup` last in its body, with the named element selected. */
    async function open(page: Page, markup: string, name: string) {
      writeFileSync(path(), read().replace('</body>', `${markup}\n  </body>`))
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const { x, y } = await centerOf(page, named(name))
      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(x, y)
      await page.keyboard.up('ControlOrMeta')
      await expect(outline(page).locator('[data-chip]')).toBeVisible()
      const zoom = await liveLayer(page).evaluate(
        (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
      )
      return { original: read(), center: { x, y }, zoom }
    }

    async function boxOf(page: Page, name: string) {
      const box = await hero(page).locator(named(name)).boundingBox()
      if (!box) throw new Error(`${name} has no box on screen`)
      return box
    }

    /** The named element's left edge, NaN while a reload has nothing drawn there yet. */
    const leftOf = async (page: Page, name: string) =>
      (await hero(page).locator(named(name)).boundingBox())?.x ?? Number.NaN

    /** How far the outline's sides sit from the named element's, in screen pixels. */
    async function gapTo(page: Page, name: string) {
      const [drawn, box] = await Promise.all([
        outline(page).boundingBox(),
        boxOf(page, name),
      ])
      return drawn === null
        ? Infinity
        : Math.max(Math.abs(drawn.x - box.x), Math.abs(drawn.y - box.y))
    }

    test('a shape in a plain frame follows the pointer and stays where it is dropped, its sibling closing up, as one undo step', async ({
      page,
    }) => {
      const { original, center, zoom } = await open(
        page,
        shape('Big', 'width: 160px; height: 80px') +
          shape('Small', 'width: 100px; height: 40px'),
        'Big',
      )
      const big = await boxOf(page, 'Big')
      const small = await boxOf(page, 'Small')

      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await page.mouse.move(center.x + 120, center.y + 40, { steps: 6 })

      // Read with the button down, since the drop alone showed nothing of the drag.
      await expect
        .poll(async () => (await boxOf(page, 'Big')).x)
        .toBeCloseTo(big.x + 120, -0.5)
      expect((await boxOf(page, 'Big')).y).toBeCloseTo(big.y + 40, -0.5)
      expect((await boxOf(page, 'Small')).y).toBeCloseTo(small.y - 80 * zoom, 0)
      expect(await gapTo(page, 'Big')).toBeLessThan(1)
      await expect(page.locator('[data-drop-line]')).toBeHidden()
      expect(read()).toBe(original)
      await page.mouse.up()

      await expect
        .poll(read)
        .toMatch(
          /data-name="Big" style="[^"]*; position: absolute; left: \d+px; top: \d+px"/,
        )
      await expect
        .poll(() => shownHash(page))
        .toBe(createHash('sha256').update(read()).digest('hex'))
      const landed = await boxOf(page, 'Big')
      expect(landed.x).toBeCloseTo(big.x + 120, -0.5)
      expect(landed.y).toBeCloseTo(big.y + 40, -0.5)

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('a child dragged out of a card lands at the pointer in front of it, and one undo returns it', async ({
      page,
    }) => {
      const { original, center } = await open(
        page,
        `<div data-name="Card" style="padding: 16px; width: 240px; background: var(--muted)">${shape('Inner', 'width: 80px; height: 40px')}${shape('Rest', 'height: 40px')}</div>`,
        'Inner',
      )
      const inner = await boxOf(page, 'Inner')

      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await page.mouse.move(center.x + 160, center.y + 30, { steps: 6 })
      await expect
        .poll(() => leftOf(page, 'Inner'))
        .toBeCloseTo(inner.x + 160, -0.5)
      await page.mouse.up()

      await expect
        .poll(read)
        .toMatch(
          /<div data-name="Inner"[^>]*position: absolute[^>]*><\/div>\s*<\/body>/,
        )
      await expect
        .poll(() => leftOf(page, 'Inner'))
        .toBeCloseTo(inner.x + 160, -0.5)
      expect((await boxOf(page, 'Inner')).y).toBeCloseTo(inner.y + 30, -0.5)

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('the outline keeps on a shape through the painted frames of a resize past its own edge and of its release', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        // A resize observer runs past every paint callback, so it reads what that paint shows.
        ;(window as unknown as PaintWindow).onEachPaint = (read) => {
          const probe = document.createElement('i')
          probe.style.cssText =
            'position: fixed; left: -9px; width: 1px; height: 1px'
          document.documentElement.append(probe)
          let at = 0
          let odd = false
          new ResizeObserver(() => read(at)).observe(probe)
          const tick = (now: number) => {
            at = performance.timeOrigin + now
            odd = !odd
            probe.style.width = odd ? '2px' : '1px'
            requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        }
      })
      const { original } = await open(
        page,
        shape(
          'Wide',
          'position: absolute; left: 300px; top: 300px; width: 200px; height: 120px',
        ),
        'Wide',
      )
      const box = await boxOf(page, 'Wide')
      // Each side logs what it paints under the one clock both pages share.
      const outlined = await page.evaluateHandle((ref) => {
        const log: { at: number; left: number; right: number }[] = []
        const frame = document.querySelector(`[data-frame="${ref}"] iframe`)
        ;(window as unknown as PaintWindow).onEachPaint((at) => {
          const line = document.querySelector('[data-element-selection]')
          const origin = frame?.getBoundingClientRect().left ?? 0
          const { left, right } = line?.getBoundingClientRect() ?? {
            left: NaN,
            right: NaN,
          }
          log.push({ at, left: left - origin, right: right - origin })
        })
        return log
      }, HERO)
      const drawn = await hero(page)
        .locator(named('Wide'))
        .evaluateHandle((element) => {
          const log: { at: number; left: number; right: number }[] = []
          ;(window as unknown as PaintWindow).onEachPaint((at) => {
            const { left, right } = element.getBoundingClientRect()
            log.push({ at, left, right })
          })
          return log
        })
      const STEPS = 40
      const zoom = box.width / 200
      const east = { x: box.x + box.width, y: box.y + box.height / 2 }

      await page.mouse.move(east.x, east.y)
      await page.mouse.down()
      await page.mouse.move(box.x - 60, east.y, { steps: STEPS })
      await page.mouse.up()
      await expect.poll(read).not.toBe(original)
      await expect(outline(page).locator('[data-chip]')).toBeVisible()

      // Past the drop by the five paints read below, which the last step of the drag would otherwise fall in.
      const painted = await outlined.evaluate((log) => log.length)
      await expect
        .poll(() => outlined.evaluate((log) => log.length))
        .toBeGreaterThan(painted + 5)

      const shapes = await drawn.jsonValue()
      const frames = (await outlined.jsonValue()).flatMap((line) => {
        const shape = shapes.find(({ at }) => Math.abs(at - line.at) < 4)
        return shape
          ? [
              Math.max(
                Math.abs(line.left / zoom - shape.left),
                Math.abs(line.right / zoom - shape.right),
              ),
            ]
          : []
      })
      expect(frames.length).toBeGreaterThan(STEPS / 2)
      // A blank outline reads as NaN, which fails here.
      expect(frames.filter(Number.isNaN)).toEqual([])
      // An outline drawn from a later push trails every step, while a stray answer can still miss the paint its step named on a loaded machine.
      expect(frames.filter((gap) => gap > 1).length).toBeLessThan(STEPS / 5)
      expect(frames.slice(-5).filter((gap) => gap > 1)).toEqual([])

      await undo(page)

      await expect.poll(read).toBe(original)
    })
  })

  test.describe('where an arrange or a removal leaves elements', () => {
    const shape = (name: string, style: string) =>
      `<div data-name="${name}" style="${style}; width: 60px; height: 30px; background: var(--muted)"></div>`
    const at = (left: number, top: number) =>
      `position: absolute; left: ${left}px; top: ${top}px`

    async function open(page: Page, markup: string) {
      writeFileSync(path(), read().replace('</body>', `${markup}\n  </body>`))
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      await expect(hero(page).locator('h1')).toBeVisible()
      return read()
    }

    async function boxOf(page: Page, name: string) {
      const box = await hero(page)
        .locator(`[data-name="${name}"]`)
        .boundingBox()
      if (!box) throw new Error(`${name} has no box on screen`)
      return box
    }

    test('Align left draws at once, and a distribute after it reads what it wrote', async ({
      page,
    }) => {
      await open(
        page,
        shape('A', at(60, 200)) +
          shape('B', at(200, 250)) +
          shape('C', at(90, 360)),
      )
      const left = (await boxOf(page, 'A')).x
      for (const [name, modifiers] of [
        ['A', []],
        ['B', ['Shift']],
        ['C', ['Shift']],
      ] as const) {
        const { x, y } = await centerOf(page, `[data-name="${name}"]`)
        for (const key of modifiers) await page.keyboard.down(key)
        await page.mouse.click(x, y)
        for (const key of modifiers) await page.keyboard.up(key)
        await expect(
          page
            .getByRole('list', { name: 'Elements of hero' })
            .getByRole('button', { name, exact: true }),
        ).toHaveAttribute('aria-current', 'true')
      }

      // Disabled until the frame has measured all three.
      await expect(
        page.getByRole('button', { name: 'Align left' }),
      ).toBeEnabled()

      await page.keyboard.press('Alt+KeyA')

      await expect
        .poll(async () => [
          (await boxOf(page, 'B')).x,
          (await boxOf(page, 'C')).x,
        ])
        .toEqual([left, left])
      await expect.poll(() => read().match(/left: 60px/g)?.length).toBe(3)

      await expect(
        page.getByRole('button', { name: 'Distribute vertical spacing' }),
      ).toBeEnabled()
      await page.keyboard.press('Control+Alt+KeyV')

      await expect.poll(read).toContain('top: 280px')
      const [a, b, c] = [
        await boxOf(page, 'A'),
        await boxOf(page, 'B'),
        await boxOf(page, 'C'),
      ]
      expect(b.y - a.y).toBeCloseTo(c.y - b.y, 0)
      expect(b.x).toBeCloseTo(left, 0)
    })

    test('Remove container leaves what a placed one held where it drew, as one undo step', async ({
      page,
    }) => {
      const original = await open(
        page,
        `<div data-name="Card" style="${at(60, 200)}; display: flex; gap: 12px; padding: 16px; border: 2px solid">${shape('A', 'flex: none')}<p data-name="Words" style="margin: 0">Two words</p></div>`,
      )
      const before = [await boxOf(page, 'A'), await boxOf(page, 'Words')]
      const { x, y } = await boxOf(page, 'Card')
      await page.mouse.click(x + 6, y + 6)
      await expect(
        page
          .getByRole('list', { name: 'Elements of hero' })
          .getByRole('button', { name: 'Card', exact: true }),
      ).toHaveAttribute('aria-current', 'true')

      await page.keyboard.press('ControlOrMeta+Shift+KeyG')

      await expect.poll(read).not.toContain('data-name="Card"')
      await expect(hero(page).locator('[data-name="Card"]')).toHaveCount(0)
      const after = [await boxOf(page, 'A'), await boxOf(page, 'Words')]
      for (const [index, box] of after.entries()) {
        expect(box.x).toBeCloseTo(before[index]?.x ?? 0, -0.5)
        expect(box.y).toBeCloseTo(before[index]?.y ?? 0, -0.5)
      }
      expect(read().match(/position: absolute/g)).toHaveLength(2)

      await undo(page)

      await expect.poll(read).toBe(original)
    })
  })

  test.describe('a corner drag', () => {
    const TEXT =
      '<p data-name="Note" style="position: absolute; left: 20px; top: 300px; margin: 0; width: fit-content">Words that wrap onto a second line once a corner narrows them</p>'
    const IMAGE =
      '<img data-name="Pic" src="../assets/hero.png" alt="" style="position: absolute; left: 20px; top: 300px; width: 160px; height: 120px">'
    const VIDEO =
      '<video data-name="Clip" src="../assets/demo.mp4" muted style="position: absolute; left: 20px; top: 300px; width: 160px; height: 120px"></video>'
    // Its middle falls in the gap between its children, so a click there picks the container.
    const WRAPPED =
      '<div data-name="Group" style="display: flex; flex-direction: row; gap: 8px; position: absolute; left: 20px; top: 300px"><div data-name="A" style="width: 40px; height: 20px; background: var(--muted)"></div><div data-name="B" style="width: 40px; height: 20px; background: var(--muted)"></div></div>'

    // Drags an added element's south-east corner, answering its start state and the zoom.
    async function dragCorner(
      page: Page,
      markup: string,
      name: string,
      dx: number,
      dy: number,
    ) {
      const assets = join(board.root, 'webapp/assets')
      mkdirSync(assets, { recursive: true })
      writeFileSync(
        join(assets, 'hero.png'),
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64',
        ),
      )
      writeFileSync(join(assets, 'demo.mp4'), 'not a video')
      writeFileSync(path(), read().replace('</body>', `${markup}\n  </body>`))
      const original = read()
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const center = await centerOf(page, `[data-name="${name}"]`)
      const height = await heightOf(page, name)
      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(center.x, center.y)
      await page.keyboard.up('ControlOrMeta')
      const outline = page.locator('[data-element-selection]')
      // The chip draws with the marks, so their count reads settled once it shows.
      await expect(outline.locator('[data-chip]')).toBeVisible()
      const marks = await outline.locator('[data-element-corner]').count()
      const box = await outline.boundingBox()
      if (!box) throw new Error(`${name} draws no outline`)
      const zoom = await liveLayer(page).evaluate(
        (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
      )
      const corner = { x: box.x + box.width, y: box.y + box.height }
      await page.mouse.move(corner.x, corner.y)
      const canvas = liveCanvas(page)
      await expect(canvas).toHaveCSS('cursor', 'nwse-resize')
      await page.mouse.down()
      await page.mouse.move(corner.x + dx, corner.y + dy, { steps: 8 })
      // The drag outruns the mark, and the cursor stays until release.
      await expect(canvas).toHaveCSS('cursor', 'nwse-resize')
      await page.mouse.up()
      return { original, height, zoom, marks }
    }

    /** The named element's height in the hero's own pixels. */
    const heightOf = (page: Page, name: string) =>
      hero(page)
        .locator(`[data-name="${name}"]`)
        .evaluate((element) => element.getBoundingClientRect().height)

    test('on text writes a width alone, so it wraps with its height hugging, and one undo puts it back', async ({
      page,
    }) => {
      const { original, height } = await dragCorner(page, TEXT, 'Note', -80, 60)

      await expect.poll(read).not.toBe(original)
      const [, style = ''] =
        /data-name="Note" style="([^"]*)"/.exec(read()) ?? []
      expect(style).not.toContain('fit-content')
      expect(style).not.toContain('height')
      const width = Number(/width: (\d+)px/.exec(style)?.[1])
      expect(width).toBeGreaterThan(0)
      await expect.poll(() => heightOf(page, 'Note')).toBeGreaterThan(height)
      await expect(
        page.locator('[data-element-selection] [data-chip]'),
      ).toHaveText(`${width} × Hug`)

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('on a wrapped container across writes its width alone, reading W Fixed and H Hug, and one undo puts it back', async ({
      page,
    }) => {
      const { original, marks } = await dragCorner(
        page,
        WRAPPED,
        'Group',
        60,
        0,
      )

      // Its 20px height draws no marks, and the outline's corner still resizes.
      expect(marks).toBe(0)
      await expect.poll(read).not.toBe(original)
      const [, style = ''] =
        /data-name="Group" style="([^"]*)"/.exec(read()) ?? []
      expect(style).toMatch(/; width: \d+px$/)
      expect(style).not.toContain('height')
      await expect(page.getByRole('button', { name: 'Width mode' })).toHaveText(
        'Fixed',
      )
      await expect(
        page.getByRole('button', { name: 'Height mode' }),
      ).toHaveText('Hug')

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('on an image writes its width and height, and one undo puts them back', async ({
      page,
    }) => {
      const { original, zoom, marks } = await dragCorner(
        page,
        IMAGE,
        'Pic',
        80,
        40,
      )

      expect(marks).toBe(4)
      await expect.poll(read).not.toBe(original)
      const [, width, height] =
        /data-name="Pic"[^>]*width: (\d+)px; height: (\d+)px/.exec(read()) ?? []
      expect(Number(width)).toBeCloseTo(160 + 80 / zoom, -0.5)
      expect(Number(height)).toBeCloseTo(120 + 40 / zoom, -0.5)

      await undo(page)

      await expect.poll(read).toBe(original)
    })

    test('on a video writes its width and height, and one undo puts them back', async ({
      page,
    }) => {
      const { original, zoom } = await dragCorner(page, VIDEO, 'Clip', 80, 40)

      await expect.poll(read).not.toBe(original)
      const [, width, height] =
        /data-name="Clip"[^>]*width: (\d+)px; height: (\d+)px/.exec(read()) ??
        []
      expect(Number(width)).toBeCloseTo(160 + 80 / zoom, -0.5)
      expect(Number(height)).toBeCloseTo(120 + 40 / zoom, -0.5)

      await undo(page)

      await expect.poll(read).toBe(original)
    })
  })

  test.describe('a free element', () => {
    const BOX =
      '<div data-name="Box" style="position: absolute; left: 100px; top: 300px; width: 160px; height: 120px; background: var(--muted)"></div>'
    const left = () =>
      Number(/data-name="Box" style="[^"]*left: (-?\d+)px/.exec(read())?.[1])
    /** Whether the Box's left sits within the 2 px a fractional zoom rounds a screen drag by. */
    const leftNear = (expected: number) => () =>
      Math.abs(left() - expected) <= 2

    test.beforeEach(() => {
      writeFileSync(path(), read().replace('</body>', `${BOX}\n  </body>`))
    })

    /** Selects the Box and answers its center on screen and the canvas zoom. */
    async function selectBox(page: Page) {
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      const center = await centerOf(page, '[data-name="Box"]')
      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(center.x, center.y)
      await page.keyboard.up('ControlOrMeta')
      await expect(page.locator('[data-element-selection]')).toBeVisible()
      const zoom = await liveLayer(page).evaluate(
        (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
      )
      return { center, zoom }
    }

    test('a drag released inside keeps its outline at the drop through the reload, never back at the start', async ({
      page,
    }) => {
      const { center, zoom } = await selectBox(page)
      const start = await page.locator('[data-element-selection]').boundingBox()
      if (!start) throw new Error('The Box draws no outline')
      const hash = await shownHash(page)

      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await page.mouse.move(center.x + 200 * zoom, center.y + 100 * zoom, {
        steps: 8,
      })
      // Each animation frame's outline left from the release on, null while none draws.
      await page.evaluate(() => {
        const samples: (number | null)[] = []
        Object.assign(window, { outlineSamples: samples })
        const sample = () => {
          const outline = document.querySelector('[data-element-selection]')
          samples.push(outline ? outline.getBoundingClientRect().x : null)
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
      await page.mouse.up()

      await expect.poll(left).toBe(300)
      await expect.poll(() => shownHash(page)).not.toBe(hash)
      // A few frames past the reload, so the outline's settled draw is sampled too.
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      )
      const samples = await page.evaluate(
        () =>
          (window as unknown as { outlineSamples: (number | null)[] })
            .outlineSamples,
      )
      const drop = start.x + 200 * zoom
      expect(
        samples.filter((x) => x === null || Math.abs(x - drop) > 2),
      ).toEqual([])
    })

    test('a drop keeps the frame loaded with the Box selected, and an inspector edit after it still reloads', async ({
      page,
    }) => {
      const { center, zoom } = await selectBox(page)
      const iframe = page.locator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      const src = await iframe.getAttribute('src')
      const renderedAt = await iframe.getAttribute('data-rendered-at')
      expect(renderedAt).not.toBeNull()
      const hash = await shownHash(page)

      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await page.mouse.move(center.x + 200 * zoom, center.y + 100 * zoom, {
        steps: 8,
      })
      await page.mouse.up()

      await expect.poll(leftNear(300)).toBe(true)
      await expect
        .poll(() => shownHash(page))
        .toBe(createHash('sha256').update(read()).digest('hex'))
      // The src tells a skipped reload apart, since both stamp the same file time.
      await expect(iframe).not.toHaveAttribute(
        'data-rendered-at',
        renderedAt ?? '',
      )
      expect(await shownHash(page)).not.toBe(hash)
      expect(await iframe.getAttribute('src')).toBe(src)
      await expect(page.locator('[data-element-selection]')).toBeVisible()

      const opacity = page.getByRole('textbox', {
        name: 'Opacity',
        exact: true,
      })
      await opacity.fill('50')
      await opacity.press('Enter')

      await expect(iframe).not.toHaveAttribute('src', src ?? '')
      await expect
        .poll(() => shownHash(page))
        .toBe(createHash('sha256').update(read()).digest('hex'))
    })

    test('a drag past the edge leaves a ghost there, which a press grabs to drag the element back', async ({
      page,
    }) => {
      const { center, zoom } = await selectBox(page)

      // 1240 px right puts the Box at 1340 in the 1440 px hero, its last 60 px outside.
      await page.mouse.move(center.x, center.y)
      await page.mouse.down()
      await page.mouse.move(center.x + 1240 * zoom, center.y, { steps: 8 })
      await page.mouse.up()

      await expect.poll(leftNear(1340)).toBe(true)
      const ghost = page.locator('[data-element-ghost]')
      await expect(ghost).toBeVisible()
      const frame = await page.locator(`[data-frame="${HERO}"]`).boundingBox()
      if (!frame) throw new Error('The hero draws no box')
      const label = await frameLabel(page.locator(`[data-frame="${HERO}"]`))
      await page.mouse.click(label.x, label.y)
      await expect(page.locator('[data-element-selection]')).toHaveCount(0)
      await expect(ghost).toBeVisible()
      const grab = { x: frame.x + frame.width + 30 * zoom, y: center.y }

      await page.mouse.move(grab.x, grab.y)
      await page.mouse.down()
      await page.mouse.move(grab.x - 400 * zoom, grab.y, { steps: 8 })
      await page.mouse.up()

      await expect.poll(leftNear(940)).toBe(true)
      await expect(ghost).toHaveCount(0)
    })
  })

  test('a radius, Absolute, and an Alt drop paint the frame in every painted frame after them', async ({
    page,
  }) => {
    const card =
      '<div data-name="Card" style="position: absolute; left: 60px; top: 300px; width: 300px; height: 200px; background: rgb(0, 255, 0)"><div data-name="Inner" style="width: 80px; height: 60px; background: rgb(255, 0, 0)"></div></div>'
    // Laid with no server watching, since a write it hears glows over the card.
    await server.stop()
    writeFileSync(path(), read().replace('</body>', `${card}\n  </body>`))
    server = await serveBoard(board.root)
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const refused: string[] = []
    page.on('console', (message) => {
      if (message.text().includes('postMessage')) refused.push(message.text())
    })
    const drawn = await hero(page).locator('[data-name="Card"]').boundingBox()
    if (!drawn) throw new Error('The hero draws no card')
    // Low in the card, past everything the edits move.
    const bare = {
      x: drawn.x + drawn.width / 2,
      y: drawn.y + drawn.height * 0.9,
    }
    const inner = await centerOf(page, '[data-name="Inner"]')
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(inner.x, inner.y)
    await page.keyboard.up('ControlOrMeta')
    const inspector = page.locator('[data-inspector]')
    const radius = inspector.getByRole('textbox', { name: 'Corner radius' })
    await expect(radius).toBeVisible()

    const painted = [
      await paintedDuring(page, async () => {
        await radius.fill('12')
        await radius.press('Enter')
        await expect.poll(read).toContain('border-radius: 12px')
        await showsFile(page)
      }),
      await paintedDuring(page, async () => {
        await inspector
          .getByRole('button', { name: 'Absolute', exact: true })
          .click()
        await expect
          .poll(read)
          .toMatch(/data-name="Inner" style="[^"]*absolute/)
        await showsFile(page)
      }),
      await paintedDuring(page, async () => {
        await page.mouse.move(inner.x, inner.y)
        await page.keyboard.down('Alt')
        await page.mouse.down()
        await page.mouse.move(drawn.x + drawn.width + 60, inner.y, { steps: 6 })
        await page.mouse.up()
        await page.keyboard.up('Alt')
        await expect.poll(() => read().match(/"Inner"/g)).toHaveLength(2)
        await showsFile(page)
      }),
    ]

    expect(
      painted.map((frames) => [...new Set(colorsAt(frames, bare))]),
    ).toEqual([['0,255,0'], ['0,255,0'], ['0,255,0']])
    expect(refused).toEqual([])
  })
})
