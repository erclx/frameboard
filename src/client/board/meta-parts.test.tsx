import '../styles.css'

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MetaParts } from './meta-parts'

describe('MetaParts', () => {
  it('names a heading by its parts in order with a pause between them', () => {
    render(
      <h2>
        <MetaParts parts={['Selection colors', 3]} />
      </h2>,
    )

    expect(
      screen.getByRole('heading', { name: 'Selection colors, 3' }),
    ).toBeVisible()
  })

  it('draws the parts apart', () => {
    render(
      <p>
        <MetaParts parts={['image', '2.4 MB']} />
      </p>,
    )

    const first = screen.getByText('image').getBoundingClientRect()
    const second = screen.getByText('2.4 MB').getBoundingClientRect()
    expect(second.left - first.right).toBeGreaterThan(6)
  })

  it('draws no mark in the gap', () => {
    render(
      <p>
        <MetaParts parts={['image', '2.4 MB']} />
      </p>,
    )

    const gap = screen.getByText('image').nextElementSibling
    expect(gap).toHaveStyle({ color: 'rgba(0, 0, 0, 0)' })
  })

  it('starts a wrapped part at the edge of its line', () => {
    render(
      <p data-testid="line" style={{ width: 70, fontSize: 12 }}>
        <MetaParts parts={['Image', '1024×683']} />
      </p>,
    )

    const line = screen.getByTestId('line').getBoundingClientRect()
    const second = screen.getByText('1024×683').getBoundingClientRect()
    expect(second.top).toBeGreaterThan(line.top + 8)
    expect(second.left).toBeCloseTo(line.left, 0)
  })

  it('draws a lone part with no gap after it', () => {
    render(
      <h2>
        <MetaParts parts={['Colors']} />
      </h2>,
    )

    expect(screen.getByRole('heading').textContent).toBe('Colors')
  })

  it('mutes the parts after the first', () => {
    render(
      <h2 className="text-foreground">
        <MetaParts muted parts={['Fonts', '6']} />
      </h2>,
    )

    const label = getComputedStyle(screen.getByText('Fonts')).color
    expect(getComputedStyle(screen.getByText('6')).color).not.toBe(label)
  })
})
