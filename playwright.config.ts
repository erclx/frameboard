import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { defineConfig, devices } from '@playwright/test'

// The test:e2e scripts export the offset; a bare `playwright test` derives the
// same one, so a linked worktree never serves on the main checkout's port.
const offset =
  process.env.WORKTREE_PORT_OFFSET ??
  execFileSync('bash', ['scripts/worktree-port.sh'], {
    encoding: 'utf8',
  }).trim()
const port = 4173 + Number(offset)
const E2E_STATE = mkdtempSync(join(tmpdir(), 'frameboard-e2e-state-'))
const serve = `node dist/cli.js serve --root test/fixtures/boards/basic --no-open --port ${port}`

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  testIgnore: ['perf/**', 'desktop/**'],
  fullyParallel: true,
  // Locally, the default of half the cores spawns a `serve` child and its board
  // watcher per worker, and runs lost specs to EMFILE. CI keeps its default.
  workers: process.env.CI ? undefined : '25%',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // CI uploads playwright-report/ from a failed job alone, so the html
  // reporter keeps a retry's trace only when every attempt of a test failed.
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // A state folder of its own, so the served fixture never joins the developer's recent boards.
    env: {
      ...process.env,
      XDG_STATE_HOME: E2E_STATE,
      LOCALAPPDATA: E2E_STATE,
    } as Record<string, string>,
    // CI downloads dist/ from the build job and sets DIST_PREBUILT, so the
    // server starts on that output rather than rebuilding it.
    command: process.env.DIST_PREBUILT ? serve : `bun run build && ${serve}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
