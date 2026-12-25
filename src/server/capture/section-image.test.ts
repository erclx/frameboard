import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Browser } from 'playwright-core'
import { PNG } from 'pngjs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import type { FrameRecord, SectionRecord } from '@/shared/records/list'
import { SECTION_COLORS } from '@/shared/sections'

import {
  launchShellOrNull,
  requireShell,
  SHELL_HOOK_TIMEOUT_MS,
  SHELL_TEST_TIMEOUT_MS,
} from '../../../test/support/headless-shell'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { frameOf } from '../../test/board'
import { startFrameHost } from './host'
import {
  captureSectionImages,
  copyScale,
  createWarmSectionRenderer,
  sectionBounds,
  sectionImagePath,
} from './section-image'
import { createWarmBrowser } from './warm-browser'

const PAGE = { ref: 'studio/home', project: 'studio', name: 'home' }

/** The `flow` section at `box`, with its frames on it. */
function shownOf(
  box: SectionRecord['box'],
  frames: FrameRecord[] = [],
  tone: SectionRecord['tone'] = null,
) {
  return { page: PAGE, section: { name: 'flow', box, tone }, frames }
}

describe('sectionBounds', () => {
  it('leaves 40 px around the plate and its name strip', () => {
    const bounds = sectionBounds(
      shownOf({ x: 100, y: 50, width: 1000, height: 600 }),
    )

    expect(bounds).toEqual({
      width: 1080,
      height: 706,
      dx: -60,
      dy: 16,
      strip: { x: 100, y: 24, width: 1000, height: 26 },
    })
  })

  it('grows the name strip 26 px for each 1280 px a wide section measures', () => {
    const { strip } = sectionBounds(
      shownOf({ x: 0, y: 0, width: 5120, height: 600 }),
    )

    expect(strip).toEqual({ x: 0, y: -104, width: 5120, height: 104 })
  })

  it("holds a laptop's base reaching past the section", () => {
    const laptop = frameOf('hero', {
      box: { x: 0, y: 0, width: 1500, height: 900 },
      device: 'laptop',
      showDevice: true,
    })

    const { width, dx } = sectionBounds(
      shownOf({ x: 0, y: 0, width: 1500, height: 900 }, [laptop]),
    )

    // The 20 px body and a base reaching 92 px past it, then the 40 px margin.
    expect({ width, dx }).toEqual({ width: 1804, dx: 152 })
  })

  it('refuses capture-too-large past the limit at its scale, naming the section', () => {
    expect(() =>
      sectionBounds(shownOf({ x: 0, y: 0, width: 8153, height: 600 }), 2),
    ).toThrow(
      expect.objectContaining({
        code: 'capture-too-large',
        details: expect.objectContaining({
          ref: 'studio/home',
          section: 'flow',
          scale: 2,
        }),
      }),
    )
  })
})

describe('copyScale', () => {
  it('copies at 2x while that fits the limit', () => {
    expect(copyScale(shownOf({ x: 0, y: 0, width: 8112, height: 600 }))).toBe(2)
  })

  it('falls to 1x one pixel past what 2x holds', () => {
    expect(copyScale(shownOf({ x: 0, y: 0, width: 8113, height: 600 }))).toBe(1)
  })
})

describe('sectionImagePath', () => {
  const section = { name: 'flow' }

  it("names the section after its page, in the project's folder", () => {
    expect(sectionImagePath('/out', PAGE, section, 'light')).toBe(
      join('/out', 'studio', 'home.section-flow.light.png'),
    )
  })

  it('adds the scale past 1x', () => {
    expect(sectionImagePath('/out', PAGE, section, 'dark', 2)).toBe(
      join('/out', 'studio', 'home.section-flow.dark@2x.png'),
    )
  })
})

const shell = await launchShellOrNull()

afterAll(async () => {
  await shell?.close()
}, SHELL_HOOK_TIMEOUT_MS)

// Red in the light theme and blue in the dark one, so a pixel names the theme.
const THEMED = `<!doctype html><html lang="en"><head><title>hero</title><style>body { margin: 0; height: 100vh; background: light-dark(#ff0000, #0000ff) }</style></head><body></body></html>`
const SLIDER = `<!doctype html><html lang="en"><head><title>dial</title><style>body { margin: 0; height: 100vh; background: #00ff00 } input { all: unset; position: absolute; inset: 0; background: #000 }</style></head><body><input type="range" data-binds="--size"></body></html>`

const HERO = frameOf('hero', { box: { x: 50, y: 50, width: 200, height: 100 } })
const ABOUT = frameOf('about', {
  box: { x: 300, y: 50, width: 200, height: 100 },
})
const BOX = { x: 0, y: 0, width: 600, height: 200 }

