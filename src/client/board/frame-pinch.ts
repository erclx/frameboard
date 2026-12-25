import { subscribe } from './bridge/channel'
import { followPage } from './bridge/shown'
import { canvasView } from './view'
import { wheelZoom } from './wheel'

/** Keeps a pinch over a page the board shows off the canvas from zooming the browser, on each page its iframe loads. */
export function holdFramePinch(iframe: HTMLIFrameElement): () => void {
  return followPage(
    iframe,
    () => subscribe(iframe, 'pinch', {}, () => {}).close,
  )
}

/**
 * Zooms the canvas on a pinch inside a frame, about the same point on screen,
 * on each page its iframe loads. The frame draws scaled by the canvas, so the
 * point is read in its own pixels and placed off its box.
 */
export function zoomOnFramePinch(iframe: HTMLIFrameElement): () => void {
  return followPage(
    iframe,
    () =>
      subscribe(iframe, 'pinch', {}, ({ at, deltaY, deltaMode }) => {
        const { left, top, width } = iframe.getBoundingClientRect()
        const scale = width / iframe.offsetWidth
        canvasView.zoomBy(wheelZoom(deltaY, deltaMode), {
          x: left + at.x * scale,
          y: top + at.y * scale,
        })
      }).close,
  )
}
