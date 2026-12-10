// Captures twice on one head and sorts each evidence image into noise, stale,
// equal, or failed, leaving both runs under `screenshots/drift/`. Exits 0 on
// drift or a reported failed case, and 1 when a capture ends with no report.
import { spawn } from 'node:child_process'
import { appendFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DRIFT_REPORT,
  type DriftReport,
  type FailedCase,
  type ImageFiles,
  listImages,
  matchFiles,
  readFailedCases,
  sortDrift,
} from './lib/evidence-drift.ts'

const COMMITTED = 'e2e/evidence'
const RUNS_ROOT = 'screenshots/drift'

interface Capture {
  images: ImageFiles
  failures: FailedCase[]
}

/** Runs one capture, passing its stderr through live and reading back the failure report it printed. */
async function capture(root: string): Promise<Capture> {
  console.log(`Capturing into ${root}`)
  const run = spawn('bun', ['run', 'screenshot'], {
    env: { ...process.env, FRAMEBOARD_EVIDENCE_ROOT: root },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  run.stderr.setEncoding('utf8')
  run.stderr.on('data', (chunk: string) => {
    stderr += chunk
    process.stderr.write(chunk)
  })
  const status = await new Promise<number | null>((resolve, reject) => {
    run.on('error', reject)
    run.on('close', resolve)
  })
  const failures = readFailedCases(stderr)
  if (status !== 0 && failures.length === 0) {
    // Nothing reported means the harness died before its loop, so its images measure nothing.
    console.error(
      `The capture into ${root} exited ${status ?? 'on a signal'} with no failed case reported, so it did not finish`,
    )
    process.exit(1)
  }
  if (status !== 0) {
    console.error(
      `The capture into ${root} exited ${status}, with ${failures.length} failed cases reported`,
    )
  }
  return { images: listImages(root), failures }
}

function list(name: string, images: readonly string[]): void {
  console.log(`\n${name}: ${images.length}`)
  for (const image of images) console.log(`  ${image}`)
}

/** Each failed case once, whichever runs reported it, with the first message seen. */
function mergeFailures(...runs: readonly FailedCase[][]): FailedCase[] {
  const byLabel = new Map<string, FailedCase>()
  for (const failure of runs.flat()) {
    if (!byLabel.has(failure.label)) byLabel.set(failure.label, failure)
  }
  return [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label))
}

function summarySection(name: string, images: readonly string[]): string {
  if (images.length === 0) return `### ${name}: 0\n`
  return `### ${name}: ${images.length}\n\n${images.map((image) => `- \`${image}\``).join('\n')}\n`
}

rmSync(RUNS_ROOT, { recursive: true, force: true })
const first = await capture(join(RUNS_ROOT, 'run-1'))
const second = await capture(join(RUNS_ROOT, 'run-2'))
const failures = mergeFailures(first.failures, second.failures)
const filter = process.env.SCREENSHOT_FILTER?.trim() ?? ''
const { noise, stale, equal, tolerated, failed } = sortDrift(
  listImages(COMMITTED),
  first.images,
  second.images,
  matchFiles,
  { failedCases: failures.map(({ label }) => label), filtered: filter !== '' },
)

const report: DriftReport = {
  filter,
  failedCases: failures.map(({ label }) => label),
}
writeFileSync(join(RUNS_ROOT, DRIFT_REPORT), `${JSON.stringify(report)}\n`)

list('noise', noise)
list('stale', stale)
list('failed', failed)
console.log(`\nfailed cases: ${failures.length}`)
for (const { label, message } of failures) console.log(`  ${label}: ${message}`)
console.log(`\nequal: ${equal.length}`)
list('of which within the raster tolerance', tolerated)
console.log(
  `\ntotal: ${noise.length + stale.length + equal.length + failed.length}`,
)

const summaryFile = process.env.GITHUB_STEP_SUMMARY
if (summaryFile) {
  appendFileSync(
    summaryFile,
    [
      '## Evidence drift',
      '',
      filter === '' ? 'Every case.' : `Cases matching \`${filter}\`.`,
      '',
      summarySection('Noise', noise),
      summarySection('Stale', stale),
      summarySection('Failed', failed),
      `### Failed cases: ${failures.length}\n`,
      ...failures.map(({ label, message }) => `- \`${label}\`: ${message}`),
      '',
      `### Equal: ${equal.length}, of which ${tolerated.length} within the raster tolerance\n`,
    ].join('\n'),
  )
}
