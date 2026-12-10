import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'

import { PNG } from 'pngjs'

/**
 * Raster noise between two captures, measured at up to 130 pixels and a delta
 * of 44, so a hairline change inside both limits stays uncaptured.
 */
export const RASTER_TOLERANCE = { pixels: 200, channelDelta: 64 }

export type Match = 'identical' | 'raster' | 'different'

/** A tree of images, each path relative to its root mapped to its file. */
export type ImageFiles = ReadonlyMap<string, string>

export type MatchFiles = (a?: string, b?: string) => Match

export interface Drift {
  /** Images the two runs disagree on, so a re-capture cannot reproduce them. */
  noise: string[]
  /** Images both runs agree on that the committed set lacks or holds differently. */
  stale: string[]
  equal: string[]
  /** The images in `equal` that matched only within the raster tolerance. */
  tolerated: string[]
  /** Images only one run wrote, or a failed case left unwritten, so neither run measured them. */
  failed: string[]
}

export interface DriftScope {
  /** Each case a run reported failed, labelled `<section>/<viewport>--<theme>` as the harness names it. */
  failedCases?: readonly string[]
  /** The runs were narrowed by `SCREENSHOT_FILTER`, so a committed image neither run wrote was never asked about. */
  filtered?: boolean
}

/** A case the capture harness could not finish, by its label. */
export interface FailedCase {
  label: string
  message: string
}

/** The line the harness opens its failure report on, and the drift script reads it back from. */
export const FAILED_CASES_HEADING = 'Failed capture cases:'

/** The report the harness prints, one indented `<label>: <message>` line per case. */
export function formatFailedCases(failures: readonly FailedCase[]): string {
  return [
    FAILED_CASES_HEADING,
    ...failures.map(
      ({ label, message }) =>
        `  ${label}: ${message.replace(/\s+/g, ' ').trim()}`,
    ),
  ].join('\n')
}

/** Every case the report in `output` names, empty when the output carries none. */
export function readFailedCases(output: string): FailedCase[] {
  const lines = output.split(/\r?\n/)
  const at = lines.indexOf(FAILED_CASES_HEADING)
  if (at === -1) return []
  const failures: FailedCase[] = []
  for (const line of lines.slice(at + 1)) {
    const entry = /^ {2}(\S+): (.*)$/.exec(line)
    if (entry === null) break
    failures.push({ label: entry[1] ?? '', message: entry[2] ?? '' })
  }
  return failures
}

/** Whether `image` is one the case `label` writes, its full page or a section beneath it. */
function writtenBy(image: string, label: string): boolean {
  const split = label.lastIndexOf('/')
  const section = label.slice(0, split)
  const dir = posix.dirname(image)
  return (
    posix.basename(image, '.png') === label.slice(split + 1) &&
    (dir === section || dir.startsWith(`${section}/`))
  )
}

export function listImages(root: string): Map<string, string> {
  const files = new Map<string, string>()
  if (!existsSync(root)) return files
  for (const entry of readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !entry.name.endsWith('.png')) continue
    const file = join(entry.parentPath, entry.name)
    files.set(relative(root, file).split(sep).join('/'), file)
  }
  return files
}

export function matchImages(a: Buffer, b: Buffer): Match {
  if (a.equals(b)) return 'identical'
  const first = PNG.sync.read(a)
  const second = PNG.sync.read(b)
  if (first.width !== second.width || first.height !== second.height) {
    return 'different'
  }
  let pixels = 0
  for (let at = 0; at < first.data.length; at += 4) {
    let delta = 0
    for (let channel = at; channel < at + 4; channel++) {
      const moved = Math.abs(
        (first.data[channel] ?? 0) - (second.data[channel] ?? 0),
      )
      if (moved > delta) delta = moved
    }
    if (delta > RASTER_TOLERANCE.channelDelta) return 'different'
    if (delta > 0 && ++pixels > RASTER_TOLERANCE.pixels) return 'different'
  }
  return pixels === 0 ? 'identical' : 'raster'
}

