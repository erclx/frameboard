import '../styles.css'

import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { frameOf } from '@/test/board'
import { bridgeIn } from '@/test/frame-bridge'

import { Frame } from './frame'
import {
  clear,
  rememberHash,
  rememberInPlace,
  selectElement,
  selectionStore,
} from './selection'

const FRAME = frameOf('a')

function iframeOf(container: HTMLElement): HTMLIFrameElement {
  const iframe = container.querySelector<HTMLIFrameElement>(
    `[data-frame="${FRAME.ref}"] iframe`,
  )
  if (!iframe) throw new Error('The frame draws no iframe')
  return iframe
}

function loaded(iframe: HTMLIFrameElement): Promise<void> {
  return new Promise((resolve) =>
    iframe.addEventListener('load', () => resolve(), { once: true }),
  )
}

describe('Frame on a new page', () => {
  const SHOWN = 'c'.repeat(64)
  const OTHER = 'd'.repeat(64)

  afterEach(() => {
    act(() => clear(selectionStore))
  })

  async function pickedOnReload(hash: string): Promise<void> {
    const { container, rerender } = render(
      <Frame frame={FRAME} live version={0} />,
    )
    await loaded(iframeOf(container))
    await bridgeIn(iframeOf(container), { hash: SHOWN })
    act(() =>
      selectElement(selectionStore, 'studio/home', {
        frame: FRAME.ref,
        index: 4,
        hash: SHOWN,
      }),
    )
    const reloaded = loaded(iframeOf(container))

    rerender(<Frame frame={FRAME} live version={1} />)
    await reloaded
    await bridgeIn(iframeOf(container), { hash })
  }

  it('drops an element picked in other bytes to its frame', async () => {
    await pickedOnReload(OTHER)

    await expect.poll(() => selectionStore.getState().element).toBeNull()
    expect(selectionStore.getState().frames).toEqual([FRAME.ref])
  })

  it("moves an element onto the bytes the board's own in-place write left", async () => {
    const written = 'e'.repeat(64)
    rememberHash(FRAME.ref, written)
    rememberInPlace(FRAME.ref, SHOWN, written)

    await pickedOnReload(written)

    await expect
      .poll(() => selectionStore.getState().element?.hash)
      .toBe(written)
    expect(selectionStore.getState().element?.index).toBe(4)
  })

  it('keeps an element picked in the bytes the new page shows', async () => {
    await pickedOnReload(SHOWN)

    expect(selectionStore.getState().element?.index).toBe(4)
  })
})
