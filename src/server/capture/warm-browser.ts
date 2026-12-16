import type { Browser, BrowserContextOptions, Page } from 'playwright-core'

/** How long a browser has to open a page, apart from what the page then loads. */
export const OPEN_TIMEOUT_MS = 10_000

/**
 * A browser that opened no page, which a live connection never rules out. It
 * names the browser, since a task reading two has to say which one broke.
 */
class UnopenedPageError extends Error {
  readonly browser: Browser

  constructor(browser: Browser, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause })
    this.name = 'UnopenedPageError'
    this.browser = browser
  }
}

export interface OpenedPage {
  page: Page
  /** Closes the page and the context it opened in. */
  close: () => Promise<void>
}

/**
 * Opens a page in a context of its own within `OPEN_TIMEOUT_MS`, since a
 * browser short of processes can hang here for good. A warm browser failing
 * this is replaced, so open every page on one through it.
 */
export async function openPage(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<OpenedPage> {
  const opening = openInContext(browser, options)
  let timer: NodeJS.Timeout | undefined
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      // A page arriving after its caller gave up would hold its context open.
      void opening.then((opened) => opened.close()).catch(() => {})
      const seconds = OPEN_TIMEOUT_MS / 1000
      reject(new Error(`The browser opened no page within ${seconds} s.`))
    }, OPEN_TIMEOUT_MS)
  })
  try {
    return await Promise.race([opening, expired])
  } catch (error) {
    throw new UnopenedPageError(browser, error)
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
    (error instanceof UnopenedPageError && error.browser === browser)
  )
}
