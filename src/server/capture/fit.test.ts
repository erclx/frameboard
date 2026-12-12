import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  launchShellOrNull,
  requireShell,
  SHELL_HOOK_TIMEOUT_MS,
  SHELL_TEST_TIMEOUT_MS,
} from '../../../test/support/headless-shell'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { readFrame } from '../board/frames'
import { checkLayout } from '../checks/browser/layout'
import { launchCaptureBrowser, MEASURE_ARGS } from './browser'
import { fitFrame, measureAcross, measureContent } from './fit'
import { type FrameHost, startFrameHost } from './host'
import { openFrame } from './render'

const shell = await launchShellOrNull()

afterAll(async () => {
  await shell?.close()
}, SHELL_HOOK_TIMEOUT_MS)

const page = (body: string, style = '') =>
  `<!doctype html><html><head><style>body { margin: 0 } ${style}</style></head><body>${body}</body></html>`

describe.skipIf(shell === null)(
  'measureContent',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    let browser: Browser
    let host: FrameHost
    let board: TempBoard
    let faces: string

    beforeAll(async () => {
      browser = requireShell(shell)
      faces = mkdtempSync(join(tmpdir(), 'frameboard-faces-'))
      board = writeBoard({
        'studio/home/card.html': page(
          '<div style="width: 320px; height: 1200px"></div>',
        ),
        'studio/home/banner.html': page(
          '<div style="width: 1600px; height: 40px"></div>',
        ),
        'studio/home/entrance.html': page(
          '<div class="grow"></div>',
          '@keyframes grow { from { height: 10px } to { height: 300px } } .grow { width: 100px; animation: grow 30s forwards }',
        ),
        'studio/home/screen.html': page(
          '<main style="min-height: 100vh">Hi</main>',
        ),
        'studio/home/skeleton.html': page(''),
        'studio/home/escape.html': page(
          '<div class="crop"><div class="badge"></div></div>',
          'body { position: relative } .crop { height: 40px; overflow: hidden } .badge { position: absolute; top: 300px; width: 20px; height: 20px }',
        ),
        'studio/home/anchored.html': page(
          '<div class="crop"><div class="badge"></div></div>',
          '.crop { position: relative; height: 40px; overflow: hidden } .badge { position: absolute; top: 300px; width: 20px; height: 20px }',
        ),
        'studio/home/tight.html': page(
          '<h1>Heading</h1>',
          'h1 { margin: 0; font-size: 48px; line-height: 1 }',
        ),
        'studio/home/tight-link.html': page(
          '<h1><a href="#">Heading</a></h1>',
          'h1 { margin: 0; font-size: 48px; line-height: 1 }',
        ),
        'studio/home/tight-badge.html': page(
          '<h1><span>Heading</span></h1>',
          'h1 { margin: 0; font-size: 48px; line-height: 1 } span { padding: 12px 0; background: red }',
        ),
        'studio/home/sized-once.html': page(
          '<div id="spacer"></div><script>spacer.style.height = `${innerHeight + 1000}px`</script>',
        ),
        'studio/home/sized-to-window.html': page(
          '<div id="spacer"></div><script>spacer.style.height = `${innerHeight}px`</script>',
        ),
        'studio/home/sized-on-resize.html': page(
          '<div id="spacer"></div><script>const size = () => { spacer.style.height = `${innerHeight + 1000}px` }; size(); addEventListener("resize", size)</script>',
        ),
        'studio/home/free.html': page(
          '<p class="flow">Flow</p><div class="free"></div>',
          'body { position: relative } .flow { width: 300px; margin: 0 } .free { position: absolute; left: 600px; top: 0; width: 100px; height: 40px }',
        ),
        'studio/home/pinned-right.html': page(
          '<div class="flow"></div><div class="pin"></div>',
          '.flow { width: 300px; height: 40px } .pin { position: absolute; right: 0; top: 0; width: 100px; height: 40px }',
        ),
        'studio/home/cropped-free.html': page(
          '<div class="crop"><div class="free"></div></div>',
          '.crop { position: relative; width: 300px; height: 40px; overflow: hidden } .free { position: absolute; left: 600px; top: 0; width: 100px; height: 40px }',
        ),
        'studio/home/far-free.html': page(
          '<div class="flow"></div><div class="free"></div>',
          '.flow { width: 300px; height: 40px } .free { position: absolute; left: 1400px; top: 0; width: 200px; height: 40px }',
        ),
        'studio/home/spill.html': page(
          '<p>one two three four</p>',
          'p { width: 1px; height: 20px; margin: 0; line-height: 30px }',
        ),
      })
      host = await startFrameHost({ root: board.root, facesDir: faces })
    }, SHELL_HOOK_TIMEOUT_MS)

    afterAll(async () => {
      await host.close()
      board.cleanup()
      rmSync(faces, { recursive: true, force: true })
    }, SHELL_HOOK_TIMEOUT_MS)

    const measure = (
      name: string,
      hugWidth: boolean,
      box = { width: 1440, height: 900 },
    ) =>
      measureContent(browser, {
        baseUrl: host.url,
        ref: `studio/home/${name}`,
        box,
        hugWidth,
      })

    // Read off a probe page, so a test names the edge without the reader under test.
    async function paintedBottom(html: string) {
      const probe = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      })
      try {
        await probe.setContent(html)
        return await probe.evaluate(() =>
          Math.ceil(
            document.querySelector('span')?.getBoundingClientRect().bottom ?? 0,
          ),
        )
      } finally {
        await probe.close()
      }
    }

    it('hugs a width to the content and reads the height at it', async () => {
      const size = await measure('card', true)

      expect([size.width, size.height]).toEqual([320, 1200])
    })

    it('keeps a fixed width while it reads the height', async () => {
      const size = await measure('card', false)

      expect([size.width, size.height]).toEqual([1440, 1200])
    })

    it('caps a hugging width at desktop width and reports the overflow', async () => {
      const size = await measure('banner', true)

      expect([size.width, size.contentWidth]).toEqual([1440, 1600])
    })

    it('widens a hugging width to a free child past the flow', async () => {
      const size = await measure('free', true)

      expect(size.width).toBe(700)
    })

    it('keeps a hugging width under a child pinned to the right edge', async () => {
      const size = await measure('pinned-right', true)

      expect(size.width).toBe(300)
    })

    it('keeps a hugging width under a free child its cropping ancestor anchors', async () => {
      const size = await measure('cropped-free', true)

      expect(size.width).toBe(300)
    })

    it('caps a hugging width at desktop width for a free child past it and reports the overflow', async () => {
      const size = await measure('far-free', true)

      expect([size.width, size.contentWidth]).toEqual([1440, 1600])
    })

    it('reads an entrance animation at its settled size', async () => {
      const size = await measure('entrance', true)

      expect([size.width, size.height]).toEqual([100, 300])
    })

    it('refuses content sized off the viewport', async () => {
      await expect(measure('screen', false)).rejects.toMatchObject({
        code: 'fit-unbounded',
      })
    })

    it('refuses a block sized once past the window height from a box at 900', async () => {
      await expect(measure('sized-once', false)).rejects.toMatchObject({
        code: 'fit-unbounded',
        details: { heights: [1900, 2900] },
      })
    })

    it('refuses a block sized once past the window height from a box at 1900', async () => {
      await expect(
        measure('sized-once', false, { width: 1440, height: 1900 }),
      ).rejects.toMatchObject({ code: 'fit-unbounded' })
    })

    it('reads a block sized once to the window height alike from a box at 900 and at 1900', async () => {
      const fromShort = await measure('sized-to-window', false)
      const fromTall = await measure('sized-to-window', false, {
        width: 1440,
        height: 1900,
      })

      expect([fromShort.height, fromTall.height]).toEqual([900, 900])
    })

    it('refuses a block resized off the window height on resize', async () => {
      await expect(measure('sized-on-resize', false)).rejects.toMatchObject({
        code: 'fit-unbounded',
      })
    })

    it('opens a phone wide frame at the phone height', async () => {
      const size = await measure('sized-to-window', false, {
        width: 390,
        height: 300,
      })

      expect(size.height).toBe(844)
    })

    it('reads text spilling below a block shorter than it', async () => {
      const size = await measure('spill', false)

      expect(size.height).toBeGreaterThan(90)
    })

    it('reads a tight line height block at its own height', async () => {
      const size = await measure('tight', false)

      expect(size.height).toBe(48)
    })

    it('reads a tight line height heading wrapping its text in a link at its own height', async () => {
      const size = await measure('tight-link', false)

      expect(size.height).toBe(48)
    })

    it('reads a padded inline badge under a tight line height to its painted bottom', async () => {
      const painted = await paintedBottom(
        page(
          '<h1><span>Heading</span></h1>',
          'h1 { margin: 0; font-size: 48px; line-height: 1 } span { padding: 12px 0; background: red }',
        ),
      )
      const size = await measure('tight-badge', false)

      expect(size.height).toBe(painted)
    })

    it('reads an absolute element escaping its cropping ancestor', async () => {
      const size = await measure('escape', false)

      expect(size.height).toBe(320)
    })

    it('leaves out an absolute element its cropping ancestor anchors', async () => {
      const size = await measure('anchored', false)

      expect(size.height).toBe(40)
    })

    it('reads an empty body as empty and keeps its box width', async () => {
      const size = await measure('skeleton', true)

      expect([size.empty, size.width]).toEqual([true, 1440])
    })
  },
)

