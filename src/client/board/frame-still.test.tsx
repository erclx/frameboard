import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { bridgeIn } from '@/test/frame-bridge'

import { holdShown, shownHashOf } from './bridge/shown'
import { useFramePages, useStillUntilPainted } from './frame-still'
import { PageIframes } from './page-iframes'

interface ViewProps {
  src: string | null
  keeps?: boolean
  ready?: boolean
}

function View({ src, keeps, ready }: ViewProps) {
  const pages = useFramePages(src, keeps)
  useStillUntilPainted(pages, ready)
  return <PageIframes pages={pages} title="checkout" />
}

/** A page of its own address, holding `body`. */
function pageAt(body: string): string {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/html' }))
  urls.push(url)
  return url
}

const urls: string[] = []

/** The hash a bridged page announces. */
const HASH = 'c'.repeat(64)

afterEach(() => {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
})

function iframesIn(container: HTMLElement): HTMLIFrameElement[] {
  return [...container.querySelectorAll('iframe')]
}

function liveIn(container: HTMLElement): HTMLIFrameElement {
  const [live] = iframesIn(container)
  if (!live) throw new Error('The view draws no iframe')
  return live
}

/** A view showing a loaded first page that announced its bytes, ready for its address to move. */
async function loadedView(props: Partial<ViewProps> = {}) {
  const first = pageAt(
    `<base href="${location.origin}"><p>First</p><video muted></video>`,
  )
  const view = render(<View {...props} src={first} />)
  const old = liveIn(view.container)
  await new Promise((resolve) =>
    old.addEventListener('load', resolve, { once: true }),
  )
  act(() => holdShown(old, HASH))
  return { ...view, first, old }
}

describe('a page whose address moves', () => {
  it('loads the next page first in the document, under the old page as a still', async () => {
    const { container, rerender, old } = await loadedView()
    const next = pageAt('<p>Next</p>')

    rerender(<View src={next} />)

    const [live, still] = iframesIn(container)
    expect(live?.src).toBe(next)
    expect(still).toBe(old)
    expect(still).toHaveAttribute('data-still')
    expect(still?.inert).toBe(true)
  })

  it('takes the still off once the next page has loaded', async () => {
    const { container, rerender } = await loadedView()
    const next = pageAt('<p>Next</p>')

    rerender(<View src={next} />)

    await expect.poll(() => iframesIn(container)).toHaveLength(1)
    expect(liveIn(container).src).toBe(next)
  })

  it('keeps the first painted page through a second move', async () => {
    const { container, rerender, old } = await loadedView()
    const last = pageAt('<p>Last</p>')

    rerender(<View src={pageAt('<p>Between</p>')} />)
    rerender(<View src={last} />)

    const [live, still, ...rest] = iframesIn(container)
    expect(live?.src).toBe(last)
    expect(still).toBe(old)
    expect(rest).toEqual([])
  })

  it('goes on in the one iframe, with no still, when it moves before it announced its bytes', () => {
    const { container, rerender } = render(
      <View src={pageAt('<p>First</p>')} />,
    )
    const first = liveIn(container)
    const next = pageAt('<p>Next</p>')

    rerender(<View src={next} />)

    expect(iframesIn(container)).toEqual([first])
    expect(first.src).toBe(next)
  })

  it('lets go of the old page at once and stops what it plays', async () => {
    const { rerender, old } = await loadedView()
    await bridgeIn(old)
    const video = old.contentDocument?.querySelector('video')
    void video?.play().catch(() => undefined)
    const before = [shownHashOf(old), video?.paused]

    // A page that waits on its steps stays under the still while the old one is asked.
    rerender(<View src={pageAt('<p>Next</p>')} ready={false} />)

    expect(before).toEqual([HASH, false])
    expect(shownHashOf(old)).toBeNull()
    await expect.poll(() => video?.paused).toBe(true)
  })

  it('moves the focus the old page held to the new one', async () => {
    const { container, rerender, old } = await loadedView()
    old.focus()

    rerender(<View src={pageAt('<p>Next</p>')} />)

    expect(document.activeElement).toBe(liveIn(container))
  })

  it('loads in the one iframe with no still while none is kept', async () => {
    const { container, rerender, old } = await loadedView({ keeps: false })
    const next = pageAt('<p>Next</p>')

    rerender(<View src={next} keeps={false} />)

    expect(iframesIn(container)).toEqual([old])
    expect(old.src).toBe(next)
  })

  it('drops the still at once when none is kept any more', async () => {
    const { container, rerender } = await loadedView()
    const next = pageAt('<p>Next</p>')
    rerender(<View src={next} />)
    const live = liveIn(container)

    rerender(<View src={next} keeps={false} />)

    expect(iframesIn(container)).toEqual([live])
  })
})

describe('a page slow to load', () => {
  beforeEach(() => {
    // The load reaches no listener, as on a page a slow image holds.
    document.addEventListener('load', hush, true)
  })

  afterEach(() => {
    document.removeEventListener('load', hush, true)
    vi.useRealTimers()
  })

  function hush(event: Event): void {
    if (slow && event.target instanceof HTMLIFrameElement) {
      event.stopImmediatePropagation()
    }
  }

  let slow = false

  async function movedView(ready?: boolean) {
    slow = false
    const view = await loadedView()
    slow = true
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'],
    })
    view.rerender(<View src={pageAt('<p>Next</p>')} ready={ready} />)
    return view
  }

  it('shows 1 s after it announces its bytes', async () => {
    const { container } = await movedView()
    act(() => vi.advanceTimersByTime(500))
    act(() => holdShown(liveIn(container), 'd'.repeat(64)))

    act(() => vi.advanceTimersByTime(900))
    const waiting = iframesIn(container).length
    act(() => vi.advanceTimersByTime(100))
    act(() => vi.advanceTimersByTime(100))

    expect([waiting, iframesIn(container).length]).toEqual([2, 1])
  })

  it('shows after 3 s though it never announces itself', async () => {
    const { container } = await movedView()

    act(() => vi.advanceTimersByTime(2900))
    const waiting = iframesIn(container).length
    act(() => vi.advanceTimersByTime(100))

    expect([waiting, iframesIn(container).length]).toEqual([2, 1])
  })

  it('waits past its bytes until it is ready, and no longer than 3 s', async () => {
    const { container } = await movedView(false)
    act(() => holdShown(liveIn(container), 'd'.repeat(64)))

    act(() => vi.advanceTimersByTime(2900))
    const waiting = iframesIn(container).length
    act(() => vi.advanceTimersByTime(100))

    expect([waiting, iframesIn(container).length]).toEqual([2, 1])
  })
})

describe('a loaded page not ready yet', () => {
  it('stays under its still until it is', async () => {
    const { container, rerender } = await loadedView()
    const next = pageAt('<p>Next</p>')
    rerender(<View src={next} ready={false} />)
    const live = liveIn(container)
    await new Promise((resolve) =>
      live.addEventListener('load', resolve, { once: true }),
    )
    const waiting = iframesIn(container).length

    rerender(<View src={next} />)

    expect(waiting).toBe(2)
    await expect.poll(() => iframesIn(container)).toEqual([live])
  })
})
