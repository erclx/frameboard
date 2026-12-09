import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { startFrameHost } from '@/server/capture/host'

import {
  launchShellOrNull,
  requireShell,
  SHELL_TEST_TIMEOUT_MS,
} from '../../../test/support/headless-shell'
import { writeBoard } from '../../../test/support/temp-board'
import { componentScript } from './script'

describe('componentScript', () => {
  it('names each main by its tag beside its markup', () => {
    const script = componentScript([
      { name: 'fb-chip', definition: '<span><slot></slot></span>' },
    ])

    expect(script).toContain('{"fb-chip":"<span><slot></slot></span>"}')
  })
})

const shell = await launchShellOrNull()

afterAll(async () => {
  await shell?.close()
})

const CHIP = readFileSync(
  join(
    import.meta.dirname,
    '../../../test/fixtures/frames/component-chip.html',
  ),
  'utf8',
)

const DOT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>'

interface Copy {
  text: string
  color: string
  image: string
  loaded: boolean
}

describe.skipIf(shell === null)(
  'a frame drawing copies of a main',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    /** Each `fb-chip` copy in the served hero frame, read off its shadow root. */
    async function copies(frame: string): Promise<Copy[]> {
      const board = writeBoard({
        'site/home/hero.html': frame,
        'site/assets/components/fb-chip.html': CHIP,
        'site/assets/components/dot.svg': DOT,
      })
      const faces = mkdtempSync(join(tmpdir(), 'frameboard-faces-'))
      const host = await startFrameHost({ root: board.root, facesDir: faces })
      const page = await requireShell(shell).newPage()
      try {
        await page.goto(`${host.url}/frames/site/home/hero.html`)
        await page.waitForFunction(() =>
          [...document.querySelectorAll('fb-chip')].every(
            (copy) => copy.shadowRoot?.querySelector('img')?.complete,
          ),
        )
        return await page.evaluate(() =>
          [...document.querySelectorAll('fb-chip')].map((copy) => {
            const root = copy.shadowRoot
            const span = root?.querySelector('span')
            const image = root?.querySelector('img')
            return {
              text: copy.textContent ?? '',
              color: span ? getComputedStyle(span).color : '',
              image: image?.src ?? '',
              loaded: (image?.naturalWidth ?? 0) > 0,
            }
          }),
        )
      } finally {
        await page.close()
        await host.close()
        board.cleanup()
        rmSync(faces, { recursive: true, force: true })
      }
    }

    it('draws every copy from the main, each keeping its own variant and text', async () => {
      const drawn = await copies(
        '<!doctype html><html lang="en"><head><title>hero</title></head><body><fb-chip>Draft</fb-chip><fb-chip variant="accent">Published</fb-chip></body></html>',
      )

      expect(drawn.map(({ text, color }) => ({ text, color }))).toEqual([
        { text: 'Draft', color: 'rgb(0, 0, 255)' },
        { text: 'Published', color: 'rgb(255, 0, 0)' },
      ])
    })

    it("loads the main's own image from the components folder", async () => {
      const [drawn] = await copies(
        '<!doctype html><html lang="en"><head><title>hero</title></head><body><fb-chip></fb-chip></body></html>',
      )

      expect(drawn?.image).toMatch(
        /\/frames\/site\/assets\/components\/dot\.svg$/,
      )
      expect(drawn?.loaded).toBe(true)
    })
  },
)