// Geist hints wider than it lays out unhinted at 15 px, wrapping this line at 306 px.
const GEIST = readFileSync(
  new URL(
    '../../../test/fixtures/boards/capture/studio/assets/geist.woff2',
    import.meta.url,
  ),
).toString('base64')
const fox = (style: string) =>
  page(
    '<p>The quick brown fox jumps over the lazy dog</p>',
    `@font-face { font-family: Geist; src: url(data:font/woff2;base64,${GEIST}) } p { margin: 0; font: 15px/20px Geist; ${style} }`,
  )

describe.skipIf(shell === null)(
  'measureAcross',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    let hinted: Browser
    let unhinted: Browser
    let host: FrameHost
    let board: TempBoard
    let faces: string

    beforeAll(async () => {
      hinted = requireShell(shell)
      unhinted = await launchCaptureBrowser({
        purpose: 'measure',
        args: MEASURE_ARGS,
      })
      faces = mkdtempSync(join(tmpdir(), 'frameboard-faces-'))
      board = writeBoard({
        'studio/home/narrow.html': fox('width: 306px'),
        'studio/home/line.html': fox(''),
      })
      host = await startFrameHost({ root: board.root, facesDir: faces })
    }, SHELL_HOOK_TIMEOUT_MS)

    afterAll(async () => {
      await unhinted.close()
      await host.close()
      board.cleanup()
      rmSync(faces, { recursive: true, force: true })
    }, SHELL_HOOK_TIMEOUT_MS)

    const measure = (name: string, hugWidth: boolean) =>
      measureAcross([hinted, unhinted], {
        baseUrl: host.url,
        ref: `studio/home/${name}`,
        box: { width: 1440, height: 900 },
        hugWidth,
      })

    it('hugs a height to the line count the hinted layout wraps to', async () => {
      const size = await measure('narrow', false)

      expect(size.height).toBe(40)
    })

    it('hugs a width to the wider of the hinted and unhinted layouts', async () => {
      const size = await measure('line', true)

      expect([size.width, size.height]).toEqual([314, 20])
    })

    it('leaves the hinted layout check no clipped finding at the hugged box', async () => {
      const size = await measure('narrow', false)
      const opened = await openFrame(hinted, {
        baseUrl: host.url,
        ref: 'studio/home/narrow',
        box: { width: size.width, height: size.height },
        theme: 'light',
      })

      const findings = await checkLayout(opened.page, {
        ref: 'studio/home/narrow',
        path: 'studio/home/narrow.html',
        box: { width: size.width, height: size.height },
        scroll: false,
        hugHeight: true,
      }).finally(() => opened.close())

      expect(findings.map((finding) => finding.rule)).not.toContain('clipped')
    })
  },
)

