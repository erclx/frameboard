import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { frameLabel, liveLayer } from '../support/canvas'
import { framePages, framesLoaded, LIVE_PAGE } from '../support/frames'
import { undo } from '../support/history'

test.describe('page structure by hand, and its undo', () => {
  let board: FixtureBoard
  let server: BoardServer

  const at = (path: string) => join(board.root, path)
  const pageOrder = () =>
    (
      JSON.parse(readFileSync(at('studio/project.json'), 'utf8')) as {
        pages: string[]
      }
    ).pages

  test.beforeEach(async () => {
    board = copyFixtureBoard('live')
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    await server.stop()
    board.cleanup()
  })

  /** Opens the board through a ticket and waits for the add button to light, which needs write access. */
  async function openAsWriter(page: Page): Promise<void> {
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/studio/home`)
    await expect(
      page.getByRole('button', { name: 'Add page' }),
    ).not.toHaveAttribute('aria-disabled')
  }

  function pageLink(page: Page, name: string) {
    return page
      .getByRole('navigation', { name: 'Pages' })
      .getByRole('link', { name, exact: true })
  }

  test('adds a page after the current one, and undo takes it away', async ({
    page,
  }) => {
    await openAsWriter(page)

    await page.getByRole('button', { name: 'Add page' }).click()
    await expect(
      page.getByRole('textbox', { name: /Rename page/ }),
    ).toBeFocused()
    await page.keyboard.press('Escape')

    expect(pageOrder()).toEqual(['home', 'page-3', 'pricing'])
    await expect(page).toHaveURL(/\/p\/studio\/page-3$/)

    await undo(page)

    await expect.poll(() => existsSync(at('studio/page-3'))).toBe(false)
    expect(pageOrder()).toEqual(['home', 'pricing'])
    await expect(page).toHaveURL(/\/p\/studio\/home$/)
  })

  test('renames the page on the canvas, and undo brings the old name back', async ({
    page,
  }) => {
    await openAsWriter(page)

    await pageLink(page, 'home').dblclick()
    await page.keyboard.type('start')
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/\/p\/studio\/start$/)
    expect(existsSync(at('studio/start/hero.html'))).toBe(true)

    await undo(page)

    await expect(page).toHaveURL(/\/p\/studio\/home$/)
    expect(existsSync(at('studio/home/hero.html'))).toBe(true)
    expect(pageOrder()).toEqual(['home', 'pricing'])
  })

  const canvasFrames = (page: Page) =>
    framePages(page, `[data-frame] ${LIVE_PAGE}`)

  // Marks each frame's window, so a later read tells a kept iframe from a reloaded one.
  async function markFrames(page: Page): Promise<number> {
    await expect(page.locator(`[data-frame] ${LIVE_PAGE}`)).toHaveCount(2)
    await expect
      .poll(() => framesLoaded(page, `[data-frame] ${LIVE_PAGE}`))
      .toBe(true)
    const frames = await canvasFrames(page)
    for (const frame of frames) {
      await frame?.evaluate(() => Object.assign(window, { kept: true }))
    }
    return frames.length
  }

  /** How many frames on the canvas still hold the mark `markFrames` set. */
  async function keptFrames(page: Page): Promise<number> {
    const kept = await Promise.all(
      (await canvasFrames(page)).map((frame) =>
        frame?.evaluate(() => 'kept' in window).catch(() => false),
      ),
    )
    return kept.filter(Boolean).length
  }

  /** The `src` of every frame on the canvas, which a reload changes at once. */
  function frameSources(page: Page): Promise<(string | null)[]> {
    return page
      .locator(`[data-frame] ${LIVE_PAGE}`)
      .evaluateAll((all) => all.map((frame) => frame.getAttribute('src')))
  }

  // Records live messages ahead of the board, so a test can wait out a whole batch.
  async function recordLive(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const read: string[] = []
      Object.assign(window, { liveRead: read })
      window.WebSocket = class extends window.WebSocket {
        constructor(...args: ConstructorParameters<typeof WebSocket>) {
          super(...args)
          this.addEventListener('message', (event) => {
            read.push(String(event.data))
          })
        }
      }
    })
  }

  /** How many live messages the page has read, taken before an action so its batch is never missed. */
  function liveRead(page: Page): Promise<number> {
    return page.evaluate(
      () => (window as unknown as { liveRead: string[] }).liveRead.length,
    )
  }

  // Waits for the rename's patch, then holds while its reloads, sent straight after, land.
  async function batchHandled(page: Page, from: number): Promise<void> {
    await expect
      .poll(() =>
        page.evaluate((since) => {
          const read = (
            window as unknown as { liveRead: string[] }
          ).liveRead.slice(since)
          const renamed = read.findIndex((text) =>
            text.startsWith('{"type":"renamed"'),
          )
          return (
            renamed >= 0 &&
            read
              .slice(renamed)
              .some((text) => text.startsWith('{"type":"patch"'))
          )
        }, from),
      )
      .toBe(true)
    // The window a reload would land in, asserting nothing happened across it.
    await page.waitForTimeout(500)
  }

  test('renames the page on the canvas without reloading its frames', async ({
    page,
  }) => {
    await recordLive(page)
    await openAsWriter(page)
    const marked = await markFrames(page)
    const sources = await frameSources(page)
    const before = await liveRead(page)

    await pageLink(page, 'home').dblclick()
    await page.keyboard.type('start')
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/\/p\/studio\/start$/)
    await batchHandled(page, before)
    await expect(
      page.locator(`[data-frame="studio/start/hero"] ${LIVE_PAGE}`),
    ).toBeAttached()
    expect(await frameSources(page)).toEqual(sources)
    expect(await keptFrames(page)).toBe(marked)
  })

  test('renames the project without reloading its frames, and undo moves the route back', async ({
    page,
  }) => {
    await recordLive(page)
    await openAsWriter(page)
    const marked = await markFrames(page)
    const sources = await frameSources(page)
    const beforeRename = await liveRead(page)

    await page.getByTitle('Rename studio').click()
    await page.keyboard.press('ControlOrMeta+KeyA')
    await page.keyboard.type('atelier')
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/\/p\/atelier\/home$/)
    await batchHandled(page, beforeRename)
    await expect(
      page.locator(`[data-frame="atelier/home/hero"] ${LIVE_PAGE}`),
    ).toBeAttached()
    expect(await frameSources(page)).toEqual(sources)
    expect(await keptFrames(page)).toBe(marked)

    const beforeUndo = await liveRead(page)
    await undo(page)

    await expect(page).toHaveURL(/\/p\/studio\/home$/)
    await batchHandled(page, beforeUndo)
    await expect(
      page.locator(`[data-frame="studio/home/hero"] ${LIVE_PAGE}`),
    ).toBeAttached()
    expect(await frameSources(page)).toEqual(sources)
    expect(await keptFrames(page)).toBe(marked)
  })

  test('drags a page above another, and undo restores the order', async ({
    page,
  }) => {
    await openAsWriter(page)
    const home = pageLink(page, 'home')
    const box = await home.boundingBox()
    if (!box) throw new Error('The home row has no box on screen')

    await pageLink(page, 'pricing').dragTo(home, {
      targetPosition: { x: box.width / 2, y: 2 },
    })

    await expect.poll(pageOrder).toEqual(['pricing', 'home'])

    await undo(page)

    await expect.poll(pageOrder).toEqual(['home', 'pricing'])
  })

  test('deletes a page with its note, and undo returns both byte for byte', async ({
    page,
  }) => {
    const notes = '{"version":1,"notes":[]}\n'
    writeFileSync(at('studio/pricing/notes.json'), notes)
    await openAsWriter(page)

    await pageLink(page, 'pricing').focus()
    await page.keyboard.press('Delete')

    await expect.poll(() => existsSync(at('studio/pricing'))).toBe(false)
    // The folder goes ahead of the order rewrite dropping it.
    await expect.poll(pageOrder).toEqual(['home'])

    await undo(page)

    await expect.poll(() => existsSync(at('studio/pricing'))).toBe(true)
    expect(readFileSync(at('studio/pricing/notes.json'), 'utf8')).toBe(notes)
    // The folder comes back ahead of the order rewrite naming it.
    await expect.poll(pageOrder).toEqual(['home', 'pricing'])
  })

  test('refuses an undo an agent overtook and says so', async ({ page }) => {
    await openAsWriter(page)
    await pageLink(page, 'pricing').dragTo(pageLink(page, 'home'), {
      targetPosition: { x: 20, y: 2 },
    })
    await expect.poll(pageOrder).toEqual(['pricing', 'home'])

    writeFileSync(
      at('studio/project.json'),
      `${JSON.stringify({ version: 1, pages: ['home', 'pricing'] }, null, 2)}\n`,
    )
    await undo(page)

    await expect(page.getByText('Undo skipped')).toBeVisible()
    await expect(
      page.getByText(
        'An agent changed the page order after your edit, so that step was dropped.',
      ),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(pageOrder()).toEqual(['home', 'pricing'])
  })

  test.describe('frames', () => {
    const layout = (page = 'studio/home') =>
      (
        JSON.parse(readFileSync(at(`${page}/layout.json`), 'utf8')) as {
          frames: Record<
            string,
            {
              x: number
              y: number
              width: number
              height: number
              order: number
              hidden?: boolean
              locked?: boolean
            }
          >
        }
      ).frames

    function layers(page: Page) {
      return page.getByRole('region', { name: 'Layers' })
    }

    function layerRow(page: Page, name: string) {
      return layers(page).getByRole('button', {
        name: `Select ${name}`,
        exact: true,
      })
    }

    test('hides, locks, renames, and restacks from the layers list, undoing each on disk', async ({
      page,
    }) => {
      const hero = layout().hero
      await openAsWriter(page)

      await layers(page)
        .getByRole('button', { name: 'Hide hero', exact: true })
        .click()
      await expect.poll(() => layout().hero?.hidden).toBe(true)
      await undo(page)
      await expect.poll(() => layout().hero).toEqual(hero)

      await layers(page)
        .getByRole('button', { name: 'Lock hero', exact: true })
        .click()
      await expect.poll(() => layout().hero?.locked).toBe(true)
      await expect(page.getByRole('img', { name: 'Locked' })).toBeVisible()
      await undo(page)
      await expect.poll(() => layout().hero).toEqual(hero)

      await layerRow(page, 'hero').dblclick()
      await page.keyboard.type('banner')
      await page.keyboard.press('Enter')
      await expect
        .poll(() => existsSync(at('studio/home/banner.html')))
        .toBe(true)
      await undo(page)
      await expect
        .poll(() => existsSync(at('studio/home/hero.html')))
        .toBe(true)

      // The list shows the top of the stack first, so hero, at the bottom, sits last.
      const top = layerRow(page, 'mobile')
      const box = await top.boundingBox()
      if (!box) throw new Error('The mobile row has no box on screen')
      await layerRow(page, 'hero').dragTo(top, {
        targetPosition: { x: box.width / 2, y: 2 },
      })
      await expect.poll(() => layout().hero?.order).toBe(1)
      await undo(page)
      await expect.poll(() => layout().hero?.order).toBe(0)
    })

    test('resizes a frame with a note pinned from its north-east handle', async ({
      page,
    }) => {
      writeFileSync(
        at('studio/home/notes.json'),
        `${JSON.stringify({
          version: 1,
          notes: [
            {
              id: 'n_0a0b0c01',
              number: 1,
              frame: 'mobile',
              anchor: null,
              text: 'Room above the fold',
              from: 'developer',
              author: 'Ada Lovelace',
              session: null,
              to: null,
              state: 'open',
              thread: null,
              createdAt: '2026-10-19T16:08:00.000Z',
              updatedAt: '2026-10-19T16:08:00.000Z',
            },
          ],
        })}\n`,
      )
      await openAsWriter(page)
      await expect(
        page.getByRole('button', { name: 'Note 1 on mobile' }),
      ).toBeVisible()
      const mobile = page.locator('[data-frame="studio/home/mobile"]')
      const box = await mobile.boundingBox()
      if (!box) throw new Error('The mobile frame has no box on screen')
      const label = await frameLabel(mobile)
      await page.mouse.click(label.x, label.y)
      await expect(mobile).toHaveAttribute('data-selected', 'true')

      const corner = { x: box.x + box.width, y: box.y }
      await page.mouse.move(corner.x, corner.y)
      await page.mouse.down()
      await page.mouse.move(corner.x + 40, corner.y + 20, { steps: 8 })
      await page.mouse.up()

      await expect.poll(() => layout().mobile?.width).toBeGreaterThan(390)
      await expect(page.getByRole('region', { name: 'Note 1' })).toHaveCount(0)
    })

    test('joins two notes pinned 3px apart into one count pin listing both', async ({
      page,
    }) => {
      // Mobile laid over hero, so their top right corners sit 3px apart.
      writeFileSync(
        at('studio/home/layout.json'),
        `${JSON.stringify({
          version: 1,
          frames: {
            hero: { x: 0, y: 0, width: 1440, height: 900, order: 0 },
            mobile: { x: 1053, y: 0, width: 390, height: 844, order: 1 },
          },
        })}\n`,
      )
      const frameNote = (id: string, number: number, frame: string) => ({
        id,
        number,
        frame,
        anchor: null,
        text: `Note on ${frame}`,
        from: 'developer',
        author: 'Ada Lovelace',
        session: null,
        to: null,
        state: 'open',
        thread: null,
        createdAt: '2026-10-19T16:08:00.000Z',
        updatedAt: '2026-10-19T16:08:00.000Z',
      })
      writeFileSync(
        at('studio/home/notes.json'),
        `${JSON.stringify({
          version: 1,
          notes: [
            frameNote('n_0a0b0c01', 1, 'hero'),
            frameNote('n_0a0b0c02', 2, 'mobile'),
          ],
        })}\n`,
      )
      await openAsWriter(page)

      await page.getByRole('button', { name: '2 notes on hero' }).click()

      await expect(page.getByRole('menuitem')).toHaveText([
        /^1\s*Note on hero$/,
        /^2\s*Note on mobile$/,
      ])
    })

    test('adds a picked device where the Frame tool clicks, and undo takes it away', async ({
      page,
    }) => {
      await openAsWriter(page)

      await page.keyboard.press('f')
      await page.getByRole('radio', { name: /iPhone 16 Pro Max/ }).click()
      await page
        .locator('[data-hit-layer]')
        .click({ position: { x: 40, y: 40 } })

      await expect
        .poll(() => layout()['iphone-16-pro-max'])
        .toMatchObject({
          width: 440,
          height: 956,
        })
      await expect(layerRow(page, 'iphone-16-pro-max')).toBeVisible()
      await expect(
        page.getByRole('button', { name: 'Move', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true')
      await expect(
        page.locator('[data-frame="studio/home/iphone-16-pro-max"]'),
      ).toHaveAttribute('data-selected', 'true')
      await expect(
        page.getByRole('textbox', { name: /^Rename frame/ }),
      ).toHaveCount(0)

      await undo(page)

      await expect
        .poll(() => existsSync(at('studio/home/iphone-16-pro-max.html')))
        .toBe(false)
    })

    test('draws a frame at the box a Frame tool drag covers, and a 30px drag places the picked size at any zoom', async ({
      page,
    }) => {
      await openAsWriter(page)
      const zoom = await liveLayer(page).evaluate(
        (layer) => Number(layer.style.getPropertyValue('--zoom')) || 1,
      )
      // Zoomed out so the short drag proves the floor reads in screen pixels.
      expect(zoom).toBeLessThan(0.75)
      const hit = await page.locator('[data-hit-layer]').boundingBox()
      if (!hit) throw new Error('The canvas draws no hit layer')
      const start = { x: hit.x + 40, y: hit.y + 40 }
      const frameTool = page
        .getByRole('toolbar', { name: 'Tools' })
        .getByRole('button', { name: 'Frame', exact: true })

      await page.keyboard.press('f')
      await expect(frameTool).toHaveAttribute('aria-pressed', 'true')
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(start.x + 100, start.y + 80, { steps: 4 })
      await expect(page.locator('[data-shape-draft]')).toBeVisible()
      await page.mouse.move(start.x + 200, start.y + 150, { steps: 4 })
      await page.mouse.up()

      await expect.poll(() => layout().frame).toBeDefined()
      expect(layout().frame?.width).toBeCloseTo(200 / zoom, -0.5)
      expect(layout().frame?.height).toBeCloseTo(150 / zoom, -0.5)

      await page.keyboard.press('f')
      await expect(frameTool).toHaveAttribute('aria-pressed', 'true')
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(start.x + 30, start.y + 30, { steps: 4 })
      await expect(page.locator('[data-shape-draft]')).toBeVisible()
      await page.mouse.up()

      await expect
        .poll(() => layout().desktop)
        .toMatchObject({ width: 1440, height: 900 })
    })

    test("cuts a frame and pastes it into another project's page, undoing both", async ({
      page,
    }) => {
      const hero = readFileSync(at('studio/home/hero.html'))
      mkdirSync(at('other/start'), { recursive: true })
      writeFileSync(
        at('other/project.json'),
        '{"version":1,"pages":["start"]}\n',
      )
      writeFileSync(
        at('other/start/layout.json'),
        '{"version":1,"frames":{}}\n',
      )
      await openAsWriter(page)

      await layerRow(page, 'hero').click()
      await page.keyboard.press('ControlOrMeta+KeyX')
      await expect
        .poll(() => existsSync(at('studio/home/hero.html')))
        .toBe(false)

      await page.getByRole('link', { name: 'Home', exact: true }).click()
      await page.getByRole('link', { name: /other/ }).click()
      await expect(page).toHaveURL(/\/p\/other\/start$/)
      await page.keyboard.press('ControlOrMeta+KeyV')

      await expect
        .poll(() => existsSync(at('other/start/hero.html')))
        .toBe(true)
      expect(readFileSync(at('other/start/hero.html'))).toEqual(hero)

      await undo(page)
      await expect
        .poll(() => existsSync(at('other/start/hero.html')))
        .toBe(false)
      await undo(page)
      await expect
        .poll(() => existsSync(at('studio/home/hero.html')))
        .toBe(true)
      expect(readFileSync(at('studio/home/hero.html'))).toEqual(hero)
    })
  })

  test.describe('element keys', () => {
    const HERO = 'studio/home/hero'
    const MOBILE = 'studio/home/mobile'
    const read = (ref: string) => readFileSync(at(`${ref}.html`), 'utf8')
    const count = (ref: string, tag: string) =>
      read(ref).match(new RegExp(`<${tag}\\b`, 'g'))?.length ?? 0

    /** Cmd-clicks the element `selector` names in a frame, once its frame has drawn it. */
    async function pick(page: Page, ref: string, selector: string) {
      const target = page
        .frameLocator(`[data-frame="${ref}"] ${LIVE_PAGE}`)
        .locator(selector)
      await expect(target).toBeVisible()
      const box = await target.boundingBox()
      if (!box) throw new Error(`${selector} has no box on screen`)
      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await page.keyboard.up('ControlOrMeta')
      await expect(page.locator('[data-element-selection]')).toHaveCount(1)
    }

    test('Ctrl+D duplicates the selected element in its frame, and one undo takes the copy back', async ({
      page,
    }) => {
      const original = read(HERO)
      await openAsWriter(page)
      await pick(page, HERO, 'h1')

      await page.keyboard.press('ControlOrMeta+KeyD')

      await expect.poll(() => count(HERO, 'h1')).toBe(2)
      await undo(page)
      await expect.poll(() => read(HERO)).toBe(original)
    })

    test('Ctrl+C on an element, then Ctrl+V with another frame selected, pastes it there and keeps the original', async ({
      page,
    }) => {
      const original = read(MOBILE)
      await openAsWriter(page)
      await pick(page, HERO, 'img')

      await page.keyboard.press('ControlOrMeta+KeyC')
      await expect(page.getByText(/^Copied /)).toBeVisible()
      const mobile = liveLayer(page).locator(`[data-frame="${MOBILE}"]`)
      const label = await frameLabel(mobile)
      await page.mouse.click(label.x, label.y)
      await expect(page.locator('[data-element-selection]')).toHaveCount(0)
      await page.keyboard.press('ControlOrMeta+KeyV')

      await expect.poll(() => count(MOBILE, 'img')).toBe(1)
      expect(count(HERO, 'img')).toBe(1)
      await undo(page)
      await expect.poll(() => read(MOBILE)).toBe(original)
    })
  })

  test('a double-click on a frame label opens its rename every time, after a load and after a cancelled rename', async ({
    page,
  }) => {
    await openAsWriter(page)
    const label = page
      .locator('[data-frame="studio/home/hero"]')
      .getByText('hero', { exact: true })
    const name = page.getByRole('textbox', { name: 'Rename frame hero' })
    const box = await label.boundingBox()
    if (!box) throw new Error('The hero label draws no box')
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const opened: boolean[] = []

    for (let round = 0; round < 20; round += 1) {
      if (round === 10) {
        await page.reload()
        await expect(label).toBeVisible()
      }
      // A hand's double-click drifts a pixel or two between press and release.
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.move(at.x + 2, at.y + 1)
      await page.mouse.up()
      await page.mouse.down({ clickCount: 2 })
      await page.mouse.up({ clickCount: 2 })
      opened.push(
        await name.waitFor({ timeout: 2000 }).then(
          () => true,
          () => false,
        ),
      )
      await page.keyboard.press('Escape')
      await expect(name).toBeHidden()
    }

    expect(opened).toEqual(Array(20).fill(true))
  })

  test('renames a frame in a field on its label, which takes a click to place the caret', async ({
    page,
  }) => {
    await openAsWriter(page)
    const label = page
      .locator('[data-frame="studio/home/hero"]')
      .getByText('hero', { exact: true })
    const box = await label.boundingBox()
    if (!box) throw new Error('The hero label draws no box')
    // The hit layer covers the label, so the mouse goes by coordinates.
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
    const name = page.getByRole('textbox', { name: 'Rename frame hero' })
    await expect(name).toBeFocused()
    const field = await name.boundingBox()
    if (!field) throw new Error('The rename field draws no box')

    await page.mouse.click(
      field.x + field.width - 4,
      field.y + field.height / 2,
    )
    await expect(name).toBeFocused()
    await page.keyboard.type('-v2')
    await page.keyboard.press('Enter')

    await expect
      .poll(() => existsSync(at('studio/home/hero-v2.html')))
      .toBe(true)
    await expect(name).toBeHidden()
  })
})
