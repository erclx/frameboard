import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PNG } from 'pngjs'
import { afterEach, describe, expect, it } from 'vitest'

import {
  changedImages,
  formatFailedCases,
  listImages,
  type MatchFiles,
  matchImages,
  mergeFailures,
  mergeImageTrees,
  parseDriftReport,
  parseShardRecord,
  pullFromDrift,
  RASTER_TOLERANCE,
  readFailedCases,
  sortDrift,
  unfinishedShardFailures,
} from './evidence-drift.ts'

function files(entries: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(entries))
}

/** Reads a file name carrying `~` as a raster difference from the same name without it. */
const byName: MatchFiles = (a, b) => {
  if (a === b) return 'identical'
  return a?.replace('~', '') === b?.replace('~', '') ? 'raster' : 'different'
}

/** A white image with its first `count` pixels moved by `delta` in the red channel. */
function image(count = 0, delta = 0, width = 40, height = 40): Buffer {
  const png = new PNG({ width, height })
  png.data.fill(255)
  for (let pixel = 0; pixel < count; pixel++) {
    png.data[pixel * 4] = 255 - delta
  }
  return PNG.sync.write(png)
}

describe('sortDrift', () => {
  it('calls an image noise when the two runs disagree, whatever the committed set holds', () => {
    const drift = sortDrift(
      files({ 'a.png': '1' }),
      files({ 'a.png': '1' }),
      files({ 'a.png': '2' }),
      byName,
    )
    expect(drift.noise).toEqual(['a.png'])
    expect(drift.stale).toEqual([])
    expect(drift.equal).toEqual([])
  })

  it('calls an image failed, not noise or stale, when only one run wrote it', () => {
    const drift = sortDrift(
      files({ 'a.png': '1' }),
      files({ 'a.png': '1' }),
      files({}),
      byName,
    )
    expect(drift.failed).toEqual(['a.png'])
    expect(drift.noise).toEqual([])
    expect(drift.stale).toEqual([])
  })

  it('calls a committed image failed when neither run wrote it because its case failed', () => {
    const drift = sortDrift(
      files({
        'use-token/1280--light.png': '1',
        'use-token/panel/1280--light.png': '1',
        'use-token/1280--dark.png': '1',
      }),
      files({ 'use-token/1280--dark.png': '1' }),
      files({ 'use-token/1280--dark.png': '1' }),
      byName,
      { failedCases: ['use-token/1280--light'] },
    )
    expect(drift.failed).toEqual([
      'use-token/1280--light.png',
      'use-token/panel/1280--light.png',
    ])
    expect(drift.stale).toEqual([])
    expect(drift.equal).toEqual(['use-token/1280--dark.png'])
  })

  it('leaves out a committed image neither run wrote when a filter narrowed the runs', () => {
    const drift = sortDrift(
      files({ 'other/1280--light.png': '1', 'home/1280--light.png': '1' }),
      files({ 'home/1280--light.png': '1' }),
      files({ 'home/1280--light.png': '1' }),
      byName,
      { filtered: true },
    )
    expect(drift.equal).toEqual(['home/1280--light.png'])
    expect(drift.stale).toEqual([])
    expect(drift.failed).toEqual([])
  })

  it('calls an image stale when both runs agree against the committed set', () => {
    const drift = sortDrift(
      files({ 'a.png': '1' }),
      files({ 'a.png': '2' }),
      files({ 'a.png': '2' }),
      byName,
    )
    expect(drift.stale).toEqual(['a.png'])
    expect(drift.noise).toEqual([])
    expect(drift.equal).toEqual([])
  })

  it('calls an image stale when both runs wrote it and nothing committed it', () => {
    const drift = sortDrift(
      files({}),
      files({ 'a.png': '1' }),
      files({ 'a.png': '1' }),
      byName,
    )
    expect(drift.stale).toEqual(['a.png'])
  })

  it('calls a committed image stale when neither run wrote it', () => {
    const drift = sortDrift(
      files({ 'a.png': '1' }),
      files({}),
      files({}),
      byName,
    )
    expect(drift.stale).toEqual(['a.png'])
  })

  it('calls an image equal, and not tolerated, when all three hold the same bytes', () => {
    const drift = sortDrift(
      files({ 'a.png': '1' }),
      files({ 'a.png': '1' }),
      files({ 'a.png': '1' }),
      byName,
    )
    expect(drift.equal).toEqual(['a.png'])
    expect(drift.tolerated).toEqual([])
  })

  it('names an image the runs split by raster alone as equal and tolerated', () => {
    const drift = sortDrift(
      files({ 'a.png': '1' }),
      files({ 'a.png': '1' }),
      files({ 'a.png': '1~' }),
      byName,
    )
    expect(drift.equal).toEqual(['a.png'])
    expect(drift.tolerated).toEqual(['a.png'])
    expect(drift.noise).toEqual([])
  })
})

