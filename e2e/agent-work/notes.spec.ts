import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

import { expect, type Page, test } from '@playwright/test'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import { type BoardServer, serveBoard } from '../support/board-server'
import { liveCanvas, liveLayer } from '../support/canvas'
import { LIVE_PAGE } from '../support/frames'

const CLI = resolve('dist/cli.js')
const SESSION = 'e2e-session-1'
const run = promisify(execFile)

test.describe('notes sent to a listening session', () => {
  let board: FixtureBoard
  let server: BoardServer
  let follower: ChildProcess | undefined

  test.beforeEach(async () => {
    board = copyFixtureBoard('live')
    server = await serveBoard(board.root)
  })

  test.afterEach(async () => {
    follower?.kill('SIGTERM')
    await server.stop()
    board.cleanup()
  })

  /** Starts `inbox --follow` the way the plugin monitor does, collecting what it prints. */
  function follow(): string[] {
    const lines: string[] = []
    follower = spawn('node', [
      CLI,
      'inbox',
      '--follow',
      '--session',
      SESSION,
      '--root',
      board.root,
    ])
    let pending = ''
    follower.stdout?.on('data', (chunk: Buffer) => {
      pending += chunk.toString()
      const complete = pending.split('\n')
      pending = complete.pop() ?? ''
      lines.push(...complete.filter(Boolean))
    })
    return lines
  }

  test('a note sent from the board reaches the follower once and the reply comes back to its thread', async ({
    page,
  }) => {
    const printed = follow()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/studio/home`)
    const hero = page.locator('[data-frame="studio/home/hero"]')
    await expect(hero.locator(LIVE_PAGE)).toBeVisible()

    await page.getByRole('button', { name: 'Note', exact: true }).click()
    const box = await hero.boundingBox()
    if (!box) throw new Error('the hero frame has no box')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const composer = page.getByRole('region', { name: 'New note on hero' })
    await expect(composer.getByText('1 listening')).toBeVisible()
    await composer.getByRole('textbox').fill('Make the sky warmer')
    await composer.getByRole('button', { name: 'Send' }).click()

    await expect.poll(() => printed, { timeout: 10_000 }).toHaveLength(1)
    const [line = ''] = printed
    expect(line).toMatch(
      /^frameboard note n_[0-9a-f]{8} on studio\/home\/hero.*: Make the sky warmer \(/,
    )
    const id = /n_[0-9a-f]{8}/.exec(line)?.[0] ?? ''

    await run('node', [
      CLI,
      'notes',
      'reply',
      id,
      'Warmed the horizon',
      '--root',
      board.root,
    ])
    await page.getByRole('button', { name: /^Note \d+ on hero$/ }).click()
    const thread = page.getByRole('region', { name: /^Note \d+$/ })
    await expect(thread.getByText('Warmed the horizon')).toBeVisible()

    await thread.getByRole('button', { name: 'Done' }).click()

    await expect(
      page.getByRole('button', { name: /^Note \d+ on hero$/ }),
    ).toHaveCount(0)
    expect(printed).toHaveLength(1)
  })

  test('an image dropped into a note reaches the follower as a path on disk', async ({
    page,
  }) => {
    const printed = follow()
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/studio/home`)
    const hero = page.locator('[data-frame="studio/home/hero"]')
    await expect(hero.locator(LIVE_PAGE)).toBeVisible()

    await page.getByRole('button', { name: 'Note', exact: true }).click()
    const box = await hero.boundingBox()
    if (!box) throw new Error('the hero frame has no box')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const composer = page.getByRole('region', { name: 'New note on hero' })
    await expect(composer.getByText('1 listening')).toBeVisible()
    await composer.getByRole('textbox').fill('Make it look like this')
    const dropped = await page.evaluateHandle(() => {
      const transfer = new DataTransfer()
      const png = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ])
      transfer.items.add(new File([png], 'shot.png', { type: 'image/png' }))
      return transfer
    })
    await composer.locator('form').dispatchEvent('drop', {
      dataTransfer: dropped,
    })
    await expect(composer.getByRole('img', { name: /shot\.png/ })).toBeVisible()
    await composer.getByRole('button', { name: 'Send' }).click()

    await expect.poll(() => printed, { timeout: 10_000 }).toHaveLength(1)
    const [line = ''] = printed
    const path = /\(images: (.+?\.png)\) \(reply:/.exec(line)?.[1] ?? ''
    expect(path).toContain('/studio/home/.notes/')
    expect(existsSync(path)).toBe(true)
  })
})