export const matchFiles: MatchFiles = (a, b) => {
  if (a === undefined && b === undefined) return 'identical'
  if (a === undefined || b === undefined) return 'different'
  return matchImages(readFileSync(a), readFileSync(b))
}

/**
 * Sorts every image any of the three trees holds into at most one list. A committed image
 * neither run wrote is stale, failed when its case failed, and left out under a filter.
 */
export function sortDrift(
  committed: ImageFiles,
  first: ImageFiles,
  second: ImageFiles,
  match: MatchFiles = matchFiles,
  { failedCases = [], filtered = false }: DriftScope = {},
): Drift {
  const drift: Drift = {
    noise: [],
    stale: [],
    equal: [],
    tolerated: [],
    failed: [],
  }
  const images = new Set([
    ...committed.keys(),
    ...first.keys(),
    ...second.keys(),
  ])
  for (const image of [...images].sort()) {
    const inFirst = first.has(image)
    const inSecond = second.has(image)
    if (inFirst !== inSecond) {
      drift.failed.push(image)
      continue
    }
    if (!inFirst) {
      if (failedCases.some((label) => writtenBy(image, label))) {
        drift.failed.push(image)
        continue
      }
      if (filtered) continue
    }
    const between = match(first.get(image), second.get(image))
    const against = match(first.get(image), committed.get(image))
    if (between === 'different') drift.noise.push(image)
    else if (against === 'different') drift.stale.push(image)
    else {
      drift.equal.push(image)
      if (between === 'raster' || against === 'raster') {
        drift.tolerated.push(image)
      }
    }
  }
  return drift
}

/** The captured images a committed set should take, so a raster difference alone rewrites nothing. */
export function changedImages(
  captured: ImageFiles,
  committed: ImageFiles,
  match: MatchFiles = matchFiles,
): string[] {
  return [...captured.keys()]
    .sort()
    .filter(
      (image) =>
        match(captured.get(image), committed.get(image)) === 'different',
    )
}

/** The file a drift run writes beside `run-1/` and `run-2/`, so a pull reads how far the run reached. */
export const DRIFT_REPORT = 'report.json'

/** What a drift run records about its scope, for a later pull to read back. */
export interface DriftReport {
  /** The `SCREENSHOT_FILTER` the run took, empty when it captured every case. */
  filter: string
  /** Each case either run reported failed, by its label. */
  failedCases: string[]
}

/** Reads a drift report back, refusing one missing either field. */
export function parseDriftReport(text: string): DriftReport {
  const parsed: unknown = JSON.parse(text)
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('filter' in parsed) ||
    typeof parsed.filter !== 'string' ||
    !('failedCases' in parsed) ||
    !Array.isArray(parsed.failedCases) ||
    !parsed.failedCases.every((label) => typeof label === 'string')
  ) {
    throw new Error(
      `${DRIFT_REPORT} lacks a filter string or a failedCases list`,
    )
  }
  return { filter: parsed.filter, failedCases: parsed.failedCases }
}

export interface Pull {
  /** Stale images the first run wrote, to copy over the committed set. */
  copy: string[]
  /** Stale committed images neither run wrote on an unfiltered run, since their case is gone. */
  remove: string[]
}

/**
 * Turns a sorted drift into what a pull writes, leaving noise, failed, and
 * equal images as committed. A stale image neither run wrote is removed only
 * when the run was unfiltered, since a filter never asked about it.
 */
export function pullFromDrift(
  drift: Drift,
  first: ImageFiles,
  { filtered = false }: Pick<DriftScope, 'filtered'> = {},
): Pull {
  const copy = drift.stale.filter((image) => first.has(image))
  const remove = filtered
    ? []
    : drift.stale.filter((image) => !first.has(image))
  return { copy, remove }
}
