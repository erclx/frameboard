import '../styles.css'

import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  liveStore,
  receiveClaims,
  receiveDisconnect,
} from '@/client/live/store'
import type { Claim } from '@/shared/records/claims'
import type { FrameRecord, PageRecord } from '@/shared/records/list'

import { Canvas } from './canvas'
import { modeStore } from './mode'

// 800 wide less 64 of padding each side, over 1344, is a scale of 0.5.
const BOX = { x: 2000, y: 0, width: 1344, height: 400 }
const FITTED = 'translate(-936px, 200px) scale(0.5)'

function hiddenFrame(pageRef: string): FrameRecord {
  return {
    ref: `${pageRef}/profile`,
    project: 'studio',
    page: pageRef.split('/')[1] ?? '',
    name: 'profile',
    path: `/board/${pageRef}/profile.html`,
    box: { x: 0, y: 0, width: 390, height: 844 },
    order: 0,
    hidden: true,
    locked: false,
    hugWidth: false,
    hugHeight: false,
    scroll: false,
    widths: [],
    placed: true,
    modifiedAt: '2026-10-15T00:00:00.000Z',
  }
}

function page(ref: string, frames: FrameRecord[] = []): PageRecord {
  return {
    ref,
    project: 'studio',
    name: ref.split('/')[1] ?? '',
    path: `/board/${ref}`,
    index: 0,
    layoutError: null,
    frames,
    sections: [],
  }
}

/** An agent's live reservation on `pageRef`, boxed where its frame will land. */
function reserve(pageRef: string) {
  const claim: Claim = {
    frame: `${pageRef}/next`,
    session: 's-1',
    agent: 'claude',
    tag: 'claude · s-1',
    claimedAt: '2026-10-19T10:00:00.000Z',
    expiresAt: '2999-01-01T00:00:00.000Z',
    box: BOX,
  }
  act(() => receiveClaims(liveStore, [claim]))
}

function renderCanvas(content: PageRecord) {
  return render(
    <div style={{ width: 800, height: 600 }}>
      <Canvas page={content} reloads={{}} />
    </div>,
  )
}

function viewOf(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-layer]')?.style.transform
}

/** A trackpad pan, which the canvas reads as the developer moving the view. */
function pan(container: HTMLElement) {
  container.querySelector('[data-hit-layer]')?.dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaX: 30,
      deltaY: 40,
    }),
  )
}

describe('a page opening beside an agent reservation', () => {
  afterEach(() => {
    act(() => receiveClaims(liveStore, []))
    modeStore.setState({ mode: 'edit' })
  })

  it('fits the reserved box when its only frame is hidden', () => {
    reserve('studio/open-hidden')

    const { container } = renderCanvas(
      page('studio/open-hidden', [hiddenFrame('studio/open-hidden')]),
    )

    expect(viewOf(container)).toBe(FITTED)
  })

  it('fits a box reserved on an empty page since the last visit', () => {
    renderCanvas(page('studio/open-return')).unmount()
    reserve('studio/open-return')

    const { container } = renderCanvas(page('studio/open-return'))

    expect(viewOf(container)).toBe(FITTED)
  })

  it('keeps the view of a page panned before the reservation', () => {
    const first = renderCanvas(page('studio/open-panned'))
    pan(first.container)
    first.unmount()
    reserve('studio/open-panned')

    const { container } = renderCanvas(page('studio/open-panned'))

    expect(viewOf(container)).toBe('translate(34px, 24px) scale(1)')
  })

  it('counts no reserved box in Play, which draws none', () => {
    modeStore.setState({ mode: 'play' })
    reserve('studio/open-play')

    const { container } = renderCanvas(page('studio/open-play'))

    expect(viewOf(container)).toBe('translate(64px, 64px) scale(1)')
  })

  it('stays put for a box reserved once the page is open', () => {
    act(() => receiveClaims(liveStore, []))
    const { container } = renderCanvas(page('studio/open-later'))

    reserve('studio/open-later')

    expect(viewOf(container)).toBe('translate(64px, 64px) scale(1)')
  })

  it('fits the reserved box when the claims land after the page, as on a reload', () => {
    receiveDisconnect(liveStore)
    const { container } = renderCanvas(page('studio/open-reload'))

    reserve('studio/open-reload')

    expect(viewOf(container)).toBe(FITTED)
  })

  it('waits for the first claims alone, even when they are empty', () => {
    receiveDisconnect(liveStore)
    const { container } = renderCanvas(page('studio/open-once'))
    act(() => receiveClaims(liveStore, []))

    reserve('studio/open-once')

    expect(viewOf(container)).toBe('translate(64px, 64px) scale(1)')
  })

  it('keeps a view panned before the claims land', () => {
    receiveDisconnect(liveStore)
    const { container } = renderCanvas(page('studio/open-reload-panned'))
    pan(container)

    reserve('studio/open-reload-panned')

    expect(viewOf(container)).toBe('translate(34px, 24px) scale(1)')
  })
})
