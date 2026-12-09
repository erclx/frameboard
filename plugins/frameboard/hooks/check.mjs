import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { findInstall } from '../lib/resolve.mjs'

// Runs the installed content check on an agent's write, inside the plugin since
// the loader refuses a hook outside it. Every path exits 0, since the write
// stands and a failure would only print an error the agent cannot act on.

try {
  const install = findInstall()
  const entry = install && join(install.dist, 'hook.js')
  if (entry && existsSync(entry)) {
    spawnSync(process.execPath, [entry], { stdio: 'inherit' })
  }
} catch {
  // The write stands whatever the check finds, so a failure prints nothing.
}
process.exit(0)