test.describe('a note thread longer than the canvas', () => {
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

  /** The id of the board's only note, as `notes --json` lists it. */
  async function onlyNote(): Promise<string> {
    const { stdout } = await run('node', [
      CLI,
      'notes',
      '--json',
      '--root',
      board.root,
    ])
    const [note] = (JSON.parse(stdout) as { data: { notes: { id: string }[] } })
      .data.notes
    if (!note) throw new Error('the saved note is not listed')
    return note.id
  }

  /** Answers the note `count` times in turn, each reply about 800 characters and opening with its number. */
  async function replyAtLength(id: string, count: number): Promise<void> {
    const body = 'The hero copy now leads with the outcome. '.repeat(19)
    for (let turn = 1; turn <= count; turn++) {
      await run('node', [
        CLI,
        'notes',
        'reply',
        id,
        `${turn}. ${body}`,
        '--root',
        board.root,
      ])
    }
  }

  /** Saves a note on the hero frame at 1280x720 and answers it 8 times at length, leaving its marker closed. */
  async function longThreadOnHero(page: Page): Promise<void> {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(await server.ticketUrl())
    await page.goto(`${server.url}/p/studio/home`)
    const hero = page.locator('[data-frame="studio/home/hero"]')
    await expect(hero.locator(LIVE_PAGE)).toBeVisible()
    await page.getByRole('button', { name: 'Note', exact: true }).click()
    const box = await hero.boundingBox()
    if (!box) throw new Error('the hero frame has no box')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const composer = page.getByRole('region', { name: 'New note on hero' })
    await composer.getByRole('textbox').fill('Rewrite the hero copy')
    await composer.getByRole('button', { name: 'Save' }).click()
    await expect(composer).toHaveCount(0)
    await replyAtLength(await onlyNote(), 8)
  }

  /** How far the card's top sits below the canvas top and its foot above the toolbar, both 0 or more while it fits. */
  async function clearance(
    page: Page,
  ): Promise<{ top: number; bottom: number }> {
    const canvas = await liveCanvas(page).boundingBox()
    const card = await page
      .getByRole('region', { name: /^Note \d+$/ })
      .boundingBox()
    const toolbar = await page
      .getByRole('toolbar', { name: 'Tools' })
      .boundingBox()
    if (!canvas || !card || !toolbar) {
      throw new Error('the canvas, card, or toolbar has no box')
    }
    return {
      top: card.y - canvas.y,
      bottom: toolbar.y - (card.y + card.height),
    }
  }

  test('holds its card inside the canvas with the header, the newest reply, and the reply box in view', async ({
    page,
  }) => {
    await longThreadOnHero(page)

    await page.getByRole('button', { name: /^Note \d+ on hero$/ }).click()

    const thread = page.getByRole('region', { name: /^Note \d+$/ })
    const messages = thread.getByRole('list', { name: 'Messages' })
    await expect(messages.getByRole('listitem')).toHaveCount(9)
    const { top, bottom } = await clearance(page)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(bottom).toBeGreaterThanOrEqual(0)
    await expect(thread.getByRole('heading')).toBeInViewport()
    await expect(
      thread.getByRole('textbox', { name: 'Reply' }),
    ).toBeInViewport()
    await expect
      .poll(() =>
        messages.evaluate(
          (list) => list.scrollHeight - list.scrollTop - list.clientHeight,
        ),
      )
      .toBeLessThan(1)
    expect(
      await messages.evaluate((list) => list.scrollHeight > list.clientHeight),
    ).toBe(true)
  })

  test('scrolls its messages under a wheel and leaves the board still', async ({
    page,
  }) => {
    await longThreadOnHero(page)
    await page.getByRole('button', { name: /^Note \d+ on hero$/ }).click()
    const messages = page
      .getByRole('region', { name: /^Note \d+$/ })
      .getByRole('list', { name: 'Messages' })
    await expect(messages.getByRole('listitem')).toHaveCount(9)
    const scrolled = () => messages.evaluate((list) => list.scrollTop)
    await expect.poll(scrolled).toBeGreaterThan(200)
    const bottom = await scrolled()
    const layer = liveLayer(page)
    const before = await layer.getAttribute('style')

    await messages.hover()
    await page.mouse.wheel(0, -200)

    await expect.poll(scrolled).toBe(bottom - 200)
    expect(await layer.getAttribute('style')).toBe(before)
  })

  test('keeps its card inside the canvas as the board zooms out', async ({
    page,
  }) => {
    await longThreadOnHero(page)
    await page.getByRole('button', { name: /^Note \d+ on hero$/ }).click()
    const thread = page.getByRole('region', { name: /^Note \d+$/ })
    await expect(thread).toBeVisible()
    const zoom = page.getByRole('button', { name: /^Zoom \d+%$/ })
    const before = await zoom.textContent()

    await page.keyboard.press('ControlOrMeta+Minus')
    await page.keyboard.press('ControlOrMeta+Minus')
    await page.keyboard.press('ControlOrMeta+Minus')

    await expect(zoom).not.toHaveText(before ?? '')
    await expect
      .poll(async () => {
        const { top, bottom } = await clearance(page)
        return Math.min(top, bottom)
      })
      .toBeGreaterThanOrEqual(0)
  })
})
