import { afterEach } from 'vitest'

import type { FrameRecord } from '@/shared/records/list'
import { frameOf } from '@/test/board'
import { BRIDGE } from '@/test/frame-bridge'

import { request } from '../bridge/channel'
import { leftTabStore } from '../left-panel/tab-store'

/** The hash the frame renders at, which a write goes from. */
export const HASH = 'c'.repeat(64)
/** The hash a write answers. */
export const ANSWERED = 'd'.repeat(64)
export const HERO = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})
/** A second frame beside the first, and the hash it renders at. */
export const ABOUT = frameOf('about', {
  box: { x: 600, y: 50, width: 400, height: 300 },
  order: 1,
})
export const ABOUT_HASH = 'e'.repeat(64)

// Indices: html 0, head 1, the injected style is skipped, body 2, main 3, then its divs 4 and 5.
export const COLUMN =
  '<main><div style="height:40px"></div><div style="height:40px"></div></main>'
/** The same two, in a flex column, where a drag moves one among its siblings. */
export const STACK = COLUMN.replace(
  '<main>',
  '<main style="display:flex;flex-direction:column">',
)
export const ROW =
  '<main style="display:flex"><div style="width:100px;height:40px"></div><div style="width:100px;height:40px"></div></main>'

let layer: HTMLDivElement | undefined

afterEach(() => {
  layer?.remove()
  layer = undefined
  leftTabStore.setState({ open: {} })
})

/** A canvas layer holding one live frame showing `body`, resolved once it has loaded. */
export async function mount(body: string): Promise<HTMLDivElement> {
  layer = document.createElement('div')
  layer.style.cssText = 'position:absolute;left:0;top:0'
  document.body.append(layer)
  await mountIn(layer, HERO, body, HASH)
  return layer
}

/** Adds a second live frame showing `body` beside the first, resolved once it has loaded. */
export async function mountBeside(
  container: HTMLDivElement,
  body: string,
): Promise<void> {
  await mountIn(container, ABOUT, body, ABOUT_HASH)
}

async function mountIn(
  container: HTMLDivElement,
  { ref, box, modifiedAt }: FrameRecord,
  body: string,
  hash: string,
): Promise<void> {
  const frame = document.createElement('div')
  frame.dataset.frame = ref
  frame.style.cssText = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'display:block;width:100%;height:100%;border:0'
  const loaded = new Promise((resolve) =>
    iframe.addEventListener('load', resolve, { once: true }),
  )
  iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${hash}">body{margin:0}</style>${BRIDGE}</head><body>${body}</body></html>`
  frame.append(iframe)
  container.append(frame)
  await loaded
  // Its reply follows the hash the bridge announced as it started.
  await request(iframe, 'element-box', { index: 0, hash: '' })
  iframe.dataset.renderedAt = modifiedAt
}

/** An empty canvas layer holding no frame, taken out after the test. */
export function bareLayer(): HTMLDivElement {
  layer = document.createElement('div')
  document.body.append(layer)
  return layer
}

/** A server answering every request with `status` and `body`, keeping each request's body and address. */
export function server(status: number, body: unknown) {
  const sent: unknown[] = []
  const urls: string[] = []
  const send: typeof fetch = async (url, init) => {
    urls.push(String(url))
    sent.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }
  return { sent, urls, send }
}
