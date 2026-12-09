import { spawn } from 'node:child_process'
import { join } from 'node:path'

import { findInstall } from '../lib/resolve.mjs'

// Follows this session's board inbox, one line per note. A monitor that exits
// never restarts and each line wakes the session, so with no install or no
// session id it stays alive and silent.

function follow() {
  if (!process.env.CLAUDE_CODE_SESSION_ID) return false
  const install = findInstall()
  if (!install) return false
  const child = spawn(
    process.execPath,
    [join(install.dist, 'cli.js'), 'inbox', '--follow'],
    { stdio: ['ignore', 'inherit', 'ignore'] },
  )
  // The CLI took this process's place in the shell script, so its exit ends
  // the monitor and a stop signal reaches it.
  child.on('exit', (code) => process.exit(code ?? 0))
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => child.kill(signal))
  }
  return true
}

let following = false
try {
  following = follow()
} catch {
  following = false
}
// A timer holds the event loop open, so the silent monitor never exits.
if (!following) setInterval(() => {}, 2 ** 30)
