import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from 'playwright-core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../test/support/fixture-board'
import {
  launchShellOrNull,
  SHELL_HOOK_TIMEOUT_MS,
} from '../../test/support/headless-shell'
import { type RunningServer, startServer } from './start'

const shell = await launchShellOrNull()
await shell?.close()

const TOKEN = 'a'.repeat(64)
const HERO = 'studio/home/hero'
const MOBILE = 'studio/home/mobile'

/** Loops for good once the page has loaded, so its every later read hangs. */
const LOOP =
  '<script>addEventListener("load", () => setTimeout(() => { while (true) {} }))</script>'

describe.skipIf(shell === null)(
  'startServer with a page that never finishes',
  { timeout: 60_000 },
  () => {
    let clientDir: string
    let board: FixtureBoard
    let server: RunningServer
    /** Serves a frame's script, holding each request until `answering`. */
    let scripts: Server
    let answering: boolean

    beforeEach(async () => {
      clientDir = mkdtempSync(join(tmpdir(), 'frameboard-client-'))
      board = copyFixtureBoard('live')
      answering = false
      scripts = createServer((_request, response) => {
        if (answering) response.end('')
      })
      await new Promise<void>((done) => scripts.listen(0, '127.0.0.1', done))
    })

    afterEach(async () => {
      await server.close()
      scripts.closeAllConnections()
      scripts.close()
      board.cleanup()
      rmSync(clientDir, { recursive: true, force: true })
    }, SHELL_HOOK_TIMEOUT_MS)

    const start = async (pageLifeMs?: number) => {
      server = await startServer({
        clientDir,
        facesDir: clientDir,
        root: board.root,
        port: 0,
        openUrl: () => {},
        launch: (args) => chromium.launch({ args: [...(args ?? [])] }),
        pageLifeMs,
      })
      server.authorize(TOKEN)
    }

    const writeFrame = (ref: string, body: string) => {
      writeFileSync(
        join(board.root, `${ref}.html`),
        `<!doctype html><html><head><style>body { margin: 0 }</style></head><body>${body}</body></html>`,
      )
    }

    const check = async (ref: string) => {
      const response = await fetch(
        `http://127.0.0.1:${server.port}/api/checks`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${TOKEN}`,
          },
          body: JSON.stringify({ refs: [ref] }),
        },
      )
      return (await response.json()).data
    }

    it('reports a looping frame as not checked, then checks the frame after it', async () => {
      writeFrame(HERO, LOOP)
      writeFrame(MOBILE, '<div style="width: 3000px">Wide</div>')
      await start(3000)

      const looping = await check(HERO)
      const after = await check(MOBILE)

      expect(looping).toMatchObject({
        findings: [
          { rule: 'not-checked', severity: 'error', path: `${HERO}.html` },
        ],
        browser: { ran: true },
      })
      expect(after.findings).toMatchObject([{ rule: 'clipped' }])
    })

    it('checks a frame again on the next ask, with no write to it', async () => {
      const { port } = scripts.address() as AddressInfo
      writeFrame(HERO, `<script src="http://127.0.0.1:${port}/x.js"></script>`)
      await start(3000)
      const stalled = await check(HERO)

      answering = true
      const answered = await check(HERO)

      expect(stalled.findings).toMatchObject([{ rule: 'not-checked' }])
      expect(answered.findings).toEqual([])
    })

    it('measures and draws the frames after a looping one', async () => {
      const layout = join(board.root, 'studio/home/layout.json')
      const file = JSON.parse(readFileSync(layout, 'utf8'))
      file.frames.hero.hugHeight = true
      file.frames.mobile.hugHeight = true
      writeFileSync(layout, JSON.stringify(file))
      await start(3000)
      const draw = (ref: string) =>
        fetch(
          `http://127.0.0.1:${server.port}/api/frames/png?ref=${ref}&theme=light&scale=1`,
        )

      writeFrame(HERO, LOOP)
      const stuck = draw(HERO)
      const after = draw(MOBILE)
      writeFrame(MOBILE, '<div style="height: 1234px">Tall</div>')

      expect((await stuck).status).toBe(500)
      expect((await after).status).toBe(200)
      await expect
        .poll(
          () => JSON.parse(readFileSync(layout, 'utf8')).frames.mobile.height,
          { timeout: 20_000 },
        )
        .toBe(1234)
    })

    it('closes while a page is stuck, well before its time runs out', async () => {
      const { port } = scripts.address() as AddressInfo
      answering = true
      writeFrame(
        HERO,
        `<script src="http://127.0.0.1:${port}/x.js"></script>${LOOP}`,
      )
      const opened = once(scripts, 'request')
      await start()
      const asked = check(HERO).catch(() => null)
      await opened

      const began = Date.now()
      await server.close()
      await asked

      expect(Date.now() - began).toBeLessThan(10_000)
    })
  },
)
