import { describe, expect, it } from 'vitest'

import {
  estimateRuns,
  parseShard,
  shardCount,
  SPLIT_CUTOFF,
  splitShards,
} from './capture-shards.ts'

interface Case {
  section: string
  theme: string
}

function cases(prefix: string, count: number): Case[] {
  return Array.from({ length: count }, (_, at) => ({
    section: `${prefix}-${at}`,
    theme: at % 2 === 0 ? 'light' : 'dark',
  }))
}

const HOME = [
  { section: 'home', theme: 'light' },
  { section: 'home', theme: 'dark' },
]
const PRISTINE = [...HOME, ...cases('menu', 10), ...cases('canvas', 9)]
const BUNDLE = cases('bundle', 3)
const WRITERS = [
  { section: 'rename', theme: 'light' },
  { section: 'rename', theme: 'dark' },
  { section: 'upload', theme: 'light' },
  { section: 'upload', theme: 'dark' },
]
const GROUPS = { pristine: PRISTINE, tail: [...BUNDLE, ...WRITERS] }

const sections = (shard: readonly Case[]): string[] =>
  shard.map(({ section, theme }) => `${section}/${theme}`)

describe('splitShards', () => {
  it('puts the home bundle and every writer on the last shard in full-run order', () => {
    const shards = splitShards(GROUPS, '', 4)

    expect(shards).toHaveLength(4)
    expect(shards.at(-1)).toEqual([...BUNDLE, ...WRITERS])
  })

  it('starts the first shard with the home cases', () => {
    const [first] = splitShards(GROUPS, '', 4)

    expect(first?.slice(0, 2)).toEqual(HOME)
  })

  it('splits the pristine cases evenly and in order across the other shards', () => {
    const shards = splitShards(GROUPS, '', 4)
    const pristine = shards.slice(0, -1)

    expect(pristine.map((shard) => shard.length)).toEqual([7, 7, 7])
    expect(pristine.flat()).toEqual(PRISTINE)
  })

  it('gives every case to exactly one shard', () => {
    const shards = splitShards(GROUPS, '', 4)

    expect(sections(shards.flat()).sort()).toEqual(
      sections([...GROUPS.pristine, ...GROUPS.tail]).sort(),
    )
  })

  it('splits only the cases a filter matches', () => {
    const shards = splitShards(GROUPS, 'menu-', 4)

    expect(shards.slice(0, -1).flat()).toEqual(cases('menu', 10))
    expect(shards.map((shard) => shard.length)).toEqual([4, 3, 3, 0])
  })

  it('leaves a shard empty when a narrow filter matches fewer cases than shards', () => {
    const shards = splitShards(GROUPS, 'menu-1/', 4)

    expect(shards.map((shard) => shard.length)).toEqual([1, 0, 0, 0])
  })

  it('keeps every matching case on one shard when the count is one', () => {
    const [only, ...rest] = splitShards(GROUPS, 'rename,home/', 1)

    expect(rest).toEqual([])
    expect(only).toEqual([...HOME, WRITERS[0], WRITERS[1]])
  })
})

describe('estimateRuns', () => {
  it('counts each case once at 1280 when no filter is set', () => {
    expect(estimateRuns(GROUPS, '')).toBe(PRISTINE.length + 7)
  })

  it('counts the cases whose 1280 label carries any comma-separated term', () => {
    expect(estimateRuns(GROUPS, ' menu-1/ , upload ')).toBe(3)
    expect(estimateRuns(GROUPS, 'dark')).toBe(
      [...GROUPS.pristine, ...GROUPS.tail].filter(
        ({ theme }) => theme === 'dark',
      ).length,
    )
  })
})

describe('shardCount', () => {
  it('runs on one job at or under the cutoff and on four above it', () => {
    expect(shardCount(SPLIT_CUTOFF)).toBe(1)
    expect(shardCount(SPLIT_CUTOFF + 1)).toBe(4)
  })
})

describe('parseShard', () => {
  it('reads an index and a total', () => {
    expect(parseShard('2/4')).toEqual({ index: 2, total: 4 })
  })

  it('refuses an index outside the total or a malformed value', () => {
    for (const value of ['0/4', '5/4', '1', 'a/b', '1/0', '1.5/4']) {
      expect(() => parseShard(value)).toThrow(/CAPTURE_SHARD/)
    }
  })
})
