import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  firstNotice,
  updateMode,
  type UpdateSource,
  watchUpdates,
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

/** An updater whose check resolves or rejects as the test says, emitting as the real one does. */
function fakeUpdater(check: () => Promise<unknown>) {
  const emitter = new EventEmitter()
  const source: UpdateSource = {
    on: (event, listener) => {
      emitter.on(event, listener)
      return source
    },
    checkForUpdates: vi.fn(check),
  }
  return { source, emitter }
}

describe('watchUpdates', () => {
  afterEach(() => {
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('reports a downloaded version', async () => {
    const { source, emitter } = fakeUpdater(async () => null)
    const onReady = vi.fn()

    watchUpdates({ updater: source, onReady, everyMs: 1000 })
    emitter.emit('update-downloaded', { version: '0.72.0' })

    expect(onReady).toHaveBeenCalledWith('0.72.0')
  })

  it('reads a failed check or an updater error as no news', async () => {
    const { source, emitter } = fakeUpdater(async () => {
      throw new Error('404 latest.yml')
    })
    const onReady = vi.fn()

    watchUpdates({ updater: source, onReady, everyMs: 1000 })
    emitter.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'))
    await vi.waitFor(() => expect(source.checkForUpdates).toHaveBeenCalled())

    expect(onReady).not.toHaveBeenCalled()
  })

  it('checks at launch and again on each interval', async () => {
    vi.useFakeTimers()
    const { source } = fakeUpdater(async () => null)

    watchUpdates({ updater: source, onReady: () => {}, everyMs: 1000 })
    vi.advanceTimersByTime(2000)

    expect(source.checkForUpdates).toHaveBeenCalledTimes(3)
  })
})
