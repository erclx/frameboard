import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Browser } from 'playwright-core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import {
  launchShellOrNull,
  SHELL_HOOK_TIMEOUT_MS,
} from '../../test/support/headless-shell'
import { contentHash, parseFrame } from './edit/address'
import { type RunningServer, startServer } from './start'

const shell = await launchShellOrNull()
await shell?.close()

describe.skipIf(shell === null)(
  'startServer with a browser that broke',
  { timeout: 30_000 },
  () => {
    let launched: Browser[]
    let clientDir: string
    let board: FixtureBoard
    let server: RunningServer

    beforeEach(async () => {
      clientDir = mkdtempSync(join(tmpdir(), 'frameboard-client-'))
      board = copyFixtureBoard('live')
      const layout = join(board.root, 'studio/home/layout.json')
      const file = JSON.parse(readFileSync(layout, 'utf8'))
      file.frames.hero.hugHeight = true
      writeFileSync(layout, JSON.stringify(file))
      launched = []
      const { chromium } = await import('playwright-core')
      server = await startServer({
        clientDir,
        facesDir: clientDir,
        root: board.root,
        port: 0,
        openUrl: () => {},
        launch: async (args) => {
          const browser = await chromium.launch({ args: [...(args ?? [])] })
          launched.push(browser)
          return browser
        },
      })
      server.authorize(TOKEN)
      // One measure launches both browsers, so each test breaks a pair in use.
      writeFrame('hero', 1100)
      await expect.poll(heroHeight, { timeout: 10_000 }).toBe(1100)
      breakBrowsers()
    }, SHELL_HOOK_TIMEOUT_MS)

    afterEach(async () => {
      await server.close()
      board.cleanup()
      rmSync(clientDir, { recursive: true, force: true })
    }, SHELL_HOOK_TIMEOUT_MS)

    const TOKEN = 'a'.repeat(64)

    const writeFrame = (name: string, height: number) => {
      const html = `<!doctype html><html><head><style>body { margin: 0 }</style></head><body><div style="height: ${height}px">Hello</div></body></html>`
      writeFileSync(join(board.root, `studio/home/${name}.html`), html)
      return html
    }

    const heroHeight = (): number =>
      JSON.parse(
        readFileSync(join(board.root, 'studio/home/layout.json'), 'utf8'),
      ).frames.hero.height

    /** Leaves each browser connected and opening no page, as a killed zygote does. */
    const breakBrowsers = () => {
      expect(launched).toHaveLength(2)
      for (const browser of launched) {
        browser.newContext = async () => {
          throw new Error('browserContext.newPage: Target crashed')
        }
      }
    }

    const post = (path: string, body: unknown) =>
      fetch(`http://127.0.0.1:${server.port}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${TOKEN}`,
        },
        body: JSON.stringify(body),
      })

    it('draws a frame PNG', async () => {
      const response = await fetch(
        `http://127.0.0.1:${server.port}/api/frames/png?ref=studio/home/mobile&theme=light&scale=1`,
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/png')
    })

    it('reports what a browser check finds', async () => {
      writeFrame('mobile', 2000)

      const response = await post('/api/checks', {
        refs: ['studio/home/mobile'],
      })

      expect((await response.json()).data).toMatchObject({
        findings: [{ rule: 'clipped' }],
        browser: { ran: true },
      })
    })

    it('measures a hugging frame', async () => {
      writeFrame('hero', 1200)

      await expect.poll(heroHeight, { timeout: 10_000 }).toBe(1200)
    })

    it('makes a component from an element', async () => {
      const html = readFileSync(
        join(board.root, 'studio/home/hero.html'),
        'utf8',
      )

      const response = await post('/api/components/create', {
        ref: 'studio/home/hero',
        index: parseFrame(html).elements.findIndex(
          (element) => element.tagName === 'div',
        ),
        hash: contentHash(html),
        name: 'fb-block',
      })

      expect(response.status).toBe(200)
      expect(
        readFileSync(join(board.root, 'studio/home/hero.html'), 'utf8'),
      ).toContain('<fb-block')
    })
  },
)
