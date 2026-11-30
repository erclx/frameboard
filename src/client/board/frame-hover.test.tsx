import '../styles.css'

import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { FrameRecord } from '@/shared/records/list'
import { frameOf } from '@/test/board'

import { Frame } from './frame'
import { modeStore } from './mode'
import { enterFrame, leaveFrame } from './play/entered'

/** Renders a frame with the pointer over it, as `markHovered` marks it. */
function hovered(record: FrameRecord) {
  const view = render(<Frame frame={record} live={false} version={0} />)
  const root = view.container.querySelector<HTMLElement>('[data-frame]')
  if (!root) throw new Error('no frame root')
  root.setAttribute('data-label-hover', '')
  return { ...view, root }
}

const ring = (container: HTMLElement) =>
  container.querySelector('[data-bezel-hover-ring]')

describe('a frame under the pointer', () => {
  afterEach(() => {
    act(() => leaveFrame())
    act(() => modeStore.setState({ mode: 'edit' }))
  })

  it('outlines a bare frame on its box in Play', () => {
    act(() => modeStore.setState({ mode: 'play' }))

    const { root } = hovered(frameOf('a'))

    expect(getComputedStyle(root).outlineStyle).toBe('solid')
  })

  it("rings a device frame's body rather than its box in Play", () => {
    act(() => modeStore.setState({ mode: 'play' }))

    const { root, container } = hovered({ ...frameOf('a'), device: 'phone' })

    expect(getComputedStyle(root).outlineStyle).toBe('none')
    expect(ring(container)).toBeVisible()
  })

  it('drops the ring once the device frame is entered', () => {
    act(() => modeStore.setState({ mode: 'play' }))
    act(() => enterFrame('studio/home/a'))

    const { container } = hovered({ ...frameOf('a'), device: 'phone' })

    expect(ring(container)).toBeNull()
  })

  it('draws no ring in Edit', () => {
    const { container } = hovered({ ...frameOf('a'), device: 'phone' })

    expect(ring(container)).toBeNull()
  })
})
