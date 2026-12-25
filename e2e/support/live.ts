import type { Page } from '@playwright/test'

import type { ServerMessage } from '@/shared/live-messages'

/** Records every live message the page reads, for a page not yet opened. */
export async function recordLive(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const read: string[] = []
    Object.assign(window, { liveRead: read })
    window.WebSocket = class extends window.WebSocket {
      constructor(...args: ConstructorParameters<typeof WebSocket>) {
        super(...args)
        this.addEventListener('message', (event) => {
          read.push(String(event.data))
        })
      }
    }
  })
}

/** The live messages the page has read since `recordLive`, in order. */
export async function liveMessages(page: Page): Promise<ServerMessage[]> {
  const read = await page.evaluate(
    () => (window as unknown as { liveRead: string[] }).liveRead,
  )
  return read.map((text) => JSON.parse(text) as ServerMessage)
}
