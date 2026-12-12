import { type RefObject, useEffect } from 'react'

import { subscribe } from './bridge/channel'
import { followPage } from './bridge/shown'

/**
 * Hides a scroll or hugging frame's own scrollbar on every page its iframe
 * loads, the frame holding the style while the board keeps the request open,
 * so the board lays the page out at the size capture, the checks, and the hug
 * measure do.
 */
export function useHiddenScrollbar(
  iframe: RefObject<HTMLIFrameElement | null>,
  live: boolean,
  hide: boolean,
): void {
  useEffect(() => {
    const element = iframe.current
    if (!live || !element || !hide) return
    return followPage(
      element,
      () => subscribe(element, 'hide-scrollbar', {}, () => {}).close,
    )
  }, [iframe, live, hide])
}
