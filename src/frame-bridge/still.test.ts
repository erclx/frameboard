import { afterEach, describe, expect, it } from 'vitest'

import { ask, bridgedFrame } from '@/test/frame-bridge'

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

async function frameOf(body: string, head = ''): Promise<HTMLIFrameElement> {
  iframe = await bridgedFrame(body, { head })
  return iframe
}

function pageOf(frame: HTMLIFrameElement): Window & typeof globalThis {
  const view = frame.contentWindow as (Window & typeof globalThis) | null
  if (!view) throw new Error('The iframe holds no window')
  return view
}

const SPINNER =
  '<style>@keyframes spin { to { rotate: 1turn } } #s { animation: spin 1s infinite }</style>'

describe('hold-still', () => {
  it('pauses a playing clip, and one its page starts again', async () => {
    const frame = await frameOf('<video muted></video>')
    const video = pageOf(frame).document.querySelector('video')
    if (!video) throw new Error('The page holds no video')
    const play = () => void video.play().catch(() => undefined)
    play()

    await ask(frame, 'hold-still', {})
    const held = video.paused
    play()

    expect(held).toBe(true)
    await expect.poll(() => video.paused).toBe(true)
  })

  it('stops a running animation where it stands', async () => {
    const frame = await frameOf('<div id="s"></div>', SPINNER)
    const states = () =>
      pageOf(frame)
        .document.getAnimations()
        .map(({ playState }) => playState)

    await ask(frame, 'hold-still', {})

    expect(states()).toEqual(['paused'])
  })

  it('keeps what an open request shows once that request closes', async () => {
    const frame = await frameOf('<input id="c" type="range" data-binds="--x">')
    const { close } = await ask(frame, 'hide-controls', {})
    await ask(frame, 'hold-still', {})

    close()
    // The page reads messages in order, so this one lands after the close.
    const read = new Promise((resolve) =>
      pageOf(frame).addEventListener('message', resolve, { once: true }),
    )
    frame.contentWindow?.postMessage('after', '*')
    await read

    const control = pageOf(frame).document.getElementById('c') as Element
    expect(pageOf(frame).getComputedStyle(control).display).toBe('none')
  })
})
