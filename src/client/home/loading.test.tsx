import '../styles.css'

import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { TooltipProvider } from '@/client/components/ui/tooltip'

import { HomeLoading, type HomeLoadingProps } from './loading'
import { noteArrival } from './rail/expect'

function renderLoading(props: HomeLoadingProps = {}) {
  const { container } = render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <TooltipProvider>
        <HomeLoading {...props} />
      </TooltipProvider>
    </Router>,
  )
  return container.querySelectorAll<HTMLElement>('[data-placeholder]')
}

// A home rendered by an earlier file on this browser worker leaves its count behind.
beforeEach(() => {
  localStorage.clear()
  noteArrival('')
})

afterEach(() => {
  localStorage.clear()
  noteArrival('')
})

describe('HomeLoading', () => {
  it('draws four placeholders on a first visit', () => {
    expect(renderLoading()).toHaveLength(4)
  })

  it('draws as many placeholders as the last visit drew', () => {
    localStorage.setItem('frameboard.home.count', '6')

    expect(renderLoading()).toHaveLength(6)
  })

  it('caps the placeholders on a large board', () => {
    localStorage.setItem('frameboard.home.count', '40')

    expect(renderLoading()).toHaveLength(12)
  })

  it('draws the list layout at the remembered count too', () => {
    localStorage.setItem('frameboard.home.layout', 'list')
    localStorage.setItem('frameboard.home.count', '2')

    expect(renderLoading()).toHaveLength(2)
  })

  it("pulses each placeholder's blocks with the frame's loading motion", () => {
    const [first] = renderLoading()
    const blocks = first?.querySelectorAll('[data-slot="skeleton"]') ?? []

    expect(blocks.length).toBeGreaterThan(0)
    for (const block of blocks) {
      expect(getComputedStyle(block).animationName).toBe('frame-loading')
    }
  })
  it('draws the rail and the open board header on a switch landing', () => {
    noteArrival('?landing=home')

    renderLoading()

    expect(document.querySelector('nav[aria-label="Boards"]')).not.toBeNull()
    expect(document.querySelector('header')?.textContent).not.toContain(
      'Frameboard',
    )
  })

  it('draws no rail in a tab no switch landed and no write was remembered for', () => {
    renderLoading()

    expect(document.querySelector('nav[aria-label="Boards"]')).toBeNull()
  })
})

describe('HomeLoading handed its reads', () => {
  it('draws the count and layout it is handed over the stored ones', () => {
    localStorage.setItem('frameboard.home.layout', 'list')
    localStorage.setItem('frameboard.home.count', '6')

    const placeholders = renderLoading({ layout: 'grid', count: 2 })

    expect(placeholders).toHaveLength(2)
    expect(screen.queryByText('Name', { exact: true })).toBeNull()
  })

  it('draws the rail it is handed over the guess', () => {
    renderLoading({ rail: true })

    expect(document.querySelector('nav[aria-label="Boards"]')).not.toBeNull()
  })

  it('names the order it is handed over the stored one', () => {
    localStorage.setItem('frameboard.home.sort', 'name')

    renderLoading({ order: { by: 'created', direction: 'desc' } })

    expect(screen.getByRole('button', { name: /^Sort:/ })).toHaveTextContent(
      'Sort: Created',
    )
  })
})
