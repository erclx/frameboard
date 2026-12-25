import type { Handlers } from './handler'

/**
 * Holds the browser's zoom inside the frame, where the board's own listener
 * hears nothing. The bridge binds ahead of the page, so each pinch adds its
 * hold as it starts, which lands after the page's own on the window.
 */
export const pinchHandlers: Handlers = {
  pinch: (_args, { push, onClose }) => {
    const hold = (event: WheelEvent) => {
      if (!event.ctrlKey || event.defaultPrevented) return
      event.preventDefault()
      const { clientX: x, clientY: y, deltaY, deltaMode } = event
      push({ at: { x, y }, deltaY, deltaMode })
    }
    const start = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      // One the page stopped still waits, and adding it again would keep its old place.
      window.removeEventListener('wheel', hold)
      window.addEventListener('wheel', hold, { once: true, passive: false })
    }
    // Not passive, since the browser sends a page of passive listeners a wheel nothing can cancel.
    window.addEventListener('wheel', start, { capture: true, passive: false })
    onClose(() => {
      window.removeEventListener('wheel', start, true)
      window.removeEventListener('wheel', hold)
    })
    return true
  },
}
