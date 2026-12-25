import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { expect, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { frameLabel, liveLayer } from '../support/canvas'
import { LIVE_PAGE } from '../support/frames'
import { undo } from '../support/history'

const CLI = resolve('dist/cli.js')
const HERO = 'webapp/home/hero'
const run = promisify(execFile)

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The hero element's box once two reads a frame apart agree. A write reloads
 * the frame's iframe, and a read taken mid-reload is null or the box of the
 * document about to be replaced.
 */
async function settledBox(page: Page, selector: string): Promise<Box> {
  const target = page
    .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
    .locator(selector)
  let settled: Box | null = null
  await expect
    .poll(
      async () => {
        const first = await target.boundingBox()
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(done)),
        )
        const second = await target.boundingBox()
        const agree =
          first !== null &&
          second !== null &&
          first.x === second.x &&
          first.y === second.y &&
          first.width === second.width &&
          first.height === second.height
        settled = agree ? second : null
        return agree
      },
      { message: `${selector} has no settled box on screen`, timeout: 10_000 },
    )
    .toBe(true)
  if (!settled) throw new Error(`${selector} has no box on screen`)
  return settled
}

interface Selection {
  frames: string[]
  element: { ref: string; index: number; hash: string; name: string } | null
}

test.describe('selecting an element inside a frame', () => {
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

  /** What `frameboard selection` reports, the way an agent reads it. */
  async function selection(): Promise<Selection> {
    const { stdout } = await run('node', [
      CLI,
      'selection',
      '--json',
      '--root',
      board.root,
    ])
    return (JSON.parse(stdout) as { data: Selection }).data
  }

  /** Cmd-clicks the hero's element matching `selector`, at its center on screen. */
  async function cmdClick(page: Page, selector: string): Promise<void> {
    const box = await settledBox(page, selector)
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.up('ControlOrMeta')
  }

  test('the board, the verb, and edit agree on one element, and an agent write drops it to the frame', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const outline = page.locator('[data-element-selection]')

    await cmdClick(page, 'h1')

    await expect(outline).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Headline', exact: true }),
    ).toHaveAttribute('aria-current', 'true')
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Headline')

    // Tab to the caption, Enter into its command, then Esc twice back to the frame.
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Command')
    await page.keyboard.press('Escape')
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Caption')
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await selection()).element).toBeNull()
    await expect(outline).toBeHidden()
    expect((await selection()).frames).toEqual([HERO])

    await cmdClick(page, 'h1')
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Headline')
    const { element } = await selection()
    const edit = await run('node', [
      CLI,
      'edit',
      element?.ref ?? '',
      '--index',
      String(element?.index),
      '--hash',
      element?.hash ?? '',
      '--text',
      'Ship it',
      '--json',
      '--root',
      board.root,
    ])

    expect(JSON.parse(edit.stdout)).toMatchObject({ ok: true })
    await expect(
      page.frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`).locator('h1'),
    ).toHaveText('Ship it')
    await expect(outline).toBeHidden()
    await expect.poll(async () => (await selection()).element).toBeNull()
    expect((await selection()).frames).toEqual([HERO])
  })

  test('Delete takes the selected element out of the file, and undo brings it back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)

    await cmdClick(page, 'h1')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page.keyboard.press('Delete')

    await expect.poll(read).not.toContain('data-name="Headline"')
    expect(read()).toContain('data-name="Caption"')

    await undo(page)

    await expect.poll(read).toContain('<h1 data-name="Headline">hero</h1>')
  })

  test('a headline emptied in place leaves the file, and one undo brings it back with its word', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const headline = page
      .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .locator('h1')

    await cmdClick(page, 'h1')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(headline).toBeFocused()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Escape')

    await expect.poll(read).not.toContain('data-name="Headline"')
    expect(read()).toContain('data-name="Caption"')

    await undo(page)

    await expect.poll(read).toContain('<h1 data-name="Headline">hero</h1>')
  })

  /** Headline and Caption in the order the hero's file holds them. */
  function order(): string[] {
    const html = readFileSync(join(board.root, `${HERO}.html`), 'utf8')
    return html.indexOf('data-name="Headline"') <
      html.indexOf('data-name="Caption"')
      ? ['Headline', 'Caption']
      : ['Caption', 'Headline']
  }

  test('a Layers row dragged above its sibling moves the element in the file, and undo puts it back', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    await page
      .getByRole('button', { name: 'Show the elements of hero' })
      .click()
    const elements = page.getByRole('list', { name: 'Elements of hero' })
    const headline = elements.getByRole('button', {
      name: 'Headline',
      exact: true,
    })
    const box = await headline.boundingBox()
    if (!box) throw new Error('The Headline row has no box on screen')

    await elements
      .getByRole('button', { name: 'Caption', exact: true })
      .dragTo(headline, { targetPosition: { x: box.width / 2, y: 2 } })

    await expect.poll(order).toEqual(['Caption', 'Headline'])
    await expect(elements.locator('[aria-current="true"]')).toHaveText(
      'Caption',
    )

    await undo(page)

    await expect.poll(order).toEqual(['Headline', 'Caption'])
  })

  test('a container’s last Layers row dragged left of its icon lands after the container, and undo puts it back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    writeFileSync(
      path,
      '<!doctype html><html><head><meta charset="utf-8"><title>hero</title></head><body style="margin: 0; padding: 40px"><div data-name="Card" style="padding: 20px"><h1 data-name="Headline">hero</h1><p data-name="Body">text</p></div></body></html>',
    )
    const original = read()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    await page
      .getByRole('button', { name: 'Show the elements of hero' })
      .click()
    await page.getByRole('button', { name: 'Show what Card holds' }).click()
    const rows = page.getByRole('list', { name: 'Elements of hero' })
    const body = rows.getByRole('listitem').filter({ hasText: 'Body' })
    const box = await body.boundingBox()
    if (!box) throw new Error('The Body row has no box on screen')

    // In the row's lower half, left of its icon though right of its indent, so it lands one level out.
    await body.dragTo(body, {
      targetPosition: { x: 44, y: box.height - 2 },
    })

    await expect.poll(read).toMatch(/<\/div><p data-name="Body">/)
    await expect(rows.getByRole('listitem')).toHaveText([
      'Card',
      'Headline',
      'Body',
    ])

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('a hidden container and a locked heading keep across a reload, and the lock sends a press past the heading', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    writeFileSync(
      path,
      '<!doctype html><html><head><meta charset="utf-8"><title>hero</title></head><body style="margin: 0; padding: 40px"><script>1</script><section data-name="Card" style="padding: 20px"><h1 data-name="Headline">hero</h1></section><div data-name="Row" style="display: flex; gap: 8px"><b>one</b><b>two</b></div></body></html>',
    )
    const original = read()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const frame = page.frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
    const rows = page.getByRole('list', { name: 'Elements of hero' })
    const open = async () => {
      await page
        .getByRole('button', { name: 'Show the elements of hero' })
        .click()
      await page.getByRole('button', { name: 'Show what Card holds' }).click()
    }
    await open()
    await expect(rows.getByRole('listitem')).toHaveText([
      'Card',
      'Headline',
      'Row',
    ])

    await rows.getByRole('button', { name: 'Hide Row' }).click()

    await expect(frame.locator('div')).toBeHidden()
    await expect(rows.getByRole('button', { name: 'Show Row' })).toBeVisible()
    await rows.getByRole('button', { name: 'Lock Headline' }).click()
    await expect.poll(read).toContain('data-locked=""')

    await page.reload()
    await open()

    await expect(
      rows.getByRole('button', { name: 'Show Row' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      rows.getByRole('button', { name: 'Unlock Headline' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(frame.locator('div')).toBeHidden()

    await cmdClick(page, 'h1')
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Card')
    await rows.getByRole('button', { name: 'Headline', exact: true }).click()
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Headline')

    await rows.getByRole('button', { name: 'Unlock Headline' }).click()
    await rows.getByRole('button', { name: 'Show Row' }).click()
    await expect(frame.locator('div')).toBeVisible()
    await expect.poll(read).toBe(original)
  })

  test('Alt+Shift+ArrowDown moves the selected element below its sibling, and undo puts it back', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)

    await cmdClick(page, 'h1')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page.keyboard.press('Alt+Shift+ArrowDown')

    await expect.poll(order).toEqual(['Caption', 'Headline'])
    await expect(page.getByRole('button', { name: /^Undo/ })).toBeEnabled()

    await undo(page)

    await expect.poll(order).toEqual(['Headline', 'Caption'])
  })

  test('a double-click steps one level per press and types only into text already selected, Shift+Enter climbs back, and Enter types', async ({
    page,
  }) => {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const command = page
      .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .locator('code')
    const box = await settledBox(page, 'code')
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const selected = async () => (await selection()).element?.name ?? null

    // A click picks the frame's own child, and each double-click steps one level below it.
    await page.mouse.click(center.x, center.y)
    await expect.poll(selected).toBe('Caption')
    await page.mouse.dblclick(center.x, center.y)
    await expect.poll(selected).toBe('Command')
    await expect(command).not.toBeFocused()
    await page.mouse.dblclick(center.x, center.y)
    await expect(command).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(command).not.toBeFocused()
    await expect.poll(selected).toBe('Command')
    await page.keyboard.press('Shift+Enter')
    await expect.poll(selected).toBe('Caption')
    await page.keyboard.press('Shift+Enter')
    await expect.poll(selected).toBeNull()
    expect((await selection()).frames).toEqual([HERO])

    await cmdClick(page, 'code')
    await expect.poll(selected).toBe('Command')
    await page.keyboard.press('Enter')
    await expect(command).toBeFocused()
  })

  test('a click on the sibling of a double-clicked rectangle selects that sibling, outline and inspector both', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(
        '</body>',
        '<div data-name="Left" style="position: absolute; left: 20px; top: 300px; width: 80px; height: 60px; background: var(--muted)"></div><div data-name="Right" style="position: absolute; left: 160px; top: 300px; width: 80px; height: 60px; background: var(--muted)"></div>\n  </body>',
      ),
    )
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const left = await settledBox(page, '[data-name="Left"]')
    const right = await settledBox(page, '[data-name="Right"]')
    const outline = page.locator('[data-element-selection]')

    await page.mouse.dblclick(left.x + left.width / 2, left.y + left.height / 2)
    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Left')
    await page.mouse.click(
      right.x + right.width / 2,
      right.y + right.height / 2,
    )

    await expect
      .poll(async () => (await selection()).element?.name)
      .toBe('Right')
    await expect(outline).toHaveCount(1)
    const drawn = await outline.boundingBox()
    expect(drawn?.x).toBeCloseTo(right.x, -0.5)
    expect(drawn?.width).toBeCloseTo(right.width, -0.5)
    await expect(
      page.getByRole('button', { name: 'Right', exact: true }),
    ).toHaveAttribute('aria-current', 'true')
  })

  /** Writes a row holding two boxes into the hero, under its caption. */
  function addRow(): void {
    const path = join(board.root, `${HERO}.html`)
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(
        '</body>',
        '<div data-name="Row" style="display: flex; gap: 40px; padding: 10px"><div data-name="Left" style="width: 80px; height: 60px; background: var(--muted)"></div><div data-name="Right" style="width: 80px; height: 60px; background: var(--muted)"></div></div>\n  </body>',
      ),
    )
  }

  const centerOf = (box: Box) => ({
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
  })

  test("a click picks the frame's own child, a sibling click stays at the depth a double-click reached, and a drag on the bare body moves nothing", async ({
    page,
  }) => {
    addRow()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const left = centerOf(await settledBox(page, '[data-name="Left"]'))
    const right = centerOf(await settledBox(page, '[data-name="Right"]'))
    const hero = page.locator(`[data-frame="${HERO}"]`)
    const frame = await hero.boundingBox()
    if (!frame) throw new Error('The hero has no box on screen')
    const layout = join(board.root, 'webapp/home/layout.json')
    const before = readFileSync(layout, 'utf8')
    const name = async () => (await selection()).element?.name ?? null

    // Below every element, on the body's own padding.
    const bare = { x: frame.x + frame.width / 2, y: frame.y + frame.height - 6 }
    await page.mouse.move(bare.x, bare.y)
    await page.mouse.down()
    await page.mouse.move(bare.x + 80, bare.y - 60, { steps: 6 })
    await expect(page.locator('[data-marquee]')).toBeHidden()
    await page.mouse.up()
    // A later click on the label bounds the wait, since a move would write first.
    const label = await frameLabel(hero)
    await page.mouse.click(label.x, label.y)
    await expect.poll(async () => (await selection()).frames).toEqual([HERO])
    expect(readFileSync(layout, 'utf8')).toBe(before)
    expect(await hero.boundingBox()).toEqual(frame)

    await page.mouse.click(left.x, left.y)
    await expect.poll(name).toBe('Row')
    await page.mouse.dblclick(left.x, left.y)
    await expect.poll(name).toBe('Left')
    await page.mouse.click(right.x, right.y)
    await expect.poll(name).toBe('Right')
  })

  test.describe('click, drag, resize, and click the sibling', () => {
    const SHAPE =
      'position: absolute; top: 300px; width: 120px; height: 90px; background: var(--muted)'
    const path = () => join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path(), 'utf8')
    const outline = (page: Page) => page.locator('[data-element-selection]')
    const live = (page: Page) =>
      page.locator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)

    /** One of a shape's inline lengths in the file, in pixels. */
    const length = (shape: 'A' | 'B', property: string) =>
      Number(
        new RegExp(
          `data-name="${shape}" style="[^"]*\\b${property}: (-?[\\d.]+)px`,
        ).exec(read())?.[1],
      )

    test.beforeEach(async ({ page }) => {
      writeFileSync(
        path(),
        read().replace(
          '</body>',
          `<div data-name="A" style="${SHAPE}; left: 20px"></div><div data-name="B" style="${SHAPE}; left: 180px"></div>\n  </body>`,
        ),
      )
      await page.goto(await server.ticketUrl())
      await page.goto(`${server.url}/p/webapp/home`)
      await settledBox(page, '[data-name="B"]')
    })

    const zoomOf = (page: Page) =>
      liveLayer(page).evaluate(
        (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
      )

    /** Drags from a screen point by an offset in the frame's own pixels. */
    async function drag(
      page: Page,
      from: { x: number; y: number },
      dx: number,
      dy: number,
    ): Promise<void> {
      const zoom = await zoomOf(page)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x + dx * zoom, from.y + dy * zoom, {
        steps: 8,
      })
      await page.mouse.up()
    }

    /** The one outline sits on the shape as the frame draws it, so the screen agrees with the file. */
    async function outlines(page: Page, shape: 'A' | 'B'): Promise<void> {
      await expect
        .poll(async () => {
          const own = await settledBox(page, `[data-name="${shape}"]`)
          const drawn = await outline(page).boundingBox()
          return (
            drawn !== null &&
            Math.abs(drawn.x - own.x) < 2 &&
            Math.abs(drawn.y - own.y) < 2 &&
            Math.abs(drawn.width - own.width) < 2
          )
        })
        .toBe(true)
      await expect(
        page.getByRole('button', { name: shape, exact: true }),
      ).toHaveAttribute('aria-current', 'true')
    }

    /** Within the 2 px a fractional zoom rounds a screen drag by. */
    const near = (shape: 'A' | 'B', property: string, expected: number) => () =>
      Math.abs(length(shape, property) - expected) <= 2

    async function coreLoop(page: Page): Promise<void> {
      const layout = readFileSync(
        join(board.root, 'webapp/home/layout.json'),
        'utf8',
      )
      const left = length('B', 'left')
      const width = length('B', 'width')
      const b = centerOf(await settledBox(page, '[data-name="B"]'))

      await page.mouse.click(b.x, b.y)
      await outlines(page, 'B')

      await drag(page, b, 40, 30)
      await expect.poll(near('B', 'left', left + 40)).toBe(true)
      await outlines(page, 'B')

      const corner = await page
        .locator('[data-element-corner]')
        .nth(3)
        .boundingBox()
      if (!corner) throw new Error('B draws no corner marks')
      await drag(page, centerOf(corner), 30, 20)
      await expect.poll(near('B', 'width', width + 30)).toBe(true)
      await outlines(page, 'B')

      const a = centerOf(await settledBox(page, '[data-name="A"]'))
      await page.mouse.click(a.x, a.y)
      await outlines(page, 'A')
      expect(length('A', 'left')).toBe(20)
      expect(
        readFileSync(join(board.root, 'webapp/home/layout.json'), 'utf8'),
      ).toBe(layout)
    }

    /** Clicks A and types an Opacity, which keeps focus in its field. */
    async function typeOpacity(page: Page, value: string): Promise<void> {
      const a = centerOf(await settledBox(page, '[data-name="A"]'))
      await page.mouse.click(a.x, a.y)
      await outlines(page, 'A')
      const opacity = page.getByRole('textbox', {
        name: 'Opacity',
        exact: true,
      })
      await opacity.fill(value)
      await opacity.press('Enter')
      await expect.poll(read).toContain(`opacity: 0.${value[0]}`)
      await expect(opacity).toBeFocused()
      await expect
        .poll(() =>
          hero(page)
            .locator('style[data-frameboard]')
            .getAttribute('data-hash'),
        )
        .toBe(createHash('sha256').update(read()).digest('hex'))
    }

    const hero = (page: Page) =>
      page.frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)

    test('land on the shape after an inspector field keeps focus, a first drag included', async ({
      page,
    }) => {
      await typeOpacity(page, '90')
      await coreLoop(page)

      await typeOpacity(page, '80')
      const left = length('B', 'left')
      const b = centerOf(await settledBox(page, '[data-name="B"]'))
      await drag(page, b, 30, 0)

      await expect.poll(near('B', 'left', left + 30)).toBe(true)
      await outlines(page, 'B')
    })

    test('land on the shape after an undo', async ({ page }) => {
      const original = read()
      const b = centerOf(await settledBox(page, '[data-name="B"]'))
      await drag(page, b, 60, 0)
      await expect.poll(near('B', 'left', 240)).toBe(true)
      await undo(page)
      await expect.poll(read).toBe(original)

      await coreLoop(page)
    })

    test('land on the shape after an agent reloads the frame', async ({
      page,
    }) => {
      const a = centerOf(await settledBox(page, '[data-name="A"]'))
      await page.mouse.click(a.x, a.y)
      await outlines(page, 'A')
      writeFileSync(path(), read().replace('>hero</h1>', '>Reloaded</h1>'))
      await expect(hero(page).locator('h1')).toHaveText('Reloaded')

      await coreLoop(page)
    })

    test('land on the shape after a pan away and back with a text open', async ({
      page,
    }) => {
      const text = centerOf(await settledBox(page, 'h1'))
      await page.mouse.dblclick(text.x, text.y)
      await expect(
        page.getByRole('button', { name: 'Headline', exact: true }),
      ).toHaveAttribute('aria-current', 'true')
      await expect(outline(page)).toBeVisible()
      await page.mouse.dblclick(text.x, text.y)
      await expect(hero(page).locator('h1')).toBeFocused()

      await page.mouse.wheel(0, 6000)
      await expect(live(page)).toHaveCount(0)
      await page.mouse.wheel(0, -6000)
      await expect(live(page)).toHaveCount(1)

      await coreLoop(page)
    })

    test('a second drag pressed as the first is dropped starts from that drop', async ({
      page,
    }) => {
      const b = centerOf(await settledBox(page, '[data-name="B"]'))
      const zoom = await zoomOf(page)
      await page.mouse.click(b.x, b.y)
      await outlines(page, 'B')

      await drag(page, b, 40, 0)
      await drag(page, { x: b.x + 40 * zoom, y: b.y }, 40, 0)

      await expect.poll(near('B', 'left', 260)).toBe(true)
      await outlines(page, 'B')
    })
  })

  test('a hover outlines what a click would pick and tints its Layers row, and draws nothing while a drag runs', async ({
    page,
  }) => {
    addRow()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const left = centerOf(await settledBox(page, '[data-name="Left"]'))
    const right = centerOf(await settledBox(page, '[data-name="Right"]'))
    const row = await settledBox(page, '[data-name="Row"]')
    const mark = page.locator('[data-element-hover]')
    const layers = (name: string) =>
      page.getByRole('button', { name, exact: true })

    await page.mouse.move(left.x, left.y)
    await expect(mark).toBeVisible()
    const outlined = await mark.boundingBox()
    expect(Math.round(outlined?.width ?? 0)).toBe(Math.round(row.width))

    // Stepped in to Right, a hover on its sibling marks the sibling and tints its row.
    await page.mouse.click(right.x, right.y)
    await page.mouse.dblclick(right.x, right.y)
    await expect(layers('Right')).toHaveAttribute('aria-current', 'true')
    // The pointer still rests on Right, which the step selected, so nothing else stays marked.
    await expect(mark).toHaveCount(0)
    // The tint sits on the row's list item, around its name button.
    const tint = () =>
      layers('Left').evaluate(
        (node) => getComputedStyle(node.closest('li') ?? node).backgroundColor,
      )
    const resting = await tint()
    await page.mouse.move(left.x, left.y)
    await expect.poll(tint).not.toBe(resting)
    await expect(mark).toBeVisible()

    const label = await frameLabel(page.locator(`[data-frame="${HERO}"]`))
    await page.mouse.move(label.x, label.y)
    await page.mouse.down()
    await page.mouse.move(left.x, left.y, { steps: 6 })
    await expect(mark).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  })

  test('Absolute places an element in a static parent as two start tags, and one undo takes both back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    const original = read()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)

    await cmdClick(page, 'code')
    await expect(page.locator('[data-element-selection]')).toBeVisible()
    await page
      .getByRole('group', { name: 'Placement' })
      .getByRole('button', { name: 'Absolute', exact: true })
      .click()

    // The caption keeps hugging what stays in its flow, so only its position is written.
    await expect
      .poll(read)
      .toContain('<p data-name="Caption" style="position: relative">')
    expect(read()).toMatch(
      /<code data-name="Command" style="font-family: var\(--font-mono\); position: absolute; left: \d+px; top: \d+px[^"]*">/,
    )
    await expect(
      page.getByRole('textbox', { name: 'X position in its parent' }),
    ).toBeVisible()

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('Shift-click selects two elements, Absolute places both, and one undo takes them back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    const original = read()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const outlines = page.locator('[data-element-selection]')

    await cmdClick(page, 'h1')
    await expect(outlines).toHaveCount(1)
    const caption = await page
      .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .locator('p')
      .boundingBox()
    if (!caption) throw new Error('the caption has no box on screen')
    await page.keyboard.down('Shift')
    await page.mouse.click(
      caption.x + caption.width / 2,
      caption.y + caption.height / 2,
    )
    await page.keyboard.up('Shift')

    await expect(outlines).toHaveCount(2)
    await expect(
      page.getByRole('heading', { name: '2 elements' }),
    ).toBeVisible()
    await page
      .getByRole('group', { name: 'Placement' })
      .getByRole('button', { name: 'Absolute', exact: true })
      .click()

    await expect.poll(() => read().match(/position: absolute/g)).toHaveLength(2)
    await expect(outlines).toHaveCount(2)

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('a drag on one of two free elements moves both by as far in the file, and one undo puts both back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    /** The `left` and `top` the first `<tag>` in the file states, in pixels. */
    const offsets = (tag: string) => {
      const style = new RegExp(`<${tag}\\b[^>]*style="([^"]*)"`).exec(
        read(),
      )?.[1]
      const px = (side: string) =>
        Number(
          new RegExp(`(?:^|;)\\s*${side}:\\s*(-?[\\d.]+)px`).exec(
            style ?? '',
          )?.[1],
        )
      return { left: px('left'), top: px('top') }
    }
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)

    await cmdClick(page, 'h1')
    const caption = await settledBox(page, 'p')
    await page.keyboard.down('Shift')
    await page.mouse.click(
      caption.x + caption.width / 2,
      caption.y + caption.height / 2,
    )
    await page.keyboard.up('Shift')
    await page
      .getByRole('group', { name: 'Placement' })
      .getByRole('button', { name: 'Absolute', exact: true })
      .click()
    await expect.poll(() => read().match(/position: absolute/g)).toHaveLength(2)
    const placed = read()
    const before = { h1: offsets('h1'), p: offsets('p') }
    expect(
      Number.isFinite(before.h1.left) && Number.isFinite(before.p.left),
    ).toBe(true)
    await expect(page.locator('[data-element-group]')).toBeVisible()

    const headline = await settledBox(page, 'h1')
    const from = {
      x: headline.x + headline.width / 2,
      y: headline.y + headline.height / 2,
    }
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 6 })
    await page.mouse.up()

    await expect.poll(() => offsets('h1').left).not.toBe(before.h1.left)
    const after = { h1: offsets('h1'), p: offsets('p') }
    const moved = (tag: 'h1' | 'p') => ({
      x: after[tag].left - before[tag].left,
      y: after[tag].top - before[tag].top,
    })
    expect(moved('h1').x).toBeGreaterThan(0)
    expect(moved('p')).toEqual(moved('h1'))
    await expect(page.locator('[data-element-selection]')).toHaveCount(2)

    await undo(page)

    await expect.poll(read).toBe(placed)
  })

  test('an Alt drag of the headline in a plain frame lands one Absolute copy where it was drawn and keeps the original, and one undo takes it back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    const original = read()
    const headlines = () => read().match(/data-name="Headline"/g)?.length ?? 0
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)

    await cmdClick(page, 'h1')
    const headline = await settledBox(page, 'h1')
    const caption = await settledBox(page, 'p')
    const from = {
      x: headline.x + headline.width / 2,
      y: headline.y + headline.height / 2,
    }
    await page.mouse.move(from.x, from.y)
    await page.keyboard.down('Alt')
    await page.mouse.down()
    await page.mouse.move(from.x, caption.y + caption.height + 40, { steps: 6 })
    await page.mouse.up()
    await page.keyboard.up('Alt')

    await expect.poll(headlines).toBe(2)
    expect(read()).toMatch(
      /<h1 data-name="Headline" style="position: absolute;[^"]*">hero<\/h1>\s*<\/body>/,
    )
    const copy = page
      .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .locator('h1')
      .last()
    await expect
      .poll(async () => (await copy.boundingBox())?.y)
      .toBeCloseTo(headline.y + caption.y + caption.height + 40 - from.y, -0.5)
    expect(read().indexOf('data-name="Headline"')).toBe(
      original.indexOf('data-name="Headline"'),
    )

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('an Alt drag copies several shapes, and a drop over another frame moves them into it, each one undo', async ({
    page,
  }) => {
    const ABOUT = 'webapp/home/about'
    const file = (ref: string) => join(board.root, `${ref}.html`)
    const read = (ref: string) => readFileSync(file(ref), 'utf8')
    const shapes = (ref: string) =>
      read(ref).match(/data-name="(?:Red|Gold|Blue)"/g)?.length ?? 0
    const draw = (body: string) =>
      `<!doctype html>\n<html lang="en">\n  <head></head>\n  <body style="margin: 0; background: white">${body}</body>\n</html>\n`
    const shape = (name: string, top: number) =>
      `<div data-name="${name}" style="position: absolute; left: 40px; top: ${top}px; width: 80px; height: 50px; background: ${name.toLowerCase()}"></div>`
    writeFileSync(
      file(HERO),
      draw(shape('Red', 40) + shape('Gold', 120) + shape('Blue', 200)),
    )
    writeFileSync(file(ABOUT), draw(''))
    const box = { y: 0, width: 390, height: 400, hidden: false, locked: false }
    writeFileSync(
      join(board.root, 'webapp/home/layout.json'),
      JSON.stringify({
        version: 1,
        frames: {
          hero: { ...box, x: 0, order: 0 },
          about: { ...box, x: 470, order: 1 },
        },
      }),
    )
    const [original, empty] = [read(HERO), read(ABOUT)]
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const center = async (name: string) => {
      const { x, y, width, height } = await settledBox(
        page,
        `[data-name="${name}"]`,
      )
      return { x: x + width / 2, y: y + height / 2 }
    }

    const red = await center('Red')
    await page.mouse.click(red.x, red.y)
    await expect(page.locator('[data-element-selection]')).toHaveCount(1)
    await page.keyboard.down('Shift')
    for (const name of ['Gold', 'Blue']) {
      const { x, y } = await center(name)
      await page.mouse.click(x, y)
    }
    await page.keyboard.up('Shift')
    await expect(page.locator('[data-element-selection]')).toHaveCount(3)

    await page.mouse.move(red.x, red.y)
    await page.mouse.down()
    await page.keyboard.down('Alt')
    await page.mouse.move(red.x + 100, red.y, { steps: 8 })
    await expect(page.locator('[data-drag-picture]')).toHaveCount(3)
    expect(await center('Red')).toEqual(red)
    await page.mouse.up()
    await page.keyboard.up('Alt')

    await expect.poll(() => shapes(HERO)).toBe(6)
    await expect(page.locator('[data-element-selection]')).toHaveCount(3)
    const copied = read(HERO)

    // The copies stay selected, so the next drag takes them alone.
    const about = await page.locator(`[data-frame="${ABOUT}"]`).boundingBox()
    if (!about) throw new Error('the second frame has no box on screen')
    await page.mouse.move(red.x + 100, red.y)
    await page.mouse.down()
    await page.mouse.move(about.x + about.width / 2, about.y + 60, { steps: 8 })
    await page.mouse.up()

    await expect.poll(() => [shapes(HERO), shapes(ABOUT)]).toEqual([3, 3])
    await expect(page.locator('[data-element-selection]')).toHaveCount(3)
    await expect(page.locator('[data-element-ghost]')).toHaveCount(0)

    await undo(page)
    await expect.poll(() => [read(HERO), read(ABOUT)]).toEqual([copied, empty])
    await undo(page)
    await expect.poll(() => read(HERO)).toBe(original)
  })

  test('Shift+A wraps two selected elements in one flow container, and one undo takes it back', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    const original = read()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)

    await cmdClick(page, 'h1')
    await expect(page.locator('[data-element-selection]')).toHaveCount(1)
    const caption = await settledBox(page, 'p')
    await page.keyboard.down('Shift')
    await page.mouse.click(
      caption.x + caption.width / 2,
      caption.y + caption.height / 2,
    )
    await page.keyboard.up('Shift')
    await expect(page.locator('[data-element-selection]')).toHaveCount(2)
    await page.keyboard.press('Shift+A')

    await expect
      .poll(read)
      .toMatch(
        /<div data-name="Container" style="display: flex; flex-direction: column; gap: 0px">\s*<h1 data-name="Headline">hero<\/h1>\s*<p data-name="Caption">/,
      )
    await expect(page.locator('[data-element-selection]')).toHaveCount(1)
    await expect(
      page
        .getByRole('list', { name: 'Elements of hero' })
        .getByRole('button', { name: 'Container', exact: true }),
    ).toBeVisible()

    await undo(page)

    await expect.poll(read).toBe(original)
  })

  test('a marquee from the selected frame’s bare body selects what it touches, and Delete takes them out', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    const hero = page.locator(`[data-frame="${HERO}"]`)
    const box = await hero.boundingBox()
    if (!box) throw new Error('the hero has no box on screen')
    const headline = await page
      .frameLocator(`[data-frame="${HERO}"] ${LIVE_PAGE}`)
      .locator('h1')
      .boundingBox()
    if (!headline) throw new Error('the headline has no box on screen')
    const bare = { x: box.x + box.width / 2, y: box.y + box.height - 8 }

    const label = await frameLabel(hero)
    await page.mouse.click(label.x, label.y)
    await page
      .getByRole('button', { name: 'Show the elements of hero' })
      .click()
    await expect(
      page.getByRole('list', { name: 'Elements of hero' }),
    ).toBeVisible()
    await page.mouse.move(bare.x, bare.y)
    await page.mouse.down()
    await page.mouse.move(bare.x - 20, headline.y + 2, { steps: 4 })
    await page.mouse.up()

    await expect(page.locator('[data-element-selection]')).toHaveCount(2)
    await page.keyboard.press('Delete')

    await expect.poll(read).not.toContain('data-name="Headline"')
    expect(read()).not.toContain('data-name="Caption"')
    await undo(page)
    await expect.poll(read).toContain('data-name="Headline"')
    expect(read()).toContain('data-name="Caption"')
  })

  test('a note pinned on an element stays on it through a fill change and an insert before it, and through both undos', async ({
    page,
  }) => {
    const path = join(board.root, `${HERO}.html`)
    const read = () => readFileSync(path, 'utf8')
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/webapp/home`)
    // The basic board pins its second note on the hero's h1, at index 5.
    const pin = page.getByRole('button', { name: 'Note 2 on hero' })
    await expect(pin).toHaveAttribute('data-note-element', '5')

    await cmdClick(page, 'h1')
    await page.getByRole('button', { name: 'Fill token' }).click()
    await page
      .getByRole('list', { name: 'Fill tokens' })
      .getByRole('button', { name: 'accent' })
      .click()
    await expect.poll(read).toContain('color: var(--accent)')
    await expect(pin).toHaveAttribute('data-note-element', '5')

    const headline = await settledBox(page, 'h1')
    // A Divider joins the flow, where a free shape would land last in the body.
    await page.keyboard.press('l')
    // In the body's padding just above the headline, so the gap before it.
    await page.mouse.click(headline.x + headline.width / 2, headline.y - 4)
    await expect.poll(read).toContain('data-name="Divider"')
    await expect(pin).toHaveAttribute('data-note-element', '6')

    await undo(page)
    await expect.poll(read).not.toContain('data-name="Divider"')
    await expect(pin).toHaveAttribute('data-note-element', '5')

    await undo(page)
    await expect.poll(read).not.toContain('color: var(--accent)')
    await expect(pin).toHaveAttribute('data-note-element', '5')
  })
})
