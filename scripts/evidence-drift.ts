// Captures twice on one head and sorts each evidence image into noise, stale,
// equal, or failed, leaving both runs under `screenshots/drift/`. Exits 0 on
// drift or a reported failed case, and 1 when a capture ends with no report.
//
// A split run takes three modes in turn. `--plan` prints the estimated run
// count and the shard count, `--capture-only` captures one `CAPTURE_SHARD`
// twice and records its failures, and `--merge` joins every shard's trees and
// sorts them once.
import { spawn } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

import {
  estimateRuns,
  parseShard,
  shardCount,
  splitShards,
} from './lib/capture-shards.ts'
import {
  DRIFT_REPORT,
  type DriftReport,
  type FailedCase,
  type ImageFiles,
  listImages,
  matchFiles,
  mergeFailures,
  mergeImageTrees,
  parseShardRecord,
  readFailedCases,
  SHARD_RECORD,
  type ShardRecord,
  sortDrift,
  unfinishedShardFailures,
} from './lib/evidence-drift.ts'

const COMMITTED = 'e2e/evidence'
const RUNS_ROOT = 'screenshots/drift'
const FILTER = process.env.SCREENSHOT_FILTER?.trim() ?? ''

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

function summarySection(name: string, images: readonly string[]): string {
  if (images.length === 0) return `### ${name}: 0\n`
  return `### ${name}: ${images.length}\n\n${images.map((image) => `- \`${image}\``).join('\n')}\n`
}

/** Sorts both runs against the committed set, writing the report, the log, and the run summary. */
function sortAndReport(
  first: ImageFiles,
  second: ImageFiles,
  failures: readonly FailedCase[],
): void {
  const { noise, stale, equal, tolerated, failed } = sortDrift(
    listImages(COMMITTED),
    first,
    second,
    matchFiles,
    {
      failedCases: failures.map(({ label }) => label),
      filtered: FILTER !== '',
    },
  )

  const report: DriftReport = {
    filter: FILTER,
    failedCases: failures.map(({ label }) => label),
  }
  writeFileSync(join(RUNS_ROOT, DRIFT_REPORT), `${JSON.stringify(report)}\n`)

  list('noise', noise)
  list('stale', stale)
  list('failed', failed)
  console.log(`\nfailed cases: ${failures.length}`)
  for (const { label, message } of failures)
    console.log(`  ${label}: ${message}`)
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
        FILTER === '' ? 'Every case.' : `Cases matching \`${FILTER}\`.`,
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
}

/** The board's cases as a split run groups them, loaded only by a mode that needs them. */
async function shardGroups() {
  const { SHARD_GROUPS } = await import('../e2e/capture/board/cases.ts')
  return SHARD_GROUPS
}

/** Prints the estimated run count, the shard count, and the capture matrix as one JSON line. */
async function plan(split: string): Promise<void> {
  if (split !== 'auto' && split !== 'never') {
    console.error(`--split takes auto or never, not ${split}`)
    process.exit(1)
  }
  const runs = estimateRuns(await shardGroups(), FILTER)
  const shards = split === 'never' ? 1 : shardCount(runs)
  const matrix = Array.from({ length: shards }, (_, at) => ({
    index: at + 1,
    shard: `${at + 1}/${shards}`,
  }))
  console.log(JSON.stringify({ runs, shards, matrix }))
}

/**
 * Captures one shard twice into `screenshots/drift/`, recording it unfinished
 * first so a capture that dies leaves a record the merge reads as unfinished.
 */