describe.skipIf(shell === null)(
  'fitFrame',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    let browser: Browser
    let host: FrameHost
    let board: TempBoard
    let faces: string

    beforeAll(async () => {
      browser = requireShell(shell)
      faces = mkdtempSync(join(tmpdir(), 'frameboard-faces-'))
      board = writeBoard({
        'studio/home/hero.html': page(
          '<div class="block"></div>',
          '.block { height: 400px } @media (max-width: 500px) { .block { height: 1200px } }',
        ),
        'studio/home/layout.json': JSON.stringify({
          version: 1,
          frames: {
            hero: {
              x: 0,
              y: 0,
              width: 1440,
              height: 900,
              order: 0,
              widths: [
                { width: 834, height: 1194 },
                { width: 390, height: 844 },
              ],
            },
            mobile: {
              x: 1520,
              y: 0,
              width: 390,
              height: 844,
              order: 1,
              showDevice: true,
            },
            shown: {
              x: 3000,
              y: 0,
              width: 1440,
              height: 900,
              order: 3,
              showDevice: true,
              widths: [{ width: 390, height: 844 }],
            },
            turned: {
              x: 2000,
              y: 0,
              width: 844,
              height: 390,
              order: 2,
              showDevice: true,
              turn: 'left',
              upright: { width: 390, height: 844 },
            },
          },
        }),
        'studio/home/turned.html': page(
          '<div class="wide"></div>',
          '.wide { width: 800px; height: 100px }',
        ),
        'studio/home/shown.html': page(
          '<div class="block"></div>',
          '.block { height: 1200px }',
        ),
        'studio/home/mobile.html': page(
          '<div class="block"></div>',
          '.block { height: 1200px }',
        ),
      })
      host = await startFrameHost({ root: board.root, facesDir: faces })
    }, SHELL_HOOK_TIMEOUT_MS)

    afterAll(async () => {
      await host.close()
      board.cleanup()
      rmSync(faces, { recursive: true, force: true })
    }, SHELL_HOOK_TIMEOUT_MS)

    it('writes each linked width the height its content reads there', async () => {
      const frame = await readFrame(board.root, 'studio/home/hero', {
        cwd: board.root,
      })

      const fit = await fitFrame([browser], {
        root: board.root,
        cwd: board.root,
        baseUrl: host.url,
        frame,
      })

      expect([fit.frame.box.height, fit.frame.widths]).toEqual([
        400,
        [
          { width: 834, height: 400 },
          { width: 390, height: 1200 },
        ],
      ])
    })

    it('fits a linked phone to its page and the status bar above it', async () => {
      const frame = await readFrame(board.root, 'studio/home/shown', {
        cwd: board.root,
      })

      const fit = await fitFrame([browser], {
        root: board.root,
        cwd: board.root,
        baseUrl: host.url,
        frame,
      })

      expect(fit.frame.widths).toEqual([{ width: 390, height: 1254 }])
    })

    it('fits a phone frame to its page and the status bar above it', async () => {
      const frame = await readFrame(board.root, 'studio/home/mobile', {
        cwd: board.root,
      })

      const fit = await fitFrame([browser], {
        root: board.root,
        cwd: board.root,
        baseUrl: host.url,
        frame,
      })

      expect([fit.contentHeight, fit.frame.box.height]).toEqual([
        1200,
        1200 + 54,
      ])
    })

    it('reports a turned phone too wide for content past its page, though inside its box', async () => {
      const frame = await readFrame(board.root, 'studio/home/turned', {
        cwd: board.root,
      })

      const fit = await fitFrame([browser], {
        root: board.root,
        cwd: board.root,
        baseUrl: host.url,
        frame,
      })

      expect([fit.contentWidth, fit.tooWide]).toEqual([800, true])
    })
  },
)
