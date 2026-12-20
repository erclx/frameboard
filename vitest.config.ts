import { playwright } from '@vitest/browser-playwright'
import { defineConfig, mergeConfig } from 'vitest/config'

import { ownTesterFrame } from './scripts/lib/tester-frame.ts'
import viteConfig from './vite.config.ts'

// The dev proxy sends a frame iframe's request on to the board server
// `scripts/dev.ts` starts, which no test run starts, so tests drop it. It is stripped before the
// merge, since `mergeConfig` skips an `undefined` and deep-merges a `{}`.
const { proxy: _proxy, ...server } = viteConfig.server ?? {}

export default mergeConfig(
  { ...viteConfig, server },
  defineConfig({
    root: import.meta.dirname,
    // The base config's `strictPort: true` suits dev and preview, which must
    // fail loud on a taken port, but it reaches vitest's browser server too,
    // so parallel runs fail with "Port 63315 is already in use". Let it hop.
    server: { strictPort: false },
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: 'node',
            environment: 'node',
            include: [
              'src/{cli,server,shared}/**/*.test.ts',
              'scripts/**/*.test.ts',
              'plugins/**/*.test.ts',
            ],
            // Read off a live document, so they run in the browser below.
            exclude: ['src/shared/frame-bridge/elements.test.ts'],
            // Only catches a hang, so it sits past the 20 s `serve.test.ts`
            // gives the child process it starts, the slowest start here.
            testTimeout: 30_000,
          },
        },
        {
          extends: true,
          test: {
            name: 'browser',
            include: [
              'src/client/**/*.test.{ts,tsx}',
              'src/frame-bridge/**/*.test.ts',
              'src/shared/frame-bridge/elements.test.ts',
            ],
            setupFiles: ['src/test/setup.ts'],
            // Vitest's own browser defaults, pinned so a change to them shows
            // here. They run in the page, so a page that stops running stops
            // them too, and scripts/test-locked.ts bounds the whole run.
            testTimeout: 15_000,
            hookTimeout: 30_000,
            // A frame's bridge can answer past `expect.poll`'s 1 s default on a
            // loaded machine, so a poll waits 5 s, still well inside the test.
            expect: { poll: { timeout: 5_000 } },
            browser: {
              enabled: true,
              // The provider finds a file's frame by a name every tester
              // iframe shares, which a loaded run answers with the file before.
              provider: ownTesterFrame(playwright()),
              headless: true,
              // Wide enough for the board's panels, which hide below 1024.
              viewport: { width: 1280, height: 800 },
              instances: [{ browser: 'chromium' }],
            },
          },
        },
      ],
    },
  }),
)
