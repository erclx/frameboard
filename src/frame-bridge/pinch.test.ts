import { afterEach, describe, expect, it } from 'vitest'

import { ask, bridgedFrame } from '@/test/frame-bridge'

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

async function heldFrame() {
  iframe = await bridgedFrame('<p id="map">Hi</p>')
  const view = iframe.contentWindow as typeof window | null
  const map = iframe.contentDocument?.querySelector('p')
  if (!view || !map) throw new Error('The iframe holds no page')
  return { view, map, ...(await ask(iframe, 'pinch', {})) }
}

/** Sends a wheel over an element in the frame, answering whether anything cancelled it there. */
function wheel(target: Element, init: WheelEventInit): boolean {
  const view = target.ownerDocument.defaultView
  if (!view) throw new Error('The element is in no page')
  const event = new view.WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    ...init,
  })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

const PINCH = { deltaY: -4, clientX: 30, clientY: 20, ctrlKey: true }
const PUSHED = { at: { x: 30, y: 20 }, deltaY: -4, deltaMode: 0 }

describe('pinch', () => {
  it('cancels a Ctrl wheel the page left alone and pushes where it was and how far', async () => {
    const { map, reply, pushes } = await heldFrame()

    const cancelled = wheel(map, PINCH)

    expect(reply).toEqual({ value: true })
    expect(cancelled).toBe(true)
    await expect.poll(() => pushes).toEqual([PUSHED])
  })

  it('leaves a plain wheel to scroll the page', async () => {
    const { map, pushes } = await heldFrame()

    const cancelled = wheel(map, { ...PINCH, ctrlKey: false })
    wheel(map, PINCH)

    expect(cancelled).toBe(false)
    await expect.poll(() => pushes).toEqual([PUSHED])
  })

  it.each(['element', 'document', 'window'] as const)(
    'leaves a pinch the page cancels on its %s to the page',
    async (place) => {
      const { view, map, pushes } = await heldFrame()
      const holders = { element: map, document: view.document, window: view }
      const take = (event: Event) => event.preventDefault()
      holders[place].addEventListener('wheel', take, { passive: false })

      wheel(map, { ...PINCH, deltaY: -9 })
      holders[place].removeEventListener('wheel', take)
      wheel(map, PINCH)

      await expect.poll(() => pushes).toEqual([PUSHED])
    },
  )

  it('leaves the plain wheel after a pinch the page stopped to scroll', async () => {
    const { map, pushes } = await heldFrame()
    const stop = (event: Event) => event.stopPropagation()
    map.addEventListener('wheel', stop)
    wheel(map, { ...PINCH, deltaY: -9 })
    map.removeEventListener('wheel', stop)

    const cancelled = wheel(map, { ...PINCH, ctrlKey: false })
    wheel(map, PINCH)

    expect(cancelled).toBe(false)
    await expect.poll(() => pushes).toEqual([PUSHED])
  })

  it('hands every pinch back to the browser once the board closes the request', async () => {
    const { map, close } = await heldFrame()

    close()

    await expect.poll(() => wheel(map, PINCH)).toBe(false)
  })
})
