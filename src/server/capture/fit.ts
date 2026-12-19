import type { Browser, Page } from 'playwright-core'

import { fitHeight } from '@/server/board/frames'
import type { RefOptions } from '@/server/board/refs'
import { FrameboardError } from '@/shared/errors'
import { pageBox, topInset } from '@/shared/frame-device'
import { FRAME_SIZES, referenceHeight } from '@/shared/frame-sizes'
import { linkedBar, type LinkedWidth } from '@/shared/frame-widths'
import type { FitResult } from '@/shared/records/capture'
import type { FrameRecord } from '@/shared/records/list'

import { openFrame, type OpenFrameOptions } from './render'

interface Reading {
  height: number
  width: number
  /** The furthest uncropped right edge, element boxes and text runs both. */
  right: number
}

/** The widest a hugging width grows, past which the layout check reports the content clipped. */
export const HUG_MAX_WIDTH = FRAME_SIZES.desktop.width

/** What one measure of a frame's content reads. */
export interface ContentSize {
  /** The width it settled on, the box's own unless the frame hugs its width. */
  width: number
  /** The content's own height at that width. */
  height: number
  /** How wide the content lays out at that width, past it when it overflows. */
  contentWidth: number
  /** True when the body holds no element and no text, as a fresh skeleton. */
  empty: boolean
}

/**
 * Measures content as `frame fit` and the hug step read it, the height at a
 * 1 px viewport and at the reference height, never the box's own. Readings that
 * differ mean the content sizes off the viewport and refuse `fit-unbounded`.
 */
export async function measureContent(
  browser: Browser,
  {
    baseUrl,
    ref,
    box,
    hugWidth,
    fonts,
    lifeMs,
  }: {
    baseUrl: string
    ref: string
    box: { width: number; height: number }
    hugWidth: boolean
    /** As `openFrame` takes it, so the server measures what the board shows. */
    fonts?: OpenFrameOptions['fonts']
    /** How long each page it opens may stay open, as `openFrame` takes it. */
    lifeMs?: number
  },
): Promise<ContentSize> {
  const reference = referenceHeight(box.width)
  const opened = await openFrame(browser, {
    baseUrl,
    ref,
    box: { width: box.width, height: reference },
    theme: 'light',
    fonts,
    lifeMs,
  })
  let size: ContentSize
  try {
    const { page } = opened
    await page.evaluate(finishAnimations)
    const empty = await page.evaluate(isBodyEmpty)
    let width = box.width
    if (hugWidth && !empty) width = await readHugWidth(page, reference)
    const short = await readAt(page, { width, height: 1 })
    const current = await readAt(page, { width, height: reference })
    if (short.height !== current.height) {
      throw new FrameboardError(
        'fit-unbounded',
        `${ref} grows with the viewport, measuring ${short.height} px in a 1 px viewport and ${current.height} px at its ${reference} px reference height, so it has no content height to fit. Size it by hand with frame resize.`,
        { ref, heights: [short.height, current.height] },
      )
    }
    size = { width, height: short.height, contentWidth: current.width, empty }
  } finally {
    await opened.close()
  }
  // Only a load at the answer height shows what a page reading `innerHeight` draws.
  if (size.empty || (size.width === box.width && size.height === reference)) {
    return size
  }
  const confirmed = await readFreshAt(browser, {
    baseUrl,
    ref,
    box: { width: size.width, height: size.height },
    lifeMs,
  })
  if (confirmed.height !== size.height) {
    throw new FrameboardError(
      'fit-unbounded',
      `${ref} measures ${size.height} px but draws ${confirmed.height} px when opened at that height, so it sizes itself off the viewport it loads in, as a block set once from innerHeight does, and has no content height to fit. Size it by hand with frame resize, or with frame resize --scroll if it is meant to scroll.`,
      { ref, heights: [size.height, confirmed.height] },
    )
  }
  return size
}

/**
 * Measures in each browser and keeps the larger box, so content fits both the
 * hinted layout capture and the checks read and the unhinted one Chrome draws.
 */
