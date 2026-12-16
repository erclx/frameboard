import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { utilityProcess } from 'electron'

/** How an install of the capture browser ended, which the Help menu reports in a dialog. */
export type InstallResult = { ok: true } | { ok: false; message: string }

let installing: Promise<InstallResult> | undefined

/**
 * Installs `chromium-headless-shell` through the bundled playwright-core's own
 * installer, so the revision matches what the bundled CLI launches. A second
 * press while one runs waits on the same install.
 */
export function installCaptureBrowser(
  cli: string,
  { again = false }: { again?: boolean } = {},
): Promise<InstallResult> {
  installing ??= install(cli, again).finally(() => {
    installing = undefined
  })
  return installing
}

/** True when the browser the bundled CLI launches is on this machine. */
export async function hasCaptureBrowser(cli: string): Promise<boolean> {
  const { output } = await runInstaller(cli, ['--dry-run'])
  return holdsBrowser(output)
}

/** Whether the first place a dry run names, the browser's own, holds a finished install. */
export function holdsBrowser(dryRun: string): boolean {
  const place = /^\s*Install location:\s+(.+?)\s*$/m.exec(dryRun)?.[1]
  return place !== undefined && existsSync(join(place, 'INSTALLATION_COMPLETE'))
}

async function install(cli: string, again: boolean): Promise<InstallResult> {
  const { code, errors } = await runInstaller(cli, again ? ['--force'] : [])
  if (code === 0) return { ok: true }
  return {
    ok: false,
    message:
      lastLine(errors) ??
      'The capture browser did not install. Check the connection and try again.',
  }
}

function runInstaller(
  cli: string,
  flags: readonly string[],
): Promise<{ code: number; output: string; errors: string }> {
  return new Promise((resolve) => {
    const child = utilityProcess.fork(
      cli,
      ['install', ...flags, 'chromium-headless-shell'],
      { stdio: 'pipe', serviceName: 'Frameboard capture browser install' },
    )
    let output = ''
    let errors = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString()
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      errors += chunk.toString()
    })
    child.once('exit', (code) => resolve({ code, output, errors }))
  })
}

function lastLine(text: string): string | undefined {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .at(-1)
}
