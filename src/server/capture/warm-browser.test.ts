import type { Browser, BrowserContext, Page } from 'playwright-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createWarmBrowser,
  MAX_PAGE_SIDE,
  openPage,
  PAGE_TIMEOUT_MS,
  PageExpiredError,
} from './warm-browser'

const CRASHED = 'browserContext.newPage: Target crashed'

interface StubOptions {
  connected?: boolean
  /** How a context opens its page, which a working browser answers at once. */
  newPage?: () => Promise<Page>
  /** How a context closes, which a working browser answers at once. */
  closePage?: () => Promise<void>
  /** What `close` waits on, for a browser slow to shut down. */
  closing?: Promise<void>
}

/** A browser holding no Chromium, recording how many contexts it has open. */
function stubBrowser({
  connected = true,
  newPage = async () => ({}) as Page,
  closePage = async () => {},
  closing,
}: StubOptions = {}) {
  const state = { connected, closed: false, contexts: 0 }
  const browser = {
    isConnected: () => state.connected,
    newContext: async () => {
      if (!state.connected) throw new Error('Browser has been closed.')
      state.contexts += 1
      return {
        newPage,
        close: async () => {
          await closePage()
          state.contexts -= 1
        },
      } as unknown as BrowserContext
    },
    close: async () => {
      await closing
      state.closed = true
      state.connected = false
    },
  } as unknown as Browser
  return { browser, state }
}

/** Launches the stubs in turn, counting, and refuses one past the last. */
function launcher(...stubs: ReturnType<typeof stubBrowser>[]) {
  const state = { launches: 0 }
  const launch = async () => {
    const next = stubs[state.launches]
    state.launches += 1
    if (!next) throw new Error('Launched too often.')
    return next.browser
  }
  return { launch, state }
}

/** A task reading one page, answering the browser it finished on. */
async function readPage(browser: Browser): Promise<Browser> {
  const opened = await openPage(browser, {})
  await opened.close()
  return browser
}

/** A page whose one read never answers until the page itself closes. */
function stuckPage({ closes = true } = {}) {
  let fail: (error: Error) => void = () => {}
  const read = new Promise<never>((_resolve, reject) => {
    fail = reject
  })
  const page = {
    evaluate: () => read,
    close: () => {
      if (!closes) return new Promise<void>(() => {})
      fail(new Error('page.evaluate: Target page has been closed'))
      return Promise.resolve()
    },
  } as unknown as Page
  return { page, fail }
}

const LIFE_MS = 30_000
const LIFE = { ms: LIFE_MS, of: 'site/home/hero' }

/** A task reading one page as the renderers do, its time on the page limited. */
async function readWithinLife(browser: Browser): Promise<Browser> {
  const { page, close } = await openPage(browser, {}, LIFE)
  try {
    await page.evaluate('1')
    return browser
  } finally {
    await close()
  }
}

const crash = async (): Promise<Page> => {
  throw new Error(CRASHED)
}

