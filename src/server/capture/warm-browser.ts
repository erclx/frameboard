import type { Browser, BrowserContextOptions, Page } from 'playwright-core'

import { FrameboardError } from '@/shared/errors'

/** How long a browser has to open a page, and then to close it, apart from what the page loads. */
export const PAGE_TIMEOUT_MS = 10_000

/** The longest side of a page Chromium opens, past which a healthy browser refuses the page. */
export const MAX_PAGE_SIDE = 10_000_000

/**
 * A browser that opened or closed no page, which a live connection never rules
 * out. It names the browser, since a task reading two has to say which broke.
 */
class BrokenBrowserError extends Error {
  readonly browser: Browser

  constructor(browser: Browser, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause })
    this.name = 'BrokenBrowserError'
    this.browser = browser
  }
}

/** A page closed at its time limit, which is its own content's fault and never its browser's. */
export class PageExpiredError extends Error {
  readonly life: PageLife

  constructor(life: PageLife) {
    super(`${life.of} did not finish within ${life.ms / 1000} s.`)
    this.name = 'PageExpiredError'
    this.life = life
  }
}

/** How long a page may stay open, and what it shows, as its error names it. */
export interface PageLife {
  ms: number
  of: string
}

export interface OpenedPage {
  page: Page
  /**
   * Closes the page and the context it opened in, within `PAGE_TIMEOUT_MS`. It
   * rejects with `PageExpiredError` for a page its time limit closed first.
   */
  close: () => Promise<void>
}

/**
 * Opens a page in a context of its own, with a time limit on its open and its
 * close, since a starved browser can hang at either for good. A warm browser
 * failing one is replaced, so open every page on one through it. `life` closes
 * a page still open past it, which rejects every wait on that page.
 */
export async function openPage(
  browser: Browser,
  options: BrowserContextOptions,
  life?: PageLife,
): Promise<OpenedPage> {
  assertPageOpens(options)
  const opening = openInContext(browser, options)
  try {
    const { page, close } = await withinLimit(opening, 'opened')
    const clock = life && startClock(browser, page, life)
    return {
      page,
      close: async () => {
        const expired = clock?.stop()
        await withinLimit(close(), 'closed').catch((error: unknown) => {
          throw new BrokenBrowserError(browser, error)
        })
        if (expired) throw expired
      },
    }
  } catch (error) {
    // A page arriving after its caller gave up would hold its context open.
    void opening.then((opened) => opened.close()).catch(() => {})
    throw new BrokenBrowserError(browser, error)
  }
}

/** Refuses a page past Chromium's own limit, which is the frame's fault and would read as the browser's. */
function assertPageOpens({ viewport }: BrowserContextOptions): void {
  if (!viewport) return
  const { width, height } = viewport
  if (Math.max(width, height) <= MAX_PAGE_SIDE) return
  throw new FrameboardError(
    'capture-too-large',
    `A page of ${width} by ${height} px is past the ${MAX_PAGE_SIDE} px a browser opens on a side. Pick a smaller size.`,
    { width, height, max: MAX_PAGE_SIDE },
  )
}

/**
 * Closes `page` once its life passes, since a page stuck in a loop never
 * answers an evaluate. A browser that cannot even close it is closed itself,
 * as nothing else would reject that wait. `stop` answers the error of a page
 * already past its life.
 */
function startClock(
  browser: Browser,
  page: Page,
  life: PageLife,
): { stop: () => PageExpiredError | null } {
  let expired: PageExpiredError | null = null
  const timer = setTimeout(() => {
    expired = new PageExpiredError(life)
    void withinLimit(page.close(), 'closed').catch(() =>
      browser.close().catch(() => {}),
    )
  }, life.ms)
  return {
    stop: () => {
      clearTimeout(timer)
      return expired
    },
  }
}

async function withinLimit<T>(
  work: Promise<T>,
  done: 'opened' | 'closed',
): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const seconds = PAGE_TIMEOUT_MS / 1000
      reject(new Error(`The browser ${done} no page within ${seconds} s.`))
    }, PAGE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([work, expired])
  } finally {
    clearTimeout(timer)
  }
}

async function openInContext(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<OpenedPage> {
  const context = await browser.newContext(options)
  try {
    return { page: await context.newPage(), close: () => context.close() }
  } catch (error) {
    // Not awaited, since a broken browser can hang closing too.
    void context.close().catch(() => {})
    throw error
  }
}

export interface WarmBrowser {
  /**
   * Runs `task` on the browser, launched on the first call and reused after.
   * A broken browser is replaced and the task run once more, so a task only
   * reads, and a fault of its own rejects with the browser kept.
   */
  use: <T>(task: (browser: Browser) => Promise<T>) => Promise<T>
  /** Closes the browser, one still launching or replaced included, so no Chromium outlives the server. */
  close: () => Promise<void>
}

/**
 * One warm browser shared by everything rendering, a failed launch not kept so
 * a browser installed later is found on the next call.
 */
export function createWarmBrowser(launch: () => Promise<Browser>): WarmBrowser {
  let current: Promise<Browser> | null = null
  let closed = false
  const retiring = new Set<Promise<void>>()

  const hold = (): Promise<Browser> => {
    if (closed) throw new Error('The board server is closing.')
    current ??= launch().catch((error: unknown) => {
      current = null
      throw error
    })
    return current
  }

  const retire = (browser: Browser) => {
    current = null
    const closing = browser
      .close()
      .catch(() => {})
      .finally(() => retiring.delete(closing))
    retiring.add(closing)
  }

  const attempt = async <T>(
    task: (browser: Browser) => Promise<T>,
    retries: number,
  ): Promise<T> => {
    const held = hold()
    const browser = await held
    try {
      return await task(browser)
    } catch (error) {
      // Replaced by another task, whose close can fail this one while the browser still reads as connected.
      const isReplaced = current !== held
      if (!isReplaced && !isBroken(browser, error)) throw error
      if (!isReplaced) retire(browser)
      if (retries === 0) throw error
      return attempt(task, retries - 1)
    }
  }

  return {
    use: (task) => attempt(task, 1),
    close: async () => {
      closed = true
      const launched = current
      current = null
      await Promise.all([
        launched?.then((open) => open.close()).catch(() => {}),
        ...retiring,
      ])
    },
  }
}

/** Whether `error` came of the browser rather than of the frame a task read in it. */
function isBroken(browser: Browser, error: unknown): boolean {
  return (
    !browser.isConnected() ||
    (error instanceof BrokenBrowserError && error.browser === browser)
  )
}