export async function measureAcross(
  browsers: readonly Browser[],
  options: Parameters<typeof measureContent>[1],
): Promise<ContentSize> {
  const sizes = await Promise.all(
    browsers.map((browser) => measureContent(browser, options)),
  )
  const width = Math.max(...sizes.map((size) => size.width))
  // Each layout reads its height again at the width they settled on together.
  const settled =
    options.hugWidth && sizes.some((size) => size.width !== width)
      ? await Promise.all(
          browsers.map((browser) =>
            measureContent(browser, {
              ...options,
              box: { width, height: options.box.height },
              hugWidth: false,
            }),
          ),
        )
      : sizes
  return {
    width,
    height: Math.max(...settled.map((size) => size.height)),
    contentWidth: Math.max(...settled.map((size) => size.contentWidth)),
    empty: settled.every((size) => size.empty),
  }
}

/**
 * Reads content in a fresh page at `box` under `fonts: 'wait'`, since the
 * first open already refused a missing face and `require` would wait twice.
 */
async function readFreshAt(
  browser: Browser,
  options: {
    baseUrl: string
    ref: string
    box: { width: number; height: number }
    lifeMs?: number
  },
): Promise<Reading> {
  const opened = await openFrame(browser, {
    ...options,
    theme: 'light',
    fonts: 'wait',
  })
  try {
    await opened.page.evaluate(finishAnimations)
    return await opened.page.evaluate(readContentSize)
  } finally {
    await opened.close()
  }
}

/**
 * Sets a frame's height to its content's and hugs it, measuring each linked
 * width too, reporting the width and never changing it.
 */
export async function fitFrame(
  browsers: readonly Browser[],
  {
    baseUrl,
    frame,
    ...options
  }: RefOptions & { root: string; baseUrl: string; frame: FrameRecord },
): Promise<FitResult> {
  // A phone's page stands inside its status bar or side strips, so the box holds the page and both.
  const page = pageBox(frame.box, frame.device, frame.turn)
  const measured = await measureAcross(browsers, {
    baseUrl,
    ref: frame.ref,
    box: page,
    hugWidth: false,
  })
  const widths: LinkedWidth[] = []
  for (const { width } of frame.widths) {
    const bar = linkedBar(frame, width)
    const linked = await measureAcross(browsers, {
      baseUrl,
      ref: frame.ref,
      box: { width, height: referenceHeight(width) - bar },
      hugWidth: false,
    })
    widths.push({ width, height: linked.height + bar })
  }
  return {
    frame: await fitHeight(
      options.root,
      frame.ref,
      measured.height + topInset(frame.device, frame.turn),
      { ...options, widths },
    ),
    contentHeight: measured.height,
    contentWidth: measured.contentWidth,
    tooWide: measured.contentWidth > page.width,
  }
}

/**
 * The flow's `fit-content` width, widened to every visible child's right edge
 * read at the width it would settle on, so a child anchored by `right`, a
 * percentage, or the viewport follows the width rather than pushing it out.
 */
async function readHugWidth(page: Page, height: number): Promise<number> {
  await page.setViewportSize({ width: HUG_MAX_WIDTH, height })
  await settleResize(page)
  let width = Math.min(HUG_MAX_WIDTH, await page.evaluate(readFitWidth))
  for (let read = 0; read < 2 && width < HUG_MAX_WIDTH; read += 1) {
    const { right } = await readAt(page, { width, height })
    if (right <= width) break
    width = Math.min(HUG_MAX_WIDTH, right)
  }
  return width
}

async function readAt(
  page: Page,
  viewport: { width: number; height: number },
): Promise<Reading> {
  await page.setViewportSize(viewport)
  await settleResize(page)
  return page.evaluate(readContentSize)
}

/**
 * Waits two animation frames after a viewport resize, so a page's `resize`
 * listener has run and its layout settled before the next reading. A reading
 * taken straight after the resize sees the layout from before it.
 */
export async function settleResize(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
}

// The functions below run in the page, so each carries everything it reads.

/**
 * Jumps every animation with a finite end to that end, leaving a repeating
 * one and a scroll timeline running, since neither has an end to reach.
 */
