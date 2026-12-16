// Prints and installs as `playwright install` does, into the folder
// `FAKE_BROWSERS` names. `FAKE_OFFLINE` fails the download.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const place = join(process.env.FAKE_BROWSERS, 'chromium_headless_shell-1255')

if (process.argv.includes('--dry-run')) {
  console.log(`Chrome Headless Shell\n  Install location:    ${place}`)
} else if (process.env.FAKE_OFFLINE) {
  console.error('Downloading Chrome Headless Shell')
  console.error('getaddrinfo ENOTFOUND cdn.playwright.dev')
  process.exitCode = 1
} else {
  mkdirSync(place, { recursive: true })
  writeFileSync(join(place, 'INSTALLATION_COMPLETE'), '')
}
