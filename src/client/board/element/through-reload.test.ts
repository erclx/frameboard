import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BRIDGE_TAG } from '@/shared/frame-bridge/messages'
import type { ElementTree } from '@/shared/records/elements'

import { releaseShown, shownHashOf } from '../bridge/shown'
import { askThroughReload } from './through-reload'
import { trees } from './tree'

const REF = 'studio/home/hero'
const OLD = 'a'.repeat(64)
const NEW = 'b'.repeat(64)

describe('askThroughReload', () => {
  let iframe: HTMLIFrameElement
  let asked: string[]
  let page: string

  /** Holds the tree the server last answered for the frame. */
  function hold(hash: string) {
    const tree: ElementTree = { ref: REF, hash, elements: [] }
    trees.store.setState({
      byRef: { [REF]: { status: 'ready', version: 0, tree } },
    })
  }

  /** Posts the page's word for the bytes it shows, or null as it goes. */
  function announce(hash: string | null) {
    window.dispatchEvent(
      new MessageEvent('message', {
        source: iframe.contentWindow,
        origin: location.origin,
        data: { tag: BRIDGE_TAG, kind: 'shown', page, hash },
      }),
    )
  }

  beforeEach(() => {
    asked = []
    page = crypto.randomUUID()
    iframe = document.createElement('iframe')
    const frame = document.createElement('div')
    frame.dataset.frame = REF
    frame.append(iframe)
    document.body.append(frame)
    hold(OLD)
    announce(OLD)
  })

  afterEach(() => {
    vi.useRealTimers()
    iframe.parentElement?.remove()
    trees.store.setState({ byRef: {} })
  })

  /** A question the page answers with its place in the order asked, or never while `lost`. */
  const asking = (lost = false) => {
    asked.push('asked')
    return lost && asked.length === 1
      ? new Promise<number>(() => {})
      : Promise.resolve(asked.length)
  }

  it('answers a settled frame at the first asking', async () => {
    const answer = await askThroughReload(REF, () => asking())

    expect([answer, asked.length]).toEqual([1, 1])
  })

  it('asks again once the page that took the question with it shows anew', async () => {
    const answer = askThroughReload(REF, () => asking(true))
    announce(null)
    hold(NEW)
    announce(NEW)

    await expect(answer).resolves.toBe(2)
  })

  it('asks the page a reload loads beside the one that took the question', async () => {
    // Held still, so the wait for a frame that never shows again cannot answer it.
    vi.useFakeTimers()
    const answer = askThroughReload(REF, () => asking(true))
    const old = iframe
    iframe = document.createElement('iframe')
    old.before(iframe)
    releaseShown(old)
    hold(NEW)
    page = crypto.randomUUID()
    announce(NEW)

    await expect(answer).resolves.toBe(2)
    expect(shownHashOf(old)).toBeNull()
  })

  it('asks again once a page older than the tree reloads', async () => {
    hold(NEW)
    const answer = askThroughReload(REF, () => asking())
    await Promise.resolve()
    announce(null)
    announce(NEW)

    await expect(answer).resolves.toBe(2)
  })

  it('asks again once the tree catches up with the page', async () => {
    announce(NEW)
    const answer = askThroughReload(REF, () => asking())
    // The first answer settles ahead of the tree.
    await new Promise((settled) => setTimeout(settled))
    hold(NEW)

    await expect(answer).resolves.toBe(2)
  })

  it('asks a last time after the wait for a frame that never shows again', async () => {
    vi.useFakeTimers()
    const answer = askThroughReload(REF, () => asking(true))
    announce(null)

    await vi.advanceTimersByTimeAsync(2000)

    await expect(answer).resolves.toBe(2)
  })

  it('asks once in a frame whose tree the server refused, whatever its page shows', async () => {
    announce(null)
    trees.store.setState({
      byRef: { [REF]: { status: 'refused', message: 'no tree', version: 0 } },
    })

    const answer = await askThroughReload(REF, () => asking())

    expect(answer).toBe(1)
  })

  it('asks once over bare canvas', async () => {
    const answer = await askThroughReload(undefined, () => asking())

    expect(answer).toBe(1)
  })
})
