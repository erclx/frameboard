import { afterEach, describe, expect, it } from 'vitest'

import { openOverlay, overlayStore } from '@/client/palette/overlay'
import {
  DESKTOP_EVENT,
  type DesktopMessage,
  type DesktopState,
} from '@/shared/desktop-pick'

import { connectDesktop, desktopStore } from './desktop'

const STATE: DesktopState = {
  version: '0.73.0',
  update: {
    mode: 'auto',
    automatic: true,
    known: { status: 'current' },
    checking: false,
    failed: false,
    checkedAt: '2026-12-16T09:12:00.000Z',
  },
  captureBrowser: 'installed',
}

const cleanups: (() => void)[] = []

function connect(): void {
  cleanups.push(connectDesktop(window))
}

function send(message: DesktopMessage): void {
  window.dispatchEvent(new CustomEvent(DESKTOP_EVENT, { detail: message }))
}

function add(element: HTMLElement): HTMLElement {
  document.body.append(element)
  cleanups.push(() => element.remove())
  return element
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  openOverlay(null)
  desktopStore.setState({ state: null })
})

describe('what the desktop app sends a board page', () => {
  it('keeps the state it sends last', () => {
    connect()

    send({ type: 'state', state: STATE })
    send({ type: 'state', state: { ...STATE, captureBrowser: 'missing' } })

    expect(desktopStore.getState().state?.captureBrowser).toBe('missing')
  })

  it.each(['settings', 'shortcuts'] as const)('opens %s', (sheet) => {
    connect()

    send({ type: 'open', sheet, byKey: true })

    expect(overlayStore.getState().open).toBe(sheet)
  })

  it('opens in place of another overlay', () => {
    connect()
    openOverlay('commands')

    send({ type: 'open', sheet: 'settings', byKey: false })

    expect(overlayStore.getState().open).toBe('settings')
  })

  it('opens nothing over another dialog', () => {
    connect()
    const dialog = add(document.createElement('div'))
    dialog.dataset.slot = 'dialog-content'
    dialog.dataset.open = ''

    send({ type: 'open', sheet: 'settings', byKey: false })

    expect(overlayStore.getState().open).toBeNull()
  })

  it('leaves the key with a frame holding focus, and opens from the menu', () => {
    connect()
    add(document.createElement('iframe')).focus()

    send({ type: 'open', sheet: 'settings', byKey: true })
    const byKey = overlayStore.getState().open
    send({ type: 'open', sheet: 'settings', byKey: false })

    expect([byKey, overlayStore.getState().open]).toEqual([null, 'settings'])
  })
})
