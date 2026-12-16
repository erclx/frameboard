import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { holdsBrowser } from './capture-browser'

// Electron's package answers only inside an Electron process.
vi.mock('electron', () => ({ utilityProcess: {} }))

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
