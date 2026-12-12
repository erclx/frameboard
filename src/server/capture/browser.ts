import type { Browser } from 'playwright-core'

import { FrameboardError } from '@/shared/errors'

import manifest from '../../../package.json' with { type: 'json' }

/**
 * The exact `playwright-core` this copy launches, so the printed install
 * command fetches the browser revision it pins.
 */
export const PLAYWRIGHT_VERSION: string =
  manifest.dependencies['playwright-core']

/** Launches a browser, passing `args` on as Chromium switches. */
export type Launcher = (args?: readonly string[]) => Promise<Browser>

/**
 * Lays text out unhinted, at desktop Chrome's fractional advances, so a fit
 * leaves no line short. Capture and the checks keep the hinted default.
 */
export const MEASURE_ARGS: readonly string[] = ['--font-render-hinting=none']

/** The commands that install the browser capture launches. */
export function installCommands(): { npx: string; bunx: string } {
  const args = `playwright-core@${PLAYWRIGHT_VERSION} install chromium-headless-shell`
  return { npx: `npx ${args}`, bunx: `bunx ${args}` }
}

/**
 * Launches the pinned headless shell, never an installed Chrome, which
 * rasterizes text differently, and refuses `browser-not-found` rather than
 * download one unasked.
 */
export async function launchCaptureBrowser({
  purpose,
  launch = launchShell,
  args = [],
}: {
  purpose: string
  launch?: Launcher
  args?: readonly string[]
}): Promise<Browser> {
  try {
    return await launch(args)
  } catch (error) {
    const install = installCommands()
    throw new FrameboardError(
      'browser-not-found',
      `${purpose} needs Playwright's headless shell, and it did not launch. Install it with ${install.npx}, or ${install.bunx}.`,
      { purpose, install, error: firstLine(error) },
      { cause: error },
    )
  }
}

// A dynamic import, so a verb that never renders never loads the library.
async function launchShell(args: readonly string[] = []): Promise<Browser> {
  const { chromium } = await import('playwright-core')
  return chromium.launch({ args: [...args] })
}

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.split('\n').find((line) => line.trim() !== '') ?? message
}
