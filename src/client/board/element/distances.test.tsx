import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Distances } from './distances'

/** The px numbers drawn, in the order drawn. */
function tags(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-distance-tag]')].map(
    (tag) => tag.textContent ?? '',
  )
}

describe('Distances', () => {
  const SELECTED = { x: 0, y: 0, width: 100, height: 40 }

  it('measures the gap to a box beside it, at the middle of where they overlap', () => {
    const { container } = render(
      <Distances
        selected={SELECTED}
        hovered={{ x: 130, y: 10, width: 50, height: 20 }}
      />,
    )

    expect(tags(container)).toEqual(['30'])
    const line = container.querySelector<HTMLElement>('[data-distance="x"]')
    expect([line?.style.left, line?.style.top, line?.style.width]).toEqual([
      '100px',
      '20px',
      '30px',
    ])
  })

  it('measures each axis a box sits apart on, to its left and above', () => {
    const { container } = render(
      <Distances
        selected={{ x: 200, y: 100, width: 50, height: 50 }}
        hovered={{ x: 0, y: 0, width: 150, height: 60 }}
      />,
    )

    expect(tags(container)).toEqual(['50', '40'])
  })

  it('measures the inset on each side when the hovered box holds the selected one', () => {
    const { container } = render(
      <Distances
        selected={{ x: 10, y: 20, width: 50, height: 30 }}
        hovered={{ x: 0, y: 0, width: 100, height: 100 }}
      />,
    )

    expect(tags(container)).toEqual(['10', '40', '20', '50'])
  })

  it('measures the inset when the selected box holds the hovered one', () => {
    const { container } = render(
      <Distances
        selected={{ x: 0, y: 0, width: 100, height: 40 }}
        hovered={{ x: 0, y: 8, width: 90, height: 24 }}
      />,
    )

    expect(tags(container)).toEqual(['10', '8', '8'])
  })

  it('measures nothing between boxes that overlap with neither holding the other', () => {
    const { container } = render(
      <Distances
        selected={SELECTED}
        hovered={{ x: 80, y: 20, width: 50, height: 50 }}
      />,
    )

    expect(tags(container)).toEqual([])
  })
})