export function finishAnimations(): void {
  for (const animation of document.getAnimations()) {
    const end = animation.effect?.getComputedTiming().endTime
    if (typeof end === 'number' && Number.isFinite(end)) animation.finish()
  }
}

function isBodyEmpty(): boolean {
  const body = document.body
  return body.children.length === 0 && (body.textContent ?? '').trim() === ''
}

// The root at `fit-content` shrinks to its widest line within the viewport,
// margins included, and the inline style is taken off again so the height
// readings lay out at the width they are given.
function readFitWidth(): number {
  const root = document.documentElement
  const before = root.style.width
  root.style.width = 'fit-content'
  const width = Math.ceil(root.getBoundingClientRect().width)
  root.style.width = before
  return Math.max(1, width)
}

// The furthest uncropped bottom and right edges, since `scrollHeight` stops at
// the viewport, with text counted to its line box. Its helpers copy those in the
// layout check's `readLayout`, and the two must agree.
export function readContentSize(): Reading {
  const root = document.documentElement
  const crops = (element: Element) => {
    const style = getComputedStyle(element)
    return style.overflowX !== 'visible' || style.overflowY !== 'visible'
  }
  // Follows the containing block chain, since an ancestor crops only what it contains.
  const anchors = (element: Element) => {
    const style = getComputedStyle(element)
    return style.position !== 'static' || style.transform !== 'none'
  }
  const containingBlock = (element: Element) => {
    const position = getComputedStyle(element).position
    let parent = element.parentElement
    if (position === 'fixed') {
      while (parent && getComputedStyle(parent).transform === 'none') {
        parent = parent.parentElement
      }
      return parent
    }
    if (position !== 'absolute') return parent
    while (parent && !anchors(parent)) parent = parent.parentElement
    return parent
  }
  const isCropped = (element: Element) => {
    for (
      let parent = containingBlock(element);
      parent && parent !== document.body && parent !== root;
      parent = containingBlock(parent)
    ) {
      if (crops(parent)) return true
    }
    return false
  }
  const hangOf = (lineHeight: number, height: number) =>
    lineHeight < height ? (height - lineHeight) / 2 : 0
  const textReach = (element: Element) => {
    let bottom = -Infinity
    let right = -Infinity
    if (crops(element)) return { bottom, right }
    const lineHeight = parseFloat(getComputedStyle(element).lineHeight)
    for (const child of element.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE) continue
      const range = document.createRange()
      range.selectNodeContents(child)
      for (const rect of range.getClientRects()) {
        if (rect.width === 0 && rect.height === 0) continue
        bottom = Math.max(bottom, rect.bottom - hangOf(lineHeight, rect.height))
        right = Math.max(right, rect.right)
      }
    }
    return { bottom, right }
  }
  const replaced = [
    'img',
    'video',
    'canvas',
    'iframe',
    'object',
    'embed',
    'audio',
  ]
  const ownBottom = (element: Element, rect: DOMRect) => {
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml')
      return rect.bottom
    if (replaced.includes(element.localName)) return rect.bottom
    const style = getComputedStyle(element)
    if (style.display !== 'inline') return rect.bottom
    const below =
      parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth)
    if (below > 0) return rect.bottom
    const above =
      parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth)
    return (
      rect.bottom - hangOf(parseFloat(style.lineHeight), rect.height - above)
    )
  }
  const rootRect = root.getBoundingClientRect()
  let bottom = rootRect.bottom
  let right = rootRect.right
  for (const element of document.querySelectorAll('body *')) {
    if (isCropped(element)) continue
    const rect = element.getBoundingClientRect()
    const text = textReach(element)
    bottom = Math.max(bottom, ownBottom(element, rect), text.bottom)
    // An empty box reaches nowhere, as `readLayout` leaves it out of `clipped`.
    if (rect.width === 0 && rect.height === 0) {
      right = Math.max(right, text.right)
    } else {
      right = Math.max(right, rect.right, text.right)
    }
  }
  return {
    height: Math.max(1, Math.ceil(bottom + window.scrollY)),
    width: root.scrollWidth,
    right: Math.ceil(right + window.scrollX),
  }
}
