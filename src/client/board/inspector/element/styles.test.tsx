import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { BRIDGE } from '@/test/frame-bridge'

import { newTextStore } from '../../element/new-text'
import { useLiveElement } from './styles'

const HASH = 'c'.repeat(64)
// Indices: html 0, head 1, the injected style and bridge are skipped, body 2, p 3.
const KEY = { frame: 'studio/home/hero', index: 3, hash: HASH }

describe('useLiveElement', () => {
  let drawn: HTMLDivElement | undefined

  afterEach(() => {
    act(() => newTextStore.setState({ key: null, drawn: 0 }))
    drawn?.remove()
    drawn = undefined
  })

  /** The hero's live frame holding one blank Text. */
  async function frame() {
    drawn = document.createElement('div')
    drawn.dataset.frame = KEY.frame
    const iframe = document.createElement('iframe')
    iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}"></style>${BRIDGE}</head><body><p style="width: 0"></p></body></html>`
    drawn.append(iframe)
    document.body.append(drawn)
    await expect
      .poll(() => iframe.contentDocument?.querySelector('p'))
      .toBeTruthy()
    return iframe
  }

  it('reads a new Text again once its hint gives it a box', async () => {
    const iframe = await frame()
    const { result } = renderHook(() => useLiveElement(KEY))
    await expect.poll(() => result.current?.layout.width).toBe(0)
    const text = iframe.contentDocument?.querySelector('p')
    if (!text) throw new Error('No Text drawn')

    text.style.width = '232px'
    act(() => newTextStore.setState({ key: KEY, drawn: 1 }))

    await expect.poll(() => result.current?.layout.width).toBe(232)
  })
})
