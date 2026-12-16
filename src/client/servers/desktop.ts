import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { openOverlay, overlayStore } from '@/client/palette/overlay'
import {
  DESKTOP_EVENT,
  type DesktopMessage,
  desktopPath,
  type DesktopRequest,
  type DesktopState,
} from '@/shared/desktop-pick'

/** What the desktop app last said about itself, null in a browser tab, which no app speaks to. */
export const desktopStore = createStore<{ state: DesktopState | null }>()(
  () => ({ state: null }),
)

export function useDesktop(): DesktopState | null {
  return useStore(desktopStore, ({ state }) => state)
}

/** Asks the app for something by navigating to a path it catches and cancels, so this page stays. */
export function askDesktop(request: DesktopRequest): void {
  window.location.assign(desktopPath(request))
}

/** Keeps the app's state and opens the sheets its menu asks for. Returns the function that stops it. */
export function connectDesktop(win: Window): () => void {
  const hear = (event: Event) => {
    const message = (event as CustomEvent<DesktopMessage>).detail
    if (message.type === 'state') {
      desktopStore.setState({ state: message.state })
      return
    }
    if (mayOpen(win.document, message.byKey)) openOverlay(message.sheet)
  }
  win.addEventListener(DESKTOP_EVENT, hear)
  return () => win.removeEventListener(DESKTOP_EVENT, hear)
}

/** An overlay gives way to another, while any other dialog and a frame holding focus keep the press. */
function mayOpen(doc: Document, byKey: boolean): boolean {
  if (byKey && doc.activeElement?.tagName === 'IFRAME') return false
  return (
    overlayStore.getState().open !== null ||
    doc.querySelector('[data-slot="dialog-content"][data-open]') === null
  )
}
