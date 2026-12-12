import { readFileSync } from 'node:fs'

import type { Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { FrameboardError } from '@/shared/errors'

import {
  launchShellOrNull,
  SHELL_HOOK_TIMEOUT_MS,
  SHELL_TEST_TIMEOUT_MS,
} from '../../../test/support/headless-shell'
import {
  installCommands,
  launchCaptureBrowser,
  MEASURE_ARGS,
  PLAYWRIGHT_VERSION,
} from './browser'

const BROWSER = { name: 'stub browser' } as unknown as Browser

async function missingShell(): Promise<Browser> {
  throw new Error("Executable doesn't exist at /ms-playwright/shell\nmore")
}

async function refusal() {
  try {
    await launchCaptureBrowser({ purpose: 'capture', launch: missingShell })
  } catch (error) {
    if (error instanceof FrameboardError) return error
    throw error
  }
  throw new Error('Expected a refusal.')
}

describe('launchCaptureBrowser', () => {
  it('launches the headless shell', async () => {
    const browser = await launchCaptureBrowser({
      purpose: 'capture',
      launch: async () => BROWSER,
    })

    expect(browser).toBe(BROWSER)
  })

  it('refuses browser-not-found, exit 9, when the shell does not launch', async () => {
    const error = await refusal()

    expect(error.code).toBe('browser-not-found')
    expect(error.exitCode).toBe(9)
  })

  it('names the pinned install command in the refusal', async () => {
    const error = await refusal()

    expect(error.message).toContain(
      `npx playwright-core@${PLAYWRIGHT_VERSION} install chromium-headless-shell`,
    )
    expect(error.message).toContain(
      `bunx playwright-core@${PLAYWRIGHT_VERSION} install chromium-headless-shell`,
    )
  })

  it("carries the launch error's first line in the details", async () => {
    const error = await refusal()

    expect(error.details.error).toBe(
      "Executable doesn't exist at /ms-playwright/shell",
    )
  })
})

describe('installCommands', () => {
  it('names the version bun.lock resolves for playwright-core', () => {
    const lock = readFileSync(
      new URL('../../../bun.lock', import.meta.url),
      'utf8',
    )
    const resolved = /"playwright-core": \["playwright-core@([^"]+)"/.exec(
      lock,
    )?.[1]

    expect(installCommands().npx).toBe(
      `npx playwright-core@${resolved} install chromium-headless-shell`,
    )
  })
})

const shell = await launchShellOrNull()
await shell?.close()

describe.skipIf(shell === null)(
  'launchCaptureBrowser with MEASURE_ARGS',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    let browser: Browser

    beforeAll(async () => {
      browser = await launchCaptureBrowser({
        purpose: 'measure',
        args: MEASURE_ARGS,
      })
    }, SHELL_HOOK_TIMEOUT_MS)

    afterAll(async () => {
      await browser.close()
    }, SHELL_HOOK_TIMEOUT_MS)

    it('lays text out at fractional advances, as desktop Chrome does', async () => {
      // A web font, since hinting moves only a downloaded face's advances.
      const lora = readFileSync(
        new URL('../../../test/fixtures/fonts/lora.woff2', import.meta.url),
      ).toString('base64')
      const page = await browser.newPage()
      await page.setContent(
        `<style>@font-face { font-family: Lora; src: url(data:font/woff2;base64,${lora}) }</style><span style="font: 24px Lora">Wipes in beside it, same press</span>`,
      )

      const width = await page.evaluate(async () => {
        await document.fonts.ready
        return document.querySelector('span')?.getBoundingClientRect().width
      })

      expect(Number.isInteger(width)).toBe(false)
    })
  },
)
