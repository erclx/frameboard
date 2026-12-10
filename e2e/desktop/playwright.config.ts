import { defineConfig } from '@playwright/test'

// Drives the packaged desktop app named by FRAMEBOARD_APP, so it starts no
// web server and stays out of test:e2e. One worker, since each launch takes
// the app's single-instance lock and starts real `serve` processes.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
})
