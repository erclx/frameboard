// A command the test-locked run cases hand the wrapper, run by the test's own
// Node so every process it starts is a child taskkill /T reaches on Windows.
// Usage: node test-locked-stub.mjs <shape> <marker> [orphan marker]
// Every shape ends on its own in about two minutes, so a leak cannot outlive the run.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SELF = fileURLToPath(import.meta.url)
const LIFETIME_MS = 120_000
const [shape, marker, orphan] = process.argv.slice(2)

function start(...args) {
  return spawn(process.execPath, [SELF, ...args], { stdio: 'inherit' })
}

function sleep() {
  setTimeout(() => {}, LIFETIME_MS)
}

switch (shape) {
  // One process, sleeping.
  case 'sleep':
    sleep()
    break
  // A parent that waits on a sleeping child, as `sleep & wait` does.
  case 'parent':
    start('sleep', marker).on('exit', (code) => process.exit(code ?? 1))
    break
  // A parent and child that both ignore TERM, so only KILL ends them.
  case 'deaf':
  case 'deaf-child':
    process.on('SIGTERM', () => {})
    if (shape === 'deaf') start('deaf-child', marker)
    sleep()
    break
  // Starts a middle process that leaves a sleeping orphan when it exits after
  // 6 s, then sleeps itself, as `(sleep & sleep 6) & exec sleep` does.
  case 'orphaner':
    start('middle', orphan).unref()
    sleep()
    break
  case 'middle':
    start('sleep', marker).unref()
    setTimeout(() => process.exit(0), 6000)
    break
  default:
    console.error(`test-locked-stub: unknown shape '${shape}'`)
    process.exit(2)
}
