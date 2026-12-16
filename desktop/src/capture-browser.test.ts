import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  hasCaptureBrowser,
  holdsBrowser,
  installCaptureBrowser,
} from './capture-browser'

/** A stand-in for playwright-core's installer, over the folder `FAKE_BROWSERS` names. */
const INSTALLER = fileURLToPath(
  new URL('fixtures/installer.js', import.meta.url),
)

let cache: string

beforeEach(async () => {
  cache = await mkdtemp(join(tmpdir(), 'frameboard-browsers-'))
})

afterEach(async () => {
  await rm(cache, { recursive: true, force: true })
})

/** What `playwright install --dry-run` prints for the shell and what it needs beside it. */
const dryRun = () =>
  `Chrome Headless Shell 159.0.8154.6 (playwright chromium-headless-shell v1255)
  Install location:    ${join(cache, 'chromium_headless_shell-1255')}
  Download url:        https://cdn.playwright.dev/builds/cft/shell.zip

FFmpeg (playwright ffmpeg v1013)
  Install location:    ${join(cache, 'ffmpeg-1013')}
`

async function install(folder: string): Promise<void> {
  await mkdir(join(cache, folder))
  await writeFile(join(cache, folder, 'INSTALLATION_COMPLETE'), '')
}

describe('holdsBrowser', () => {
  it('holds once the revision the app launches finished installing', async () => {
    await install('chromium_headless_shell-1255')

    expect(holdsBrowser(dryRun())).toBe(true)
  })

  it('misses a browser of another revision', async () => {
    await install('chromium_headless_shell-1217')

    expect(holdsBrowser(dryRun())).toBe(false)
  })

  it('misses an install that never finished', async () => {
    await mkdir(join(cache, 'chromium_headless_shell-1255'))

    expect(holdsBrowser(dryRun())).toBe(false)
  })

  it('misses on output naming no place', () => {
    expect(holdsBrowser('')).toBe(false)
  })
})

describe('the installer', () => {
  beforeEach(() => {
    vi.stubEnv('FAKE_BROWSERS', cache)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('reads a browser as missing, then as there once it installs', async () => {
    const before = await hasCaptureBrowser(INSTALLER)

    const result = await installCaptureBrowser(INSTALLER)

    expect([before, result, await hasCaptureBrowser(INSTALLER)]).toEqual([
      false,
      { ok: true },
      true,
    ])
  })

  it('answers a failed install with its last line', async () => {
    vi.stubEnv('FAKE_OFFLINE', '1')

    expect(await installCaptureBrowser(INSTALLER)).toEqual({
      ok: false,
      message: 'getaddrinfo ENOTFOUND cdn.playwright.dev',
    })
  })
})