/** The color at a board point of an image shifted by `sectionBounds`, as `#rrggbb`. */
function colorAt(bytes: Buffer, x: number, y: number, scale: number): string {
  const { data, width } = PNG.sync.read(bytes)
  const at = ((y + 66) * scale * width + (x + 40) * scale) * 4
  return `#${[...data.subarray(at, at + 3)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** The darkest gray in the first 100 px of a `BOX` section's name strip, off its edges, copied at 2x. */
function darkestOnStrip(bytes: Buffer): string {
  const { data, width } = PNG.sync.read(bytes)
  const reds = Array.from({ length: 44 }, (_, row) => {
    const from = ((row + 84) * width + 88) * 4
    return data.subarray(from, from + 200 * 4).filter((_, at) => at % 4 === 0)
  })
  const darkest = Math.min(...reds.flatMap((row) => [...row]))
  return `#${darkest.toString(16).padStart(2, '0').repeat(3)}`
}

describe.skipIf(shell === null)(
  'a rendered section',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    let browser: Browser
    let board: TempBoard
    let out: string

    beforeAll(() => {
      browser = requireShell(shell)
    }, SHELL_HOOK_TIMEOUT_MS)

    afterEach(() => {
      board.cleanup()
      rmSync(out, { recursive: true, force: true })
    })

    async function hosted<T>(run: (baseUrl: string) => Promise<T>): Promise<T> {
      board = writeBoard({
        'studio/home/hero.html': THEMED,
        'studio/home/about.html': THEMED,
        'studio/home/dial.html': SLIDER,
      })
      out = mkdtempSync(join(tmpdir(), 'frameboard-sections-'))
      const host = await startFrameHost({ root: board.root, facesDir: out })
      try {
        return await run(host.url)
      } finally {
        await host.close()
      }
    }

    function copy(
      shown: ReturnType<typeof shownOf>,
      flipped: string[] = [],
    ): Promise<Buffer> {
      return hosted((url) =>
        createWarmSectionRenderer({
          baseUrl: () => url,
          browser: createWarmBrowser(async () => browser),
        })(shown, 'light', new Set(flipped)),
      )
    }

    it('writes one image per theme, naming the page and the section', async () => {
      const images = await hosted((baseUrl) =>
        captureSectionImages(browser, {
          baseUrl,
          shown: shownOf(BOX, [HERO, ABOUT]),
          themes: ['light', 'dark'],
          out,
        }),
      )

      expect(images).toEqual([
        {
          ref: 'studio/home',
          section: 'flow',
          theme: 'light',
          path: join(out, 'studio', 'home.section-flow.light.png'),
          width: 680,
          height: 306,
          scale: 1,
        },
        expect.objectContaining({ theme: 'dark' }),
      ])
      const { width, height } = PNG.sync.read(
        readFileSync(images[0]?.path ?? ''),
      )
      expect([width, height]).toEqual([680, 306])
    })

    it('lays the frames on the plate over the canvas color', async () => {
      const image = await copy(shownOf(BOX, [HERO, ABOUT]))

      expect([
        colorAt(image, 60, 60, 2),
        colorAt(image, 310, 60, 2),
        colorAt(image, -20, 100, 2),
      ]).toEqual(['#ff0000', '#ff0000', SECTION_COLORS.light.background])
      // #ececec under 5% of #1a1a1a.
      expect(colorAt(image, 270, 100, 2)).toBe('#e1e1e1')
    })

    it('shows a frame flipped alone in its own theme', async () => {
      const image = await copy(shownOf(BOX, [HERO, ABOUT]), [ABOUT.ref])

      expect([colorAt(image, 60, 60, 2), colorAt(image, 310, 60, 2)]).toEqual([
        '#ff0000',
        '#0000ff',
      ])
    })

    it("fills a picked section's ribbon above its edge", async () => {
      const image = await copy(shownOf(BOX, [HERO], 'picked'))

      expect(colorAt(image, 500, -13, 2)).toBe(SECTION_COLORS.light.primaryFill)
    })

    it('draws a plain name in the text color', async () => {
      const image = await copy(shownOf(BOX, [HERO]))

      expect(darkestOnStrip(image)).toBe(SECTION_COLORS.light.foreground)
    })

    it('outlines a plain strip inside its edge', async () => {
      const image = await copy(shownOf(BOX, [HERO]))

      // #1a1a1a at 22% over the fill, being #ececec under 5% of it.
      expect([colorAt(image, 0, -13, 2), colorAt(image, 1, -13, 2)]).toEqual([
        '#b5b5b5',
        '#e1e1e1',
      ])
    })

    it('grows the outline with the strip of a wide section', async () => {
      const wide = { ...BOX, width: 2560 }

      const image = await copy(shownOf(wide, [HERO]))

      // A strip twice as high starts 26 px further up, so this reads its middle.
      expect([colorAt(image, 1, 0, 2), colorAt(image, 2, 0, 2)]).toEqual([
        '#b5b5b5',
        '#e1e1e1',
      ])
    })

    it('draws no outline on a toned strip', async () => {
      const image = await copy(shownOf(BOX, [HERO], 'current'))

      expect(colorAt(image, 0, -13, 2)).toBe(colorAt(image, 500, -13, 2))
    })

    it('hides a drawn control, as a copied frame does', async () => {
      const dial = { ...HERO, name: 'dial', ref: 'studio/home/dial' }

      const image = await copy(shownOf(BOX, [dial]))

      expect(colorAt(image, 60, 60, 2)).toBe('#00ff00')
    })
  },
)
