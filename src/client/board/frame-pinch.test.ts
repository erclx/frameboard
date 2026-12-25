import { afterEach, describe, expect, it } from 'vitest'

import { ask, bridgedFrame, pinchIn } from '@/test/frame-bridge'

import { shownHashOf } from './bridge/shown'
import { holdFramePinch, zoomOnFramePinch } from './frame-pinch'
import { attachCanvas, type CanvasControls } from './view'

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  for (const iframe of document.querySelectorAll('iframe')) iframe.remove()
})

type Zoom = Parameters<CanvasControls['zoomBy']>

/** Every zoom a mounted canvas was asked for. */
function canvasZooms(): Zoom[] {
  const zooms: Zoom[] = []
  cleanups.push(
    attachCanvas(
      {
        zoomBy: (...zoom) => zooms.push(zoom),
        zoomTo: () => {},
        fit: () => {},
        fitTo: () => {},
        panBy: () => {},
        centerOn: () => {},
        visible: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      },
      'studio/home',
    ),
  )
  return zooms
}

/** A frame drawn at half size with its corner at 100, 50 on screen, once `bind` reached it. */
async function halfSizeFrame(
  bind: (iframe: HTMLIFrameElement) => () => void,
): Promise<HTMLIFrameElement> {
  const iframe = await bridgedFrame('<p>Hi</p>', {
    style:
      'position:fixed;left:100px;top:50px;width:400px;height:300px;border:0;transform:scale(.5);transform-origin:0 0',
  })
  await expect.poll(() => shownHashOf(iframe)).not.toBeNull()
  cleanups.push(bind(iframe))
  await settled(iframe)
  return iframe
}

/** A round trip, so every message sent either way before it has landed. */
async function settled(iframe: HTMLIFrameElement): Promise<void> {
  ;(await ask(iframe, 'live-body', {})).close()
}

describe('zoomOnFramePinch', () => {
  it('zooms the canvas about where the pinch stands on screen', async () => {
    const zooms = canvasZooms()
    const iframe = await halfSizeFrame(zoomOnFramePinch)

    const cancelled = pinchIn(iframe, { x: 40, y: 20, deltaY: -10 })

    expect(cancelled).toBe(true)
    await expect.poll(() => zooms).toHaveLength(1)
    expect(zooms[0]?.[0]).toBeCloseTo(2 ** 0.1)
    expect(zooms[0]?.[1]).toEqual({ x: 120, y: 60 })
  })
})

describe('holdFramePinch', () => {
  it('cancels a pinch and leaves the canvas where it stands', async () => {
    const zooms = canvasZooms()
    const iframe = await halfSizeFrame(holdFramePinch)

    const cancelled = pinchIn(iframe)
    await settled(iframe)

    expect(cancelled).toBe(true)
    expect(zooms).toEqual([])
  })
})
