import type { Page } from '@playwright/test'
import { PNG } from 'pngjs'

/** A point on screen, in CSS pixels. */
interface Point {
  x: number
  y: number
}

/** How long the screen must go without painting before an act counts as drawn. */
const QUIET_MS = 500

/**
 * Every frame Chromium painted while `act` ran and until the screen went
 * quiet after it, oldest first, so a page empty for one frame is seen.
 */
export async function paintedDuring(
  page: Page,
  act: () => Promise<void>,
): Promise<PNG[]> {
  const cdp = await page.context().newCDPSession(page)
  const shots: string[] = []
  let last = Date.now()
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    shots.push(data)
    last = Date.now()
    // A frame landing as the session closes has nobody left to answer.
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
  await act()
  last = Date.now()
  while (Date.now() - last < QUIET_MS) await page.waitForTimeout(50)
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  return shots.map((shot) => PNG.sync.read(Buffer.from(shot, 'base64')))
}

/** The middle of an element's box on screen. */
export function middleOf(
  box: Point & { width: number; height: number },
): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The color each painted frame shows at a point, as `r,g,b`. */
export function colorsAt(frames: readonly PNG[], { x, y }: Point): string[] {
  return frames.map(({ data, width }) => {
    const at = (Math.round(y) * width + Math.round(x)) * 4
    return data.subarray(at, at + 3).join(',')
  })
}
