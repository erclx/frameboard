import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReleaseAnswer } from './release-check'
import {
  createUpdates,
  firstNotice,
  installSource,
  linkSource,
  updateMode,
  type UpdateOffer,
  type UpdateSource,
} from './updates'

describe('updateMode', () => {
  it.each([
    ['win32', {}, 'auto'],
    ['linux', { APPIMAGE: '/opt/Frameboard.AppImage' }, 'auto'],
    ['linux', {}, 'link'],
    ['darwin', {}, 'link'],
    ['win32', { FRAMEBOARD_UPDATES: 'off' }, 'off'],
    ['darwin', { FRAMEBOARD_UPDATES: 'off' }, 'off'],
  ] as const)('reads %s with %o as %s', (platform, env, expected) => {
    expect(updateMode(platform, env)).toBe(expected)
  })
})

describe('firstNotice', () => {
  let folder: string
  let noticePath: string

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'frameboard-notice-'))
    noticePath = join(folder, 'update-notice.json')
  })

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  it('notices a version once, across reads of the same file', async () => {
    expect(await firstNotice('0.72.0', noticePath)).toBe(true)
    expect(await firstNotice('0.72.0', noticePath)).toBe(false)
  })

  it('notices each newer version', async () => {
    await firstNotice('0.72.0', noticePath)

    expect(await firstNotice('0.73.0', noticePath)).toBe(true)
  })

  it('notices again when the file is unreadable', async () => {
    await writeFile(noticePath, 'not json')

    expect(await firstNotice('0.72.0', noticePath)).toBe(true)
    expect(await firstNotice('0.72.0', noticePath)).toBe(false)
  })
})

const NOW = new Date('2026-12-16T09:12:00Z')

const NEWER = {
  version: '0.74.0',
  url: 'https://github.com/erclx/frameboard/releases/tag/v0.74.0',
}

/** An updater answering each check with the next of `found`, or failing on an error. */
function fakeUpdater(...found: (string | null | Error)[]) {
  const emitter = new EventEmitter()
  let checks = 0
  let failDownload: (error: Error) => void = () => {}
  const updater: UpdateSource = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    on: (event, listener) => {
      emitter.on(event, listener)
      return updater
    },
    checkForUpdates: async () => {
      const next = found[Math.min(checks, found.length - 1)]
      checks += 1
      if (next instanceof Error) throw next
      const available = typeof next === 'string'
      return {
        isUpdateAvailable: available,
        updateInfo: { version: next ?? '0.73.0' },
        downloadPromise:
          available && updater.autoDownload
            ? new Promise<never>((_resolve, reject) => {
                failDownload = reject
              })
            : null,
      }
    },
  }
  return {
    updater,
    checks: () => checks,
    downloaded: (version: string) =>
      emitter.emit('update-downloaded', { version }),
    failDownload: (error: Error) => failDownload(error),
  }
}

/** A copy that installs its own updates, over one fake updater. */
function installing(
  fake: ReturnType<typeof fakeUpdater>,
  { automatic = true }: { automatic?: boolean } = {},
) {
  const offers: [UpdateOffer, { asked: boolean }][] = []
  const updates = createUpdates({
    mode: 'auto',
    automatic,
    source: installSource(fake.updater, () => NOW),
    onChange: () => {},
    onOffer: (offer, asked) => offers.push([offer, asked]),
  })
  return { updates, offers }
}

/** A copy that links a release, over the answers `checkRelease` would give. */
function linking(
  answers: ReleaseAnswer[],
  { automatic = true }: { automatic?: boolean } = {},
) {
  const asks: boolean[] = []
  const offers: [UpdateOffer, { asked: boolean }][] = []
  const updates = createUpdates({
    mode: 'link',
    automatic,
    source: linkSource(async (forced) => {
      asks.push(forced)
      return answers[Math.min(asks.length, answers.length) - 1]!
    }),
    onChange: () => {},
    onOffer: (offer, asked) => offers.push([offer, asked]),
  })
  return { updates, asks, offers }
}

const answered = (release: ReleaseAnswer['release']): ReleaseAnswer => ({
  release,
  checkedAt: NOW.toISOString(),
  failed: false,
})

const FAILED: ReleaseAnswer = { release: null, checkedAt: null, failed: true }