describe('readFailedCases', () => {
  it('reads back every case the harness reported failed, beside its other output', () => {
    const output = [
      'captured screenshots/localhost/home/1280--light.png',
      formatFailedCases([
        { label: 'use-token/1280--light', message: 'Timeout 15000ms exceeded' },
        { label: 'use-token/1280--dark', message: 'line one\nline two' },
      ]),
      'console errors detected:',
      '  home/1280--light: boom',
    ].join('\n')

    expect(readFailedCases(output)).toEqual([
      { label: 'use-token/1280--light', message: 'Timeout 15000ms exceeded' },
      { label: 'use-token/1280--dark', message: 'line one line two' },
    ])
  })

  it('reads output with no failure report as no failed case', () => {
    expect(readFailedCases('captured a.png\n')).toEqual([])
  })
})

describe('matchImages', () => {
  it('reads the same bytes as identical', () => {
    expect(matchImages(image(3, 40), image(3, 40))).toBe('identical')
  })

  it('reads a few antialiased pixels as raster', () => {
    expect(matchImages(image(), image(RASTER_TOLERANCE.pixels, 44))).toBe(
      'raster',
    )
  })

  it('reads one pixel past the count as different', () => {
    expect(matchImages(image(), image(RASTER_TOLERANCE.pixels + 1, 1))).toBe(
      'different',
    )
  })

  it('reads one pixel past the channel delta as different', () => {
    expect(
      matchImages(image(), image(1, RASTER_TOLERANCE.channelDelta + 1)),
    ).toBe('different')
  })

  it('reads a resized image as different', () => {
    expect(matchImages(image(), image(0, 0, 40, 41))).toBe('different')
  })
})

describe('changedImages', () => {
  it('takes a changed image and a new one, and leaves an equal or raster one', () => {
    const changed = changedImages(
      files({
        'changed.png': '2',
        'equal.png': '1',
        'new.png': '1',
        'raster.png': '1~',
      }),
      files({
        'changed.png': '1',
        'equal.png': '1',
        'raster.png': '1',
      }),
      byName,
    )
    expect(changed).toEqual(['changed.png', 'new.png'])
  })

  it('leaves a committed image a filtered capture did not write', () => {
    const changed = changedImages(
      files({}),
      files({ 'other.png': '1' }),
      byName,
    )
    expect(changed).toEqual([])
  })
})

describe('listImages', () => {
  let root: string

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('keys nested PNGs by their path from the root, skipping anything else', () => {
    root = mkdtempSync(join(tmpdir(), 'evidence-drift-'))
    mkdirSync(join(root, 'case/section'), { recursive: true })
    writeFileSync(join(root, 'case/320--light.png'), 'one')
    writeFileSync(join(root, 'case/section/320--light.png'), 'two')
    writeFileSync(join(root, 'case/notes.txt'), 'not an image')

    const images = listImages(root)

    expect([...images.keys()].sort()).toEqual([
      'case/320--light.png',
      'case/section/320--light.png',
    ])
    expect(images.get('case/320--light.png')).toBe(
      join(root, 'case/320--light.png'),
    )
  })

  it('reads a root that does not exist as empty', () => {
    root = mkdtempSync(join(tmpdir(), 'evidence-drift-'))
    expect(listImages(join(root, 'absent')).size).toBe(0)
  })
})

describe('pullFromDrift', () => {
  it('copies an image both runs agree on that the committed set holds differently', () => {
    const first = files({ 'a.png': 'new' })
    const drift = sortDrift(
      files({ 'a.png': 'old' }),
      first,
      files({ 'a.png': 'new' }),
      byName,
    )

    expect(pullFromDrift(drift, first)).toEqual({
      copy: ['a.png'],
      remove: [],
    })
  })

  it('leaves noise, failed, and equal images as committed', () => {
    const first = files({
      'noise.png': '1',
      'failed.png': '1',
      'equal.png': '1',
    })
    const drift = sortDrift(
      files({ 'noise.png': '0', 'failed.png': '0', 'equal.png': '1' }),
      first,
      files({ 'noise.png': '2', 'equal.png': '1' }),
      byName,
    )

    expect(pullFromDrift(drift, first)).toEqual({ copy: [], remove: [] })
  })

  it('leaves a committed image a failed case left unwritten', () => {
    const first = files({ 'use-token/1280--dark.png': '1' })
    const drift = sortDrift(
      files({
        'use-token/1280--light.png': '1',
        'use-token/1280--dark.png': '1',
      }),
      first,
      files({ 'use-token/1280--dark.png': '1' }),
      byName,
      { failedCases: ['use-token/1280--light'] },
    )

    expect(pullFromDrift(drift, first)).toEqual({ copy: [], remove: [] })
  })

  it('removes a committed image neither run wrote on an unfiltered run', () => {
    const first = files({ 'kept.png': '1' })
    const drift = sortDrift(
      files({ 'kept.png': '1', 'gone/1280--light.png': '1' }),
      first,
      files({ 'kept.png': '1' }),
      byName,
    )

    expect(pullFromDrift(drift, first)).toEqual({
      copy: [],
      remove: ['gone/1280--light.png'],
    })
  })

  it('removes nothing neither run wrote on a filtered run', () => {
    const first = files({ 'kept.png': '1' })
    const drift = sortDrift(
      files({ 'kept.png': '1', 'other/1280--light.png': '1' }),
      first,
      files({ 'kept.png': '1' }),
      byName,
      { filtered: true },
    )

    expect(pullFromDrift(drift, first, { filtered: true })).toEqual({
      copy: [],
      remove: [],
    })
  })

  it('removes nothing when a filtered run is handed a drift sorted unfiltered', () => {
    const first = files({ 'kept.png': '1' })
    const drift = sortDrift(
      files({ 'kept.png': '1', 'other/1280--light.png': '1' }),
      first,
      files({ 'kept.png': '1' }),
      byName,
    )

    expect(pullFromDrift(drift, first, { filtered: true }).remove).toEqual([])
  })
})

