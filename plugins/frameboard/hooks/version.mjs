import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { findInstall } from '../lib/resolve.mjs'

// Notes a mismatch between the installed frameboard and this plugin, a hook
// since it compares deterministically. It exits 0 and never orders a halt,
// since it cannot tell whether the task touches the CLI.

const FIXES = {
  plugin: 'Tell the developer to update the plugin, since the CLI is newer.',
  dependency:
    'Tell the developer to update the frameboard dependency of this project, which a global install would not change.',
  checkout:
    "Tell the developer this checkout's own build is stale, which 'bun run build' refreshes and a global install would not.",
  global:
    "Tell the developer to update the CLI with 'npm install -g frameboard'.",
}

function pluginVersion() {
  const root = process.env.CLAUDE_PLUGIN_ROOT || join(import.meta.dirname, '..')
  try {
    const manifest = JSON.parse(
      readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'),
    )
    return typeof manifest?.version === 'string' ? manifest.version : ''
  } catch {
    return ''
  }
}

/** Whether `a` is older than or equal to `b`, comparing each dotted part as a number. */
function isAtMost(a, b) {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return diff < 0
  }
  return true
}

function note() {
  const plugin = pluginVersion()
  if (!plugin) return ''
  const install = findInstall()
  if (!install) {
    return `frameboard plugin ${plugin} is installed but the frameboard command is not found. Install it with 'npm install -g frameboard'.`
  }
  const run = spawnSync(
    process.execPath,
    [join(install.dist, 'cli.js'), '--version'],
    { encoding: 'utf8' },
  )
  const cli = run.status === 0 ? run.stdout.trim() : ''
  if (!cli || cli === plugin) return ''
  // The fix depends on which side is older and where the CLI resolved from, so
  // the note names the install it found and the side to update.
  const fix = isAtMost(plugin, cli) ? FIXES.plugin : FIXES[install.from]
  return `frameboard plugin ${plugin} does not match the frameboard ${cli} at ${install.dist}. ${fix}`
}

try {
  const line = note()
  if (line) process.stdout.write(`${line}\n`)
} catch {
  // The session starts whatever this hook finds, so a failure prints nothing.
}
process.exit(0)
