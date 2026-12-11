// Pristine cases split freely across a drift run's jobs, and the home bundle and every
// writer stay on the last job in full-run order, since only those carry state.

export interface ShardCase {
  section: string
  theme: string
}

export interface ShardGroups<T extends ShardCase> {
  pristine: readonly T[]
  tail: readonly T[]
}

/** An estimated run count at or under which a drift run stays on one job. */
export const SPLIT_CUTOFF = 100

/** Jobs a split run takes, the last of them the tail. */
export const SPLIT_SHARDS = 4

const ESTIMATE_VIEWPORT = '1280'

function filterTerms(filter: string): string[] {
  return filter
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean)
}

/** Read off the 1280 label alone, so a term naming another width reads short. */
function matches(captureCase: ShardCase, terms: readonly string[]): boolean {
  if (terms.length === 0) return true
  const label = `${captureCase.section}/${ESTIMATE_VIEWPORT}--${captureCase.theme}`
  return terms.some((term) => label.includes(term))
}

export function estimateRuns<T extends ShardCase>(
  groups: ShardGroups<T>,
  filter: string,
): number {
  const terms = filterTerms(filter)
  return [...groups.pristine, ...groups.tail].filter((captureCase) =>
    matches(captureCase, terms),
  ).length
}

export function shardCount(estimate: number): number {
  return estimate > SPLIT_CUTOFF ? SPLIT_SHARDS : 1
}

/** The last shard takes the tail, and the others take the pristine cases in even runs, in order. */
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

export interface Shard {
  index: number
  total: number
}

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
