import '../../styles.css'

import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { frameOf } from '@/test/board'

import { carriedStore } from '../place/tool'
import { DragPictures } from './drag-picture'

const HERO = frameOf('hero')
const KEY = { frame: HERO.ref, index: 4, hash: 'c'.repeat(64) }

afterEach(() => {
  act(() => carriedStore.setState({ copies: [] }))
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

  it('draws nothing once the drag lets go', () => {
    const { container } = draw()

    act(() => carriedStore.setState({ copies: [] }))

    expect(container.querySelector('[data-drag-picture]')).toBeNull()
  })
})
