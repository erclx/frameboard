import '../../styles.css'

import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { liveStore } from '@/client/live/store'
import { frameOf } from '@/test/board'

import { carriedStore } from '../place/tool'
import { DragPictures } from './drag-picture'

const HERO = frameOf('hero')
const KEY = { frame: HERO.ref, index: 4, hash: 'c'.repeat(64) }

afterEach(() => {
  act(() => {
    carriedStore.setState({ copies: [], landing: false })
    liveStore.setState({ reloads: {} })
  })
})

function draw() {
  const { container } = render(<DragPictures frames={[HERO]} />)
  act(() =>
    carriedStore.setState({
      copies: [{ key: KEY, box: { x: 30, y: 40, width: 50, height: 60 } }],
    }),
  )
  const picture = container.querySelector<HTMLElement>('[data-drag-picture]')
  const image = picture?.querySelector('img')
  if (!picture || !image) throw new Error('no picture')
  return { container, picture, image }
}

describe('DragPictures', () => {
  it('outlines the copy at the box the drag holds it at until its picture loads', () => {
    const { picture, image } = draw()

    expect(picture.style).toMatchObject({
      left: '30px',
      top: '40px',
      width: '50px',
      height: '60px',
    })
    expect(picture.style.outline).not.toBe('')
    expect(image.hidden).toBe(true)
  })

  it('draws the picture alone once it loads', () => {
    const { picture, image } = draw()

    fireEvent.load(image)

    expect(picture.style.outline).toBe('')
    expect(image.hidden).toBe(false)
  })

  it('keeps its picture through the reload the copy brings, asking for no other', () => {
    const { picture, image } = draw()
    fireEvent.load(image)
    const { src } = image

    act(() => liveStore.setState({ reloads: { [HERO.ref]: 1 } }))

    const [now] = picture.querySelectorAll('img')
    expect([now?.src, now?.hidden]).toEqual([src, false])
  })

  it('drops a picture still on its way once the release sends the copy', async () => {
    const { picture, image } = draw()

    act(() => carriedStore.setState({ landing: true }))

    expect(picture.querySelector('img')).toBeNull()
    await waitFor(() => expect(image.hasAttribute('src')).toBe(false))
  })

  it('keeps a loaded picture once the release sends the copy', () => {
    const { picture, image } = draw()
    fireEvent.load(image)

    act(() => carriedStore.setState({ landing: true }))

    expect(picture.querySelector('img')).toBe(image)
  })

  it('draws nothing once the drag lets go', () => {
    const { container } = draw()

    act(() => carriedStore.setState({ copies: [] }))

    expect(container.querySelector('[data-drag-picture]')).toBeNull()
  })
})