describe('a check on a copy that installs updates', () => {
  it('answers current with the time it checked', async () => {
    const { updates } = installing(fakeUpdater(null))

    expect(await updates.check()).toEqual({ status: 'current' })
    expect(updates.state().checkedAt).toBe(NOW.toISOString())
  })

  it('answers downloading, then offers the restart once it is downloaded', async () => {
    const fake = fakeUpdater('0.74.0')
    const { updates, offers } = installing(fake)

    expect(await updates.check()).toEqual({
      status: 'downloading',
      version: '0.74.0',
    })
    fake.downloaded('0.74.0')

    expect(updates.state().known).toEqual({
      status: 'ready',
      version: '0.74.0',
    })
    expect(offers).toEqual([
      [{ action: 'restart', version: '0.74.0' }, { asked: false }],
    ])
  })

  it('answers ready without asking again once an update is downloaded', async () => {
    const fake = fakeUpdater('0.74.0')
    const { updates } = installing(fake)
    await updates.check()
    fake.downloaded('0.74.0')

    expect(await updates.check()).toEqual({
      status: 'ready',
      version: '0.74.0',
    })
    expect(fake.checks()).toBe(1)
  })

  it('links the release when its download fails', async () => {
    const fake = fakeUpdater('0.74.0')
    const { updates } = installing(fake)
    await updates.check()

    fake.failDownload(new Error('net::ERR_CONNECTION_RESET'))

    await vi.waitFor(() =>
      expect(updates.state().known).toEqual({ status: 'available', ...NEWER }),
    )
  })

  it('tells about a release without downloading it while automatic updates are off', async () => {
    const fake = fakeUpdater('0.74.0')
    const { updates } = installing(fake, { automatic: false })

    expect(await updates.check()).toEqual({ status: 'available', ...NEWER })
    expect(fake.updater.autoDownload).toBe(false)
  })

  it('downloads the release once automatic updates turn on', async () => {
    const { updates } = installing(fakeUpdater('0.74.0'), { automatic: false })
    await updates.check()

    updates.setAutomatic(true)

    await vi.waitFor(() =>
      expect(updates.state().known).toEqual({
        status: 'downloading',
        version: '0.74.0',
      }),
    )
  })

  it('installs a downloaded update on quit only while automatic updates are on', async () => {
    const fake = fakeUpdater('0.74.0')
    const { updates } = installing(fake)
    const before = updates.installsOnQuit()
    await updates.check()
    fake.downloaded('0.74.0')

    const on = updates.installsOnQuit()
    updates.setAutomatic(false)

    expect([before, on, updates.installsOnQuit()]).toEqual([false, true, false])
  })

  it('installs on quit an update that finished downloading while off, once turned back on', async () => {
    const fake = fakeUpdater('0.74.0')
    const { updates } = installing(fake)
    await updates.check()
    updates.setAutomatic(false)
    fake.downloaded('0.74.0')

    updates.setAutomatic(true)

    expect(updates.installsOnQuit()).toBe(true)
  })

  it('leaves the install on quit to the app, never to the updater', () => {
    const fake = fakeUpdater(null)

    installing(fake)

    expect(fake.updater.autoInstallOnAppQuit).toBe(false)
  })

  it('answers failed and keeps what it knew', async () => {
    const { updates } = installing(
      fakeUpdater(null, new Error('net::ERR_INTERNET_DISCONNECTED')),
    )
    await updates.check()

    expect(await updates.check()).toEqual({ status: 'failed' })
    expect(updates.state()).toMatchObject({
      known: { status: 'current' },
      checkedAt: NOW.toISOString(),
      failed: true,
      checking: false,
    })
  })

  it('asks once for two presses in a row', async () => {
    const fake = fakeUpdater(null)
    const { updates } = installing(fake)

    const answers = await Promise.all([updates.check(), updates.check()])

    expect(answers).toEqual([{ status: 'current' }, { status: 'current' }])
    expect(fake.checks()).toBe(1)
  })
})

describe('a check on a copy that links updates', () => {
  it('answers available with the release page', async () => {
    const { updates, offers } = linking([answered(NEWER)])

    expect(await updates.check()).toEqual({ status: 'available', ...NEWER })
    expect(offers).toEqual([
      [{ action: 'download', ...NEWER }, { asked: true }],
    ])
  })

  it('asks past the once a day limit', async () => {
    const { updates, asks } = linking([answered(null)])

    expect(await updates.check()).toEqual({ status: 'current' })
    expect(asks).toEqual([true])
  })

  it('answers failed, and current on a retry that answers', async () => {
    const { updates } = linking([FAILED, answered(null)])

    expect(await updates.check()).toEqual({ status: 'failed' })
    expect(updates.state().known).toBeNull()
    expect(await updates.check()).toEqual({ status: 'current' })
    expect(updates.state().failed).toBe(false)
  })
})

describe('updates turned off by the environment', () => {
  it('answers off, asks nothing, and keeps the choice it cannot change', async () => {
    const source = { look: vi.fn() }
    const updates = createUpdates({
      mode: 'off',
      automatic: true,
      source,
      onChange: () => {},
      onOffer: () => {},
    })

    updates.start(1000)
    updates.setAutomatic(false)

    expect(await updates.check()).toEqual({ status: 'off' })
    expect(source.look).not.toHaveBeenCalled()
    expect(updates.state().automatic).toBe(true)
  })
})

describe('the checks the app makes on its own', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('checks at launch and again on each interval, inside the daily limit', async () => {
    const { updates, asks, offers } = linking([answered(NEWER)])

    updates.start(1000)
    await vi.advanceTimersByTimeAsync(2000)

    expect(asks).toEqual([false, false, false])
    expect(offers[0]).toEqual([
      { action: 'download', ...NEWER },
      { asked: false },
    ])
  })

  it('offers a version once however often it is found', async () => {
    const { updates, offers } = linking([answered(NEWER)])

    updates.start(1000)
    await vi.advanceTimersByTimeAsync(2000)

    expect(offers).toHaveLength(1)
  })

  it('makes none while automatic updates are off', async () => {
    const { updates, asks } = linking([answered(NEWER)], { automatic: false })

    updates.start(1000)
    await vi.advanceTimersByTimeAsync(2000)

    expect(asks).toEqual([])
  })
})
