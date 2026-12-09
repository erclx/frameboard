import type { Browser } from 'playwright-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import {
  launchShellOrNull,
  requireShell,
  SHELL_HOOK_TIMEOUT_MS,
  SHELL_TEST_TIMEOUT_MS,
} from '../../../../test/support/headless-shell'
import { serveRendered } from '../../../../test/support/rendered-board'
import { type TempBoard, writeBoard } from '../../../../test/support/temp-board'
import { checkRendered } from './rendered'

const REF = 'studio/home/hero'

function heroPage(css: string, body: string): string {
  return `<!doctype html><html lang="en"><head><title>hero</title><style>${css}</style></head><body>${body}</body></html>`
}

/** One frame at 400 by 200 whose body is `body`, styled by `css`, its entry taking `entry`. */
function heroBoard(
  css: string,
  body: string,
  entry: object = {},
): Record<string, string> {
  return {
    'studio/home/hero.html': heroPage(css, body),
    'studio/home/layout.json': JSON.stringify({
      version: 1,
      frames: {
        hero: { x: 0, y: 0, width: 400, height: 200, order: 0, ...entry },
      },
    }),
  }
}

const STICKY_PAGE = {
  css: 'body { margin: 0 } section { height: 3800px } h2 { position: sticky; top: 0; margin: 0 }',
  body: '<section><h2>Pinned</h2></section>',
}

const shell = await launchShellOrNull()

