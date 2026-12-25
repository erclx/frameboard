import { afterEach, describe, expect, it } from 'vitest'

import {
  createWheelRun,
  holdBrowserZoom,
  isNotch,
  panEase,
  wheelPixels,
  wheelZoom,
} from './wheel'

const PIXEL = WheelEvent.DOM_DELTA_PIXEL
const LINE = WheelEvent.DOM_DELTA_LINE

describe('isNotch', () => {
  it.each([50, -50, 100, -120])(
    'reads a pixel delta of %i as a notch',
    (delta) => {
      expect(isNotch(delta, PIXEL)).toBe(true)
    },
  )

  it.each([1, -12, 49, -49])(
    'reads a pixel delta of %i as a trackpad',
    (delta) => {
      expect(isNotch(delta, PIXEL)).toBe(false)
    },
  )

  it('reads any line-mode delta as a notch', () => {
    expect(isNotch(1, LINE)).toBe(true)
  })

  it('reads a still axis as no notch, in either mode', () => {
    expect(isNotch(0, LINE)).toBe(false)
  })
})

describe('wheelPixels', () => {
  it('keeps a pixel delta as it is', () => {
    expect(wheelPixels(-37, PIXEL)).toBe(-37)
  })

  it('reads a line as 16 pixels', () => {
    expect(wheelPixels(-3, LINE)).toBe(-48)
  })
})

describe('wheelZoom', () => {
  it('steps one notch in for a notch up, whatever its size', () => {
    expect(wheelZoom(-300, PIXEL)).toBeCloseTo(1.2)
  })

  it('steps one notch out for a line-mode notch down', () => {
    expect(wheelZoom(3, LINE)).toBeCloseTo(1 / 1.2)
  })

  it('follows the curve for a small pinch delta', () => {
    expect(wheelZoom(-10, PIXEL)).toBeCloseTo(2 ** 0.1)
  })
})

describe('panEase', () => {
  it('starts at none of the distance and ends at all of it', () => {
    expect([panEase(0), panEase(1)]).toEqual([0, 1])
  })

  it('covers more than a linear share early', () => {
    expect(panEase(0.25)).toBeGreaterThan(0.25)
  })

  it('never moves backward across the ease', () => {
    const shares = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map(panEase)

    expect(shares).toEqual([...shares].sort((a, b) => a - b))
  })
})

describe('createWheelRun', () => {
  const board = document.createElement('div')
  const note = document.createElement('section')
  note.setAttribute('data-keeps-wheel', '')
  const line = note.appendChild(document.createElement('p'))

  /** A wheel over `target` at a spot, `at` milliseconds into the case. */
  const wheel = (target: Element, at: number, x = 100, y = 100) => ({
    target,
    timeStamp: at,
    clientX: x,
    clientY: y,
  })

  it('takes a wheel over the canvas', () => {
    expect(createWheelRun()(wheel(board, 0))).toBe(true)
  })

  it('leaves a wheel over anything inside a marked surface', () => {
    expect(createWheelRun()(wheel(line, 0))).toBe(false)
  })

  it('keeps a pan going over a surface that slides under the pointer', () => {
    const takes = createWheelRun()
    takes(wheel(board, 0))

    const held = [400, 800, 1200].map((at) => takes(wheel(line, at)))

    expect(held).toEqual([true, true, true])
  })

  it('leaves a wheel to the surface once the pan has rested half a second', () => {
    const takes = createWheelRun()
    takes(wheel(board, 0))

    expect(takes(wheel(line, 500))).toBe(false)
  })

  it.each([
    [109, true],
    [110, false],
  ])(
    'reads a pan from 100 px across, at %i px, as still under way: %s',
    (x, held) => {
      const takes = createWheelRun()
      takes(wheel(board, 0))

      expect(takes(wheel(line, 50, x))).toBe(held)
    },
  )

  it('ends the pan for good once a surface takes a wheel', () => {
    const takes = createWheelRun()
    takes(wheel(board, 0))
    takes(wheel(line, 50, 200))

    expect(takes(wheel(line, 100))).toBe(false)
  })
})

describe('holdBrowserZoom', () => {
  const cleanups: (() => void)[] = []

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.()
  })

  /** The board's window at `path`, holding a panel and a canvas. */
  function boardAt(path: string) {
    cleanups.push(holdBrowserZoom(window, () => path))
    const panel = document.createElement('aside')
    const canvas = document.createElement('div')
    canvas.setAttribute('data-canvas', '')
    document.body.append(panel, canvas)
    cleanups.push(() => {
      panel.remove()
      canvas.remove()
    })
    return { panel, canvas }
  }

  /** Whether an event sent at `target` arrived cancelled, which is what holds the browser's own zoom. */
  function cancelled(target: Element, event: Event): boolean {
    target.dispatchEvent(event)
    return event.defaultPrevented
  }

  const wheel = (init: WheelEventInit) =>
    new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
  // Chromium has no GestureEvent, and the hold reads its type and target alone.
  const gesture = (type: string) =>
    new Event(type, { bubbles: true, cancelable: true })

  it.each(['/p/webapp', '/p/webapp/home', '/p/webapp/home/presenter'])(
    'cancels a Ctrl wheel over a panel at %s',
    (path) => {
      const { panel } = boardAt(path)
      expect(cancelled(panel, wheel({ deltaY: -10, ctrlKey: true }))).toBe(true)
    },
  )

  it('cancels a Ctrl wheel whose panel stops it', () => {
    const { panel } = boardAt('/p/webapp/home')
    panel.addEventListener('wheel', (event) => event.stopPropagation())

    expect(cancelled(panel, wheel({ deltaY: -10, ctrlKey: true }))).toBe(true)
  })

  it('leaves a Ctrl wheel on home to the browser', () => {
    const { panel } = boardAt('/')
    expect(cancelled(panel, wheel({ deltaY: -10, ctrlKey: true }))).toBe(false)
  })

  it.each([{}, { shiftKey: true }, { metaKey: true }])(
    'leaves a wheel held with %o to scroll on a board',
    (keys) => {
      const { panel } = boardAt('/p/webapp/home')
      expect(cancelled(panel, wheel({ deltaY: 100, ...keys }))).toBe(false)
    },
  )

  it.each(['gesturestart', 'gesturechange', 'gestureend'])(
    "cancels Safari's %s over a panel",
    (type) => {
      const { panel } = boardAt('/p/webapp/home')
      expect(cancelled(panel, gesture(type))).toBe(true)
    },
  )

  it("leaves Safari's gesture on home to the browser", () => {
    const { panel } = boardAt('/')
    expect(cancelled(panel, gesture('gesturestart'))).toBe(false)
  })

  it("leaves Safari's gesture over the canvas, which its wheel is made from", () => {
    const { canvas } = boardAt('/p/webapp/home')
    expect(cancelled(canvas, gesture('gesturechange'))).toBe(false)
  })
})