describe('parseDriftReport', () => {
  it('reads the filter and failed cases a run wrote', () => {
    expect(
      parseDriftReport(
        '{"filter":"home","failedCases":["use-token/1280--light"]}',
      ),
    ).toEqual({ filter: 'home', failedCases: ['use-token/1280--light'] })
  })

  it('refuses a report with no failed case list, since a pull would read every unwritten image as gone', () => {
    expect(() => parseDriftReport('{"filter":""}')).toThrow(/failedCases/)
  })
})

describe('mergeImageTrees', () => {
  it('joins the trees each shard wrote into one', () => {
    expect(
      mergeImageTrees([
        files({ 'home/1280--light.png': 'a/home' }),
        files({}),
        files({ 'rename/1280--dark.png': 'b/rename' }),
      ]),
    ).toEqual(
      files({
        'home/1280--light.png': 'a/home',
        'rename/1280--dark.png': 'b/rename',
      }),
    )
  })

  it('refuses an image two shards both wrote, naming both files', () => {
    expect(() =>
      mergeImageTrees([
        files({ 'home/1280--light.png': 'a/home' }),
        files({ 'home/1280--light.png': 'b/home' }),
      ]),
    ).toThrow(/home\/1280--light\.png.*a\/home.*b\/home/)
  })
})

describe('mergeFailures', () => {
  it('keeps each failed case once, with the first message, sorted by label', () => {
    expect(
      mergeFailures(
        [{ label: 'zoom/1280--light', message: 'first' }],
        [
          { label: 'zoom/1280--light', message: 'second' },
          { label: 'home/1280--dark', message: 'other' },
        ],
      ),
    ).toEqual([
      { label: 'home/1280--dark', message: 'other' },
      { label: 'zoom/1280--light', message: 'first' },
    ])
  })
})

describe('unfinishedShardFailures', () => {
  it('fails every case of a shard that never finished', () => {
    expect(
      unfinishedShardFailures(
        [
          { section: 'home', theme: 'light' },
          { section: 'rename', theme: 'dark' },
        ],
        '4/4',
      ),
    ).toEqual([
      { label: 'home/1280--light', message: 'shard 4/4 did not finish' },
      { label: 'rename/1280--dark', message: 'shard 4/4 did not finish' },
    ])
  })

  it("sorts an unfinished shard's committed images failed, so an unfiltered pull removes none", () => {
    const committed = files({
      'home/1280--light.png': '1',
      'menu/1280--light.png': '1',
    })
    const captured = files({ 'menu/1280--light.png': '1' })
    const failedCases = unfinishedShardFailures(
      [{ section: 'home', theme: 'light' }],
      '1/4',
    ).map(({ label }) => label)

    const drift = sortDrift(committed, captured, captured, byName, {
      failedCases,
    })

    expect(drift.failed).toEqual(['home/1280--light.png'])
    expect(pullFromDrift(drift, captured).remove).toEqual([])
  })
})

describe('parseShardRecord', () => {
  it('reads the shard, whether it finished, and its failed cases', () => {
    expect(
      parseShardRecord(
        '{"shard":"2/4","finished":true,"failures":[{"label":"a/1280--light","message":"m"}]}',
      ),
    ).toEqual({
      shard: '2/4',
      finished: true,
      failures: [{ label: 'a/1280--light', message: 'm' }],
    })
  })

  it('refuses a record missing a field', () => {
    expect(() => parseShardRecord('{"shard":"2/4","failures":[]}')).toThrow(
      /shard\.json/,
    )
  })
})