async function captureOnly(): Promise<void> {
  const shard = process.env.CAPTURE_SHARD?.trim() ?? ''
  const { index, total } = parseShard(shard)
  const record = (finished: boolean, failures: FailedCase[]): void => {
    const written: ShardRecord = { shard, finished, failures }
    writeFileSync(join(RUNS_ROOT, SHARD_RECORD), `${JSON.stringify(written)}\n`)
  }
  rmSync(RUNS_ROOT, { recursive: true, force: true })
  mkdirSync(join(RUNS_ROOT, 'run-1'), { recursive: true })
  mkdirSync(join(RUNS_ROOT, 'run-2'), { recursive: true })
  record(false, [])
  const cases = splitShards(await shardGroups(), FILTER, total)[index - 1] ?? []
  if (cases.length === 0) {
    // The harness exits 1 on a filter matching nothing, which reads as a capture that died.
    console.log(
      `Shard ${shard} holds no case the filter matches, so it captures nothing`,
    )
    record(true, [])
    return
  }
  const first = await capture(join(RUNS_ROOT, 'run-1'))
  const second = await capture(join(RUNS_ROOT, 'run-2'))
  record(true, mergeFailures(first.failures, second.failures))
}

/** Copies each image of `tree` under `root`, at its path from its own root. */
function copyTree(tree: ImageFiles, root: string): Map<string, string> {
  const copied = new Map<string, string>()
  for (const [image, file] of tree) {
    const target = join(root, image)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(file, target)
    copied.set(image, target)
  }
  return copied
}

/**
 * Joins the trees of each shard folder under `screenshots/drift/` and sorts
 * them once. A shard with no record, or one that never finished, fails every
 * case it held, so its committed images sort failed rather than stale.
 */
async function merge(total: number, dirs: readonly string[]): Promise<void> {
  const records = new Map<number, ShardRecord>()
  for (const dir of dirs) {
    const file = join(dir, SHARD_RECORD)
    if (!existsSync(file)) {
      console.error(`${dir} holds no ${SHARD_RECORD}, so it is skipped`)
      continue
    }
    const record = parseShardRecord(readFileSync(file, 'utf8'))
    const { index, total: recorded } = parseShard(record.shard)
    if (recorded !== total) {
      console.error(`${file} names shard ${record.shard}, not one of ${total}`)
      process.exit(1)
    }
    records.set(index, record)
  }
  const shards = splitShards(await shardGroups(), FILTER, total)
  const failures: FailedCase[][] = []
  for (let index = 1; index <= total; index++) {
    const record = records.get(index)
    if (record?.finished === true) {
      failures.push(record.failures)
      continue
    }
    const shard = `${index}/${total}`
    console.error(
      `Shard ${shard} did not finish, so each of its cases is failed`,
    )
    failures.push(unfinishedShardFailures(shards[index - 1] ?? [], shard))
  }
  const trees = (run: string) =>
    mergeImageTrees(dirs.map((dir) => listImages(join(dir, run))))
  let first: ImageFiles
  let second: ImageFiles
  try {
    first = trees('run-1')
    second = trees('run-2')
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
  rmSync(RUNS_ROOT, { recursive: true, force: true })
  sortAndReport(
    copyTree(first, join(RUNS_ROOT, 'run-1')),
    copyTree(second, join(RUNS_ROOT, 'run-2')),
    mergeFailures(...failures),
  )
}

const [mode, ...rest] = process.argv.slice(2)
if (mode === '--plan') {
  const at = rest.indexOf('--split')
  await plan(at === -1 ? 'auto' : (rest[at + 1] ?? ''))
} else if (mode === '--capture-only') {
  await captureOnly()
} else if (mode === '--merge') {
  const [flag, count, ...dirs] = rest
  const total = Number(count)
  if (flag !== '--shards' || !Number.isInteger(total) || total < 1) {
    console.error('--merge takes --shards <count> and then each shard folder')
    process.exit(1)
  }
  await merge(total, dirs)
} else if (mode === undefined) {
  rmSync(RUNS_ROOT, { recursive: true, force: true })
  const first = await capture(join(RUNS_ROOT, 'run-1'))
  const second = await capture(join(RUNS_ROOT, 'run-2'))
  sortAndReport(
    first.images,
    second.images,
    mergeFailures(first.failures, second.failures),
  )
} else {
  console.error(
    `Unknown mode ${mode}. It takes --plan, --capture-only, or --merge`,
  )
  process.exit(1)
}
