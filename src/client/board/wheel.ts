/** The pixels one line of a line-mode wheel event stands for. */
export const LINE_PX = 16

/** How long a notch's pan takes to land. */
export const PAN_EASE_MS = 120

/** The zoom a mouse notch takes, the toolbar's own step. */
const NOTCH_STEP = 1.2

/**
 * Whether a wheel axis is a mouse notch, line mode or 50 pixels and up. No
 * standard field tells a mouse from a trackpad, so a fast fling reads as notches.
 */
export function isNotch(delta: number, deltaMode: number): boolean {
  if (delta === 0) return false
  return deltaMode === WheelEvent.DOM_DELTA_LINE || Math.abs(delta) >= 50
}

/** One axis of a wheel event in screen pixels. */
export function wheelPixels(delta: number, deltaMode: number): number {
  return deltaMode === WheelEvent.DOM_DELTA_LINE ? delta * LINE_PX : delta
}

/**
 * The factor one zooming wheel event scales by. A notch steps once whatever
 * its size, while a pinch's small deltas follow the curve, so the pinch stays
 * smooth.
 */
export function wheelZoom(deltaY: number, deltaMode: number): number {
  if (deltaY === 0) return 1
  if (isNotch(deltaY, deltaMode)) {
    return deltaY < 0 ? NOTCH_STEP : 1 / NOTCH_STEP
  }
  return 2 ** (-deltaY * 0.01)
}

/** The share of a notch's pan covered at `t`, from 0 to 1, fast then settling. */
export function panEase(t: number): number {
  return 1 - (1 - t) ** 3
}

/** How long the wheel rests before the next one reads as a new scroll, as Chromium reads it. */
const RUN_REST_MS = 500

/** The screen pixels the pointer moves before its next wheel reads as a new scroll, as Chromium reads it. */
const RUN_SLOP_PX = 10

/**
 * Reads whether each wheel is the canvas's, false for one over a surface
 * marked `data-keeps-wheel`. A run the canvas already has stays its own
 * at the same spot, so a surface sliding under the pointer never stops a pan.
 */
export function createWheelRun(): (
  event: Pick<WheelEvent, 'target' | 'clientX' | 'clientY' | 'timeStamp'>,
) => boolean {
  let run: { x: number; y: number; last: number } | null = null
  return ({ target, clientX: x, clientY: y, timeStamp }) => {
    if (
      run &&
      timeStamp - run.last < RUN_REST_MS &&
      Math.hypot(x - run.x, y - run.y) < RUN_SLOP_PX
    ) {
      run.last = timeStamp
      return true
    }
    const kept =
      target instanceof Element && target.closest('[data-keeps-wheel]') !== null
    run = kept ? null : { x, y, last: timeStamp }
    return !kept
  }
}

/** A page of the board or its presenter window, home being the one screen with no zoom of its own. */
const BOARD_ROUTE = /^\/p\//

const GESTURES = ['gesturestart', 'gesturechange', 'gestureend'] as const

/**
 * Keeps a pinch or a Ctrl wheel from zooming the browser on a board route.
 * Safari sends a pinch as a gesture first and makes the wheel from one nothing
 * cancelled, so a gesture over the canvas is left for the wheel zooming it.
 */
export function holdBrowserZoom(
  target: EventTarget,
  path: () => string,
): () => void {
  const holdWheel = (event: Event) => {
    if (!(event as WheelEvent).ctrlKey || !BOARD_ROUTE.test(path())) return
    event.preventDefault()
  }
  const holdGesture = (event: Event) => {
    const { target: over } = event
    if (over instanceof Element && over.closest('[data-canvas]')) return
    if (BOARD_ROUTE.test(path())) event.preventDefault()
  }
  // Chromium reads a root listener as passive unless told, and drops its cancel.
  const held = { capture: true, passive: false }
  target.addEventListener('wheel', holdWheel, held)
  for (const type of GESTURES) target.addEventListener(type, holdGesture, held)
  return () => {
    target.removeEventListener('wheel', holdWheel, held)
    for (const type of GESTURES) {
      target.removeEventListener(type, holdGesture, held)
    }
  }
}
