import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { checkRelease, isNewer } from './release-check'

let folder: string
let statePath: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'frameboard-release-'))
  statePath = join(folder, 'release-check.json')
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

/** A fetch answering with one release, counting its calls. */
function releaseFetch(tag: string) {
  const calls: string[] = []
  const fetch = (async (input: string | URL | Request) => {
    calls.push(String(input))
    return Response.json({
      tag_name: tag,
      html_url: `https://github.com/erclx/frameboard/releases/tag/${tag}`,
    })
  }) as typeof globalThis.fetch
  return { fetch, calls }
}

const offline = (async () => {
  throw new TypeError('fetch failed')
}) as typeof globalThis.fetch

describe('isNewer', () => {
  it.each([
    ['0.61.0', '0.60.0', true],
    ['v0.60.10', '0.60.9', true],
    ['1.0.0', '0.99.99', true],
    ['0.60.0', '0.60.0', false],
    ['0.59.3', '0.60.0', false],
    ['nightly', '0.60.0', false],
  ])('reads %s against %s as %s', (candidate, current, expected) => {
    expect(isNewer(candidate, current)).toBe(expected)
  })
})

describe('checkRelease', () => {
  it('links a newer release', async () => {
    const { fetch } = releaseFetch('v0.61.0')

    const found = await checkRelease({ version: '0.60.0', statePath, fetch })

    expect(found).toEqual({
      version: '0.61.0',
      url: 'https://github.com/erclx/frameboard/releases/tag/v0.61.0',
    })
  })

  it('stays quiet on the release the app already runs', async () => {
    const { fetch } = releaseFetch('v0.60.0')

    expect(
      await checkRelease({ version: '0.60.0', statePath, fetch }),
    ).toBeNull()
  })

  it('stays quiet when the request fails', async () => {
    expect(
      await checkRelease({ version: '0.60.0', statePath, fetch: offline }),
    ).toBeNull()
  })

  it('asks at most once a day, keeping the last answer', async () => {
    const { fetch, calls } = releaseFetch('v0.61.0')
    const morning = new Date('2026-12-09T08:00:00Z')
    const evening = new Date('2026-12-09T20:00:00Z')

    await checkRelease({ version: '0.60.0', statePath, fetch, now: morning })
    const later = await checkRelease({
      version: '0.60.0',
      statePath,
      fetch,
      now: evening,
    })

    expect(calls).toHaveLength(1)
    expect(later?.version).toBe('0.61.0')
  })

  it('asks again the next day', async () => {
    const { fetch, calls } = releaseFetch('v0.61.0')

    await checkRelease({
      version: '0.60.0',
      statePath,
      fetch,
      now: new Date('2026-12-09T08:00:00Z'),
    })
    await checkRelease({
      version: '0.60.0',
      statePath,
      fetch,
      now: new Date('2026-12-10T09:00:00Z'),
    })

    expect(calls).toHaveLength(2)
  })
})
