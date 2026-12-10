import { utilityProcess } from 'electron'

/** How an install of the capture browser ended, which the Help menu reports in a dialog. */
export type InstallResult = { ok: true } | { ok: false; message: string }

let installing: Promise<InstallResult> | undefined

/**
 * Installs `chromium-headless-shell` through the bundled playwright-core's own
 * installer, so the revision matches what the bundled CLI launches. A second
 * press while one runs waits on the same install.
 */
export function installCaptureBrowser(cli: string): Promise<InstallResult> {
  installing ??= install(cli).finally(() => {
    installing = undefined
  })
  return installing
}

function install(cli: string): Promise<InstallResult> {
  return new Promise((resolve) => {
    const child = utilityProcess.fork(
      cli,
      ['install', 'chromium-headless-shell'],
      { stdio: 'pipe', serviceName: 'Frameboard capture browser install' },
    )
    let output = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString()
    })
    child.once('exit', (code) => {
      resolve(
        code === 0
          ? { ok: true }
          : {
              ok: false,
              message:
                lastLine(output) ??
                'The capture browser did not install. Check the connection and try again.',
            },
      )
    })
  })
}

function lastLine(text: string): string | undefined {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .at(-1)
}