describe.skipIf(shell === null)(
  'the layout rules',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    let browser: Browser
    let board: TempBoard

    beforeAll(() => {
      browser = requireShell(shell)
    }, SHELL_HOOK_TIMEOUT_MS)

    afterEach(() => {
      board.cleanup()
    })

    afterAll(async () => {
      await browser.close()
    }, SHELL_HOOK_TIMEOUT_MS)

    async function checkHero(css: string, body: string, entry: object = {}) {
      board = writeBoard(heroBoard(css, body, entry))
      const served = await serveRendered(board.root)
      try {
        return await checkRendered(browser, {
          baseUrl: served.url,
          root: board.root,
          frame: served.target(REF),
          config: {},
        })
      } finally {
        await served.close()
      }
    }

    // Read off a probe page, so a test names the edge without the reader under test.
    async function paintedBottom(css: string, body: string) {
      const probe = await browser.newPage({
        viewport: { width: 400, height: 200 },
      })
      try {
        await probe.setContent(heroPage(css, body))
        return await probe.evaluate(() =>
          Math.ceil(
            document.querySelector('span')?.getBoundingClientRect().bottom ?? 0,
          ),
        )
      } finally {
        await probe.close()
      }
    }

    it('names the first element past the box and how many more', async () => {
      const findings = await checkHero(
        'div { height: 150px }',
        '<div>one</div><div>two</div><div>three</div>',
      )

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringContaining(
            '<div> at element 6 first past the box and 1 more element is',
          ),
        },
      ])
    })

    describe('on a scroll frame', () => {
      const DESKTOP = { width: 1440, height: 900, scroll: true }

      it('draws no clipped for a sticky page past its height', async () => {
        const findings = await checkHero(
          STICKY_PAGE.css,
          STICKY_PAGE.body,
          DESKTOP,
        )

        expect(findings).toEqual([])
      })

      it('still reports content past its width', async () => {
        const findings = await checkHero(
          `${STICKY_PAGE.css} h2 { width: 1600px }`,
          STICKY_PAGE.body,
          DESKTOP,
        )

        expect(findings).toMatchObject([
          {
            rule: 'clipped',
            message: expect.stringMatching(/1600 px wide in its 1440 px width/),
          },
        ])
        expect(findings[0]?.message).not.toContain('px tall')
      })

      it('draws no viewport for a section sized off the screen height', async () => {
        const findings = await checkHero(
          'body { margin: 0 } section { height: 100vh }',
          '<section>Hero</section><section>Next</section>',
          DESKTOP,
        )

        expect(findings).toEqual([])
      })

      it('draws clipped for the same sticky page without the key', async () => {
        const findings = await checkHero(STICKY_PAGE.css, STICKY_PAGE.body, {
          width: 1440,
          height: 900,
        })

        expect(findings).toMatchObject([{ rule: 'clipped' }])
      })
    })

    it('reports content wider than the box as clipped', async () => {
      const findings = await checkHero(
        'div { width: 600px }',
        '<div>wide</div>',
      )

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringMatching(
            /px wide .*Reflow or shorten the content to fit its 400 px width/,
          ),
        },
      ])
    })

    it('advises frame fit for content taller than the box alone', async () => {
      const findings = await checkHero(
        'div { height: 300px }',
        '<div>tall</div>',
      )

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringMatching(
            /Run frame fit, run frame resize --scroll for a page meant to scroll, or shorten the content\.$/,
          ),
        },
      ])
    })

    it('advises frame fit for the height and reflowing for the width when both overflow', async () => {
      const findings = await checkHero(
        'div { width: 600px; height: 300px }',
        '<div>both</div>',
      )

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringMatching(
            /Run frame fit for the height, and reflow or shorten the content to fit its 400 px width\.$/,
          ),
        },
      ])
    })

    it('reports unwrapped text running past the width though its block fits', async () => {
      const findings = await checkHero(
        'h1 { white-space: nowrap }',
        '<h1>A heading far longer than the frame is wide</h1>',
      )

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringMatching(
            /px wide in its 400 px width, so the board cuts it off, <h1> at element 5 first past the box\./,
          ),
        },
      ])
    })

    it('reports wrapped text spilling below a block shorter than it', async () => {
      const findings = await checkHero(
        'p { height: 20px; margin: 0 }',
        `<p>${'Many words that wrap onto line after line '.repeat(30)}</p>`,
      )

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringMatching(
            /px tall in its 200 px height, so the board cuts it off, <p> at element 5 first past the box\./,
          ),
        },
      ])
    })

    it('reads a tight line height flush with the bottom edge as no finding', async () => {
      const findings = await checkHero(
        'body { margin: 0 } div { height: 152px } h1 { margin: 0; font-size: 48px; line-height: 1 }',
        '<div></div><h1>Heading</h1>',
      )

      expect(findings).toEqual([])
    })

    it('reads a tight line height heading wrapping its text in a link as no finding', async () => {
      const findings = await checkHero(
        'body { margin: 0 } div { height: 152px } h1 { margin: 0; font-size: 48px; line-height: 1 }',
        '<div></div><h1><a href="#">Heading</a></h1>',
      )

      expect(findings).toEqual([])
    })

    it('reports a padded inline badge painting past the bottom edge to its painted bottom', async () => {
      const css =
        'body { margin: 0 } div { height: 152px } h1 { margin: 0; font-size: 48px; line-height: 1 } span { padding: 12px 0; background: red }'
      const body = '<div></div><h1><span>Heading</span></h1>'
      const painted = await paintedBottom(css, body)
      const findings = await checkHero(css, body)

      expect(findings).toMatchObject([
        {
          rule: 'clipped',
          message: expect.stringContaining(
            `${painted} px tall in its 200 px height, so the board cuts it off, <span> at element 7 first past`,
          ),
        },
      ])
    })

    it('reads unwrapped text cropped by its own block as no finding', async () => {
      const findings = await checkHero(
        'p { width: 100px; overflow: hidden; white-space: nowrap }',
        '<p>A line far longer than the paragraph holds, and longer than the frame is wide</p>',
      )

      expect(findings).toEqual([])
    })

    it('reads text cut by an ellipsis as no finding', async () => {
      const findings = await checkHero(
        'p { width: 100px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }',
        '<p>A line far longer than the paragraph holds</p>',
      )

      expect(findings).toEqual([])
    })

    it('reads an image cropped by overflow hidden as no finding', async () => {
      const findings = await checkHero(
        '.crop { width: 100px; height: 100px; overflow: hidden } .crop div { width: 300px; height: 300px }',
        '<div class="crop"><div></div></div>',
      )

      expect(findings).toEqual([])
    })

    it('warns on a block a script resizes to the window height on resize', async () => {
      const findings = await checkHero(
        'body { margin: 0 }',
        '<div id="spacer"></div><script>const size = () => { spacer.style.height = `${innerHeight}px` }; size(); addEventListener("resize", size)</script>',
        { hugHeight: true },
      )

      expect(findings).toMatchObject([{ rule: 'viewport' }])
    })

    it('reads a fixed-height frame growing with the viewport as no finding', async () => {
      const findings = await checkHero(
        'body { margin: 0 }',
        '<div id="spacer"></div><script>const size = () => { spacer.style.height = `${innerHeight}px` }; size(); addEventListener("resize", size)</script>',
      )

      expect(findings).toEqual([])
    })

    it('warns on a hugging frame whose section uses 100vh', async () => {
      const findings = await checkHero(
        'body { margin: 0 } section { height: 100vh }',
        '<section>Hero</section>',
        { hugHeight: true },
      )

      expect(findings).toMatchObject([{ rule: 'viewport' }])
    })

    it('reads a 100vh element cropped by overflow hidden as no finding', async () => {
      const findings = await checkHero(
        '.crop { height: 100px; overflow: hidden } .crop div { height: 100vh }',
        '<div class="crop"><div></div></div>',
        { hugHeight: true },
      )

      expect(findings).toEqual([])
    })

    it('reports an absolute element escaping its cropping ancestor as clipped', async () => {
      const findings = await checkHero(
        'body { margin: 0; position: relative } .crop { height: 40px; overflow: hidden } .badge { position: absolute; top: 260px; width: 20px; height: 20px }',
        '<div class="crop"><div class="badge"></div></div>',
      )

      expect(findings).toMatchObject([{ rule: 'clipped' }])
    })

    it('reads an absolute element its cropping ancestor anchors as no finding', async () => {
      const findings = await checkHero(
        '.crop { position: relative; height: 40px; overflow: hidden } .badge { position: absolute; top: 260px; width: 20px; height: 20px }',
        '<div class="crop"><div class="badge"></div></div>',
      )

      expect(findings).toEqual([])
    })

    it('names the panel that scrolls by its element index', async () => {
      const findings = await checkHero(
        '.panel { height: 50px; overflow: auto } .panel div { height: 80px }',
        '<div class="panel"><div>long</div></div>',
      )

      expect(findings).toMatchObject([
        {
          rule: 'scrollbar',
          message: expect.stringContaining('<div> at element 5'),
        },
      ])
    })

    it('names the theme when only one theme trips a rule', async () => {
      const findings = await checkHero(
        '[data-theme="dark"] div { height: 400px }',
        '<div>tall in dark</div>',
      )

      expect(findings).toMatchObject([
        { rule: 'clipped', message: expect.stringMatching(/^In dark, /) },
      ])
    })
  },
)
