// Copies the images an `evidence-drift.yml` run sorts stale into `e2e/evidence/`,
// downloading its artifact once into `screenshots/drift-ci/<id>/`, and leaves
// noise, failed, and equal images as committed.
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

import {
  DRIFT_REPORT,
  listImages,
  matchFiles,
  parseDriftReport,
  pullFromDrift,
  sortDrift,
} from './lib/evidence-drift.ts'

const COMMITTED = 'e2e/evidence'
const DOWNLOADS = 'screenshots/drift-ci'

const runId = process.argv[2] ?? ''
if (!/^\d+$/.test(runId)) {
  console.error('Usage: bun run evidence:pull <run-id>')
  process.exit(2)
}

const branch = spawnSync('git', ['branch', '--show-current'], {
  encoding: 'utf8',
}).stdout.trim()
const run = spawnSync(
  'gh',
  ['run', 'view', runId, '--json', 'headBranch', '--jq', '.headBranch'],
  { encoding: 'utf8' },
)
const runBranch = run.stdout.trim()
if (run.status !== 0 || runBranch === '') {
  console.error(`gh could not read which branch run ${runId} captured`)
  process.exit(1)
}
if (runBranch !== branch) {
  // A run of another branch rendered that branch's look, so its images would overwrite this one's.
  console.error(
    `Run ${runId} captured ${runBranch}, not ${branch || 'a branch'}. Dispatch with --ref ${branch || '<branch>'} and pull that run.`,
  )
  process.exit(1)
}

const root = join(DOWNLOADS, runId)
if (!existsSync(join(root, DRIFT_REPORT))) {
  rmSync(root, { recursive: true, force: true })
  const download = spawnSync(
    'gh',
    ['run', 'download', runId, '-n', 'evidence-drift', '-D', root],
    { stdio: 'inherit' },
  )
  if (download.status !== 0) {
    console.error(
      `gh could not download the evidence-drift artifact of run ${runId}`,
    )
    process.exit(1)
  }
}
if (!existsSync(join(root, DRIFT_REPORT))) {
  // A run from before the report names no failed case, so an image a failed case left unwritten would read as gone.
  console.error(
    `Run ${runId} carries no ${DRIFT_REPORT}, so its failed cases are unknown. Dispatch a fresh run.`,
  )
  process.exit(1)
}

const { filter, failedCases } = parseDriftReport(
  readFileSync(join(root, DRIFT_REPORT), 'utf8'),
)
const filtered = filter !== ''
const first = listImages(join(root, 'run-1'))
const drift = sortDrift(
  listImages(COMMITTED),
  first,
  listImages(join(root, 'run-2')),
  matchFiles,
  { failedCases, filtered },
)
const { copy, remove } = pullFromDrift(drift, first, { filtered })

for (const image of copy) {
  const source = first.get(image)
  if (source === undefined) continue
  const target = join(COMMITTED, image)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(source, target)
}
for (const image of remove) rmSync(join(COMMITTED, image))

function list(name: string, images: readonly string[]): void {
  console.log(`\n${name}: ${images.length}`)
  for (const image of images) console.log(`  ${image}`)
}

console.log(
  filtered
    ? `Run ${runId} captured cases matching ${filter}.`
    : `Run ${runId} captured every case.`,
)
list('copied', copy)
list('removed', remove)
list('left as committed, noise', drift.noise)
list('left as committed, failed', drift.failed)
console.log(`\nfailed cases: ${failedCases.length}`)
for (const label of failedCases) console.log(`  ${label}`)
