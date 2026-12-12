import { useSyncExternalStore } from 'react'

/**
 * Whether Alt is down, read on the board's own window and cleared on blur, so
 * a release outside the window never leaves it stuck held.
 */
let held = false
/** True from an Alt press until any other key, so only a lone press and release counts. */
let lone = false
const listeners = new Set<() => void>()

function hold(next: boolean): void {
  if (held === next) return
  held = next
  for (const listener of listeners) listener()
}

/** Text entry, where a lone Alt is the typist's own to let go. */
function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement)
  )
}

function onDown(event: KeyboardEvent): void {
  lone = event.key === 'Alt'
  hold(event.altKey || event.key === 'Alt')
}

function onUp(event: KeyboardEvent): void {
  if (event.key !== 'Alt') return
  // A lone Alt let go focuses the window's menu bar on Windows, in the desktop app too.
  if (lone && !typing(event.target)) event.preventDefault()
  lone = false
  hold(false)
}

function onBlur(): void {
  lone = false
  hold(false)
}

/** Listens while anything reads the store, and stops with the last reader. */
export function subscribeAlt(listener: () => void): () => void {
  if (listeners.size === 0) {
    addEventListener('keydown', onDown)
    addEventListener('keyup', onUp)
    addEventListener('blur', onBlur)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    removeEventListener('keydown', onDown)
    removeEventListener('keyup', onUp)
    removeEventListener('blur', onBlur)
    onBlur()
  }
}

export function altHeld(): boolean {
  return held
}

export function useAltHeld(): boolean {
  return useSyncExternalStore(subscribeAlt, altHeld, () => false)
}
