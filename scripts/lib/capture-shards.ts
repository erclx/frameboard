/**
 * Which capture cases each parallel job of a drift run takes. Pristine cases
 * write nothing, so they split freely. Every case that writes the board, with
 * the home bundle ahead of them, stays on the last job in full-run order,
 * since only those carry state into the next case.
 */

/** What a case needs here, the two parts of its harness label. */
export interface ShardCase {
  section: string
  theme: string
}

/** The cases in full-run order, split into the part that splits and the part that stays together. */
export interface ShardGroups<T extends ShardCase> {
  pristine: readonly T[]
  tail: readonly T[]
}

/** An estimated run count at or under which a drift run stays on one job. */
export const SPLIT_CUTOFF = 100

/** Jobs a split run takes, the last of them the tail. */
export const SPLIT_SHARDS = 4

/** The width a case's estimate is labelled at, which every board case captures. */
const ESTIMATE_VIEWPORT = '1280'

/** The terms of a `SCREENSHOT_FILTER`, split as the harness splits them. */
function filterTerms(filter: string): string[] {
  return filter
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean)
}

/**
 * Whether a case matches a filter, read off its 1280 label alone. A term naming
 * another width reads short, which keeps a run on one job rather than losing a case.
 */
function matches(captureCase: ShardCase, terms: readonly string[]): boolean {
  if (terms.length === 0) return true
  const label = `${captureCase.section}/${ESTIMATE_VIEWPORT}--${captureCase.theme}`
  return terms.some((term) => label.includes(term))
}

/** The runs a filter is estimated to select, one per matching case. */
export function estimateRuns<T extends ShardCase>(
  groups: ShardGroups<T>,
  filter: string,
): number {
  const terms = filterTerms(filter)
  return [...groups.pristine, ...groups.tail].filter((captureCase) =>
    matches(captureCase, terms),
  ).length
}

/** One job at or under the cutoff, a full split above it. */
export function shardCount(estimate: number): number {
  return estimate > SPLIT_CUTOFF ? SPLIT_SHARDS : 1
}

/**
 * Each shard's matching cases. The last shard takes the tail, and the others
 * take the pristine cases in order, in runs as even as the count allows, so
 * the first starts where a full run starts. One shard takes everything.
 */
export function splitShards<T extends ShardCase>(
  groups: ShardGroups<T>,
  filter: string,
  count: number,
): T[][] {
  const terms = filterTerms(filter)
  const pristine = groups.pristine.filter((c) => matches(c, terms))
  const tail = groups.tail.filter((c) => matches(c, terms))
  if (count === 1) return [[...pristine, ...tail]]
  const spread = count - 1
  const shards: T[][] = []
  let at = 0
  for (let shard = 0; shard < spread; shard++) {
    const size =
      Math.floor(pristine.length / spread) +
      (shard < pristine.length % spread ? 1 : 0)
    shards.push(pristine.slice(at, at + size))
    at += size
  }
  shards.push(tail)
  return shards
}

/** A shard named `<index>/<total>`, counted from 1. */
export interface Shard {
  index: number
  total: number
}

/** Reads `CAPTURE_SHARD`, refusing a value that names no shard. */
export function parseShard(value: string): Shard {
  const parts = /^(\d+)\/(\d+)$/.exec(value.trim())
  const index = Number(parts?.[1])
  const total = Number(parts?.[2])
  if (parts === null || index < 1 || index > total) {
    throw new Error(
      `CAPTURE_SHARD=${value} names no shard. It takes <index>/<total>, counted from 1.`,
    )
  }
  return { index, total }
}