function deferred() {
  let resolve: () => void = () => {}
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('createWarmBrowser', () => {
  it('launches once for every task', async () => {
    const { launch, state } = launcher(stubBrowser())
    const warm = createWarmBrowser(launch)

    await Promise.all([warm.use(readPage), warm.use(readPage)])
    await warm.use(readPage)

    expect(state.launches).toBe(1)
  })

  it('launches again after a launch failed', async () => {
    const { browser } = stubBrowser()
    const outcomes = [new Error('No browser.'), browser]
    const warm = createWarmBrowser(async () => {
      const next = outcomes.shift()
      if (next instanceof Error) throw next
      if (!next) throw new Error('Launched too often.')
      return next
    })

    await expect(warm.use(readPage)).rejects.toThrow('No browser.')
    await expect(warm.use(readPage)).resolves.toBe(browser)
  })

  it('finishes a task on a new browser when the old one disconnected', async () => {
    const dead = stubBrowser({ connected: false })
    const fresh = stubBrowser()
    const { launch, state } = launcher(dead, fresh)
    const warm = createWarmBrowser(launch)

    await expect(warm.use(readPage)).resolves.toBe(fresh.browser)
    expect(state.launches).toBe(2)
  })

  it('finishes a task on a new browser when a connected one opens no page', async () => {
    const broken = stubBrowser({ newPage: crash })
    const fresh = stubBrowser()
    const warm = createWarmBrowser(launcher(broken, fresh).launch)

    await expect(warm.use(readPage)).resolves.toBe(fresh.browser)
    expect(broken.state.closed).toBe(true)
  })

  it('launches once for two tasks failing on one broken browser, leaving the replacement open', async () => {
    const broken = stubBrowser({ newPage: crash })
    const fresh = stubBrowser()
    const { launch, state } = launcher(broken, fresh)
    const warm = createWarmBrowser(launch)
    const late = deferred()

    const slow = warm.use(async (browser) => {
      if (browser === broken.browser) await late.promise
      return readPage(browser)
    })
    await warm.use(readPage)
    late.resolve()

    await expect(slow).resolves.toBe(fresh.browser)
    expect(state.launches).toBe(2)
    expect(fresh.state.closed).toBe(false)
  })

  it("tries again when another task's replacement closed the page it was reading", async () => {
    // Held open, as Chromium closes pages while it still reads as connected.
    const shutting = deferred()
    const broken = stubBrowser({ newPage: crash, closing: shutting.promise })
    const fresh = stubBrowser()
    const warm = createWarmBrowser(launcher(broken, fresh).launch)
    const late = deferred()

    const reading = warm.use(async (browser) => {
      if (browser === fresh.browser) return browser
      await late.promise
      throw new Error('page.evaluate: Target page has been closed')
    })
    await warm.use(readPage)
    late.resolve()

    await expect(reading).resolves.toBe(fresh.browser)
    shutting.resolve()
  })

  it("rejects with a task's own fault and keeps the browser", async () => {
    const healthy = stubBrowser()
    const { launch, state } = launcher(healthy)
    const warm = createWarmBrowser(launch)
    const fault = new Error('page.evaluate: Target crashed')
    let tries = 0

    await expect(
      warm.use(async () => {
        tries += 1
        throw fault
      }),
    ).rejects.toBe(fault)

    expect(tries).toBe(1)
    expect(healthy.state.closed).toBe(false)
    await warm.use(readPage)
    expect(state.launches).toBe(1)
  })

  it('keeps the browser for the tasks beside a page too large for Chromium', async () => {
    const healthy = stubBrowser()
    const { launch, state } = launcher(healthy)
    const warm = createWarmBrowser(launch)
    const oversized = { width: 800, height: MAX_PAGE_SIDE + 1 }

    const [tooLarge, beside] = await Promise.allSettled([
      warm.use((browser) => openPage(browser, { viewport: oversized })),
      warm.use(readPage),
    ])

    expect(tooLarge).toMatchObject({ reason: { code: 'capture-too-large' } })
    expect(beside).toMatchObject({ value: healthy.browser })
    expect(healthy.state.closed).toBe(false)
    expect(state.launches).toBe(1)
  })

  it('opens a page at exactly the largest side Chromium takes', async () => {
    const { browser } = stubBrowser()
    const viewport = { width: 800, height: MAX_PAGE_SIDE }

    await expect(openPage(browser, { viewport })).resolves.toBeDefined()
  })

  it('rejects on a second broken browser with no third try, and the next task launches', async () => {
    const second = stubBrowser({ newPage: crash })
    const fresh = stubBrowser()
    const { launch, state } = launcher(
      stubBrowser({ newPage: crash }),
      second,
      fresh,
    )
    const warm = createWarmBrowser(launch)

    await expect(warm.use(readPage)).rejects.toThrow(CRASHED)

    expect(state.launches).toBe(2)
    await expect(warm.use(readPage)).resolves.toBe(fresh.browser)
  })

  it('replaces the browser that broke when a task reads two', async () => {
    const healthy = stubBrowser()
    const fresh = stubBrowser()
    const hinted = launcher(stubBrowser({ newPage: crash }), fresh)
    const unhinted = launcher(healthy)
    const outer = createWarmBrowser(hinted.launch)
    const inner = createWarmBrowser(unhinted.launch)

    const read = outer.use((a) =>
      inner.use((b) => Promise.all([readPage(a), readPage(b)])),
    )

    await expect(read).resolves.toEqual([fresh.browser, healthy.browser])
    expect(hinted.state.launches).toBe(2)
    expect(unhinted.state.launches).toBe(1)
  })

  it('never waits a retry on a broken browser that hangs closing', async () => {
    const broken = stubBrowser({
      newPage: crash,
      closing: new Promise<void>(() => {}),
    })
    const fresh = stubBrowser()
    const warm = createWarmBrowser(launcher(broken, fresh).launch)

    await expect(warm.use(readPage)).resolves.toBe(fresh.browser)
  })

  describe('close', () => {
    it('closes a browser still launching', async () => {
      const { browser, state } = stubBrowser()
      const launched = deferred()
      const warm = createWarmBrowser(async () => {
        await launched.promise
        return browser
      })

      const reading = warm.use(async () => {})
      const closing = warm.close()
      launched.resolve()
      await Promise.all([closing, reading])

      expect(state.closed).toBe(true)
    })

    it('waits on a replaced browser still shutting down', async () => {
      const shutting = deferred()
      const broken = stubBrowser({ newPage: crash, closing: shutting.promise })
      const warm = createWarmBrowser(launcher(broken, stubBrowser()).launch)
      await warm.use(readPage)

      const order: string[] = []
      const closing = warm.close().then(() => order.push('closed'))
      await new Promise((resolve) => setImmediate(resolve))
      order.push('shut down')
      shutting.resolve()
      await closing

      expect(order).toEqual(['shut down', 'closed'])
    })

    it('refuses a task once closed', async () => {
      const warm = createWarmBrowser(launcher(stubBrowser()).launch)

      await warm.close()

      await expect(warm.use(readPage)).rejects.toThrow('closing')
    })

    it('launches nothing for a task that breaks while it closes', async () => {
      const { launch, state } = launcher(stubBrowser(), stubBrowser())
      const warm = createWarmBrowser(launch)

      const reading = warm.use(async (browser) => {
        await warm.close()
        return readPage(browser)
      })

      await expect(reading).rejects.toThrow('closing')
      expect(state.launches).toBe(1)
    })
  })
})

describe('openPage past its time limits', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('has a warm browser replaced when its page never opens', async () => {
    const hung = stubBrowser({ newPage: () => new Promise<Page>(() => {}) })
    const fresh = stubBrowser()
    const warm = createWarmBrowser(launcher(hung, fresh).launch)

    const reading = warm.use(readPage)
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS)

    await expect(reading).resolves.toBe(fresh.browser)
    expect(hung.state.closed).toBe(true)
  })

  it('has a warm browser replaced when its page never closes', async () => {
    const hung = stubBrowser({ closePage: () => new Promise<void>(() => {}) })
    const fresh = stubBrowser()
    const warm = createWarmBrowser(launcher(hung, fresh).launch)

    const reading = warm.use(readPage)
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS)

    await expect(reading).resolves.toBe(fresh.browser)
    expect(hung.state.closed).toBe(true)
  })

  it('closes the context of a page that opens late', async () => {
    const opened = deferred()
    const { browser, state } = stubBrowser({
      newPage: async () => {
        await opened.promise
        return {} as Page
      },
    })

    const opening = openPage(browser, {}).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS)
    expect(String(await opening)).toContain('opened no page within 10 s')
    opened.resolve()
    await vi.advanceTimersByTimeAsync(0)

    expect(state.contexts).toBe(0)
  })

  it('ends a read that never answers once its page is past its life, keeping the browser', async () => {
    const stuck = stubBrowser({ newPage: async () => stuckPage().page })
    const { launch, state } = launcher(stuck)
    const warm = createWarmBrowser(launch)

    const reading = warm.use(readWithinLife).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(LIFE_MS)

    expect(await reading).toBeInstanceOf(PageExpiredError)
    expect(String(await reading)).toContain(
      'site/home/hero did not finish within 30 s',
    )
    expect(stuck.state).toMatchObject({ contexts: 0, closed: false })
    await expect(warm.use(readPage)).resolves.toBe(stuck.browser)
    expect(state.launches).toBe(1)
  })

  it('leaves a page with no life to a read of any length', async () => {
    const { page } = stuckPage()
    const { browser } = stubBrowser({ newPage: async () => page })
    const opened = await openPage(browser, {})
    let ended = false
    void opened.page.evaluate('1').catch(() => {
      ended = true
    })

    await vi.advanceTimersByTimeAsync(LIFE_MS * 10)

    expect(ended).toBe(false)
  })

  it('stops the clock of a page that finished in time', async () => {
    let closes = 0
    const page = { close: async () => void (closes += 1) } as unknown as Page
    const { browser } = stubBrowser({ newPage: async () => page })

    const opened = await openPage(browser, {}, LIFE)
    await opened.close()
    await vi.advanceTimersByTimeAsync(LIFE_MS)

    expect(closes).toBe(0)
  })

  it('has a warm browser replaced when it cannot close a page past its life', async () => {
    const { page, fail } = stuckPage({ closes: false })
    const stuck = stubBrowser({ newPage: async () => page })
    const shut = stuck.browser.close
    stuck.browser.close = async () => {
      await shut()
      fail(new Error('page.evaluate: Browser has been closed'))
    }
    const fresh = stubBrowser({
      newPage: async () => ({ evaluate: async () => 1 }) as unknown as Page,
    })
    const warm = createWarmBrowser(launcher(stuck, fresh).launch)

    const reading = warm.use(readWithinLife)
    await vi.advanceTimersByTimeAsync(LIFE_MS + PAGE_TIMEOUT_MS)

    await expect(reading).resolves.toBe(fresh.browser)
  })
})
