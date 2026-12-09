import '../../styles.css'

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { TooltipProvider } from '@/client/components/ui/tooltip'
import { pageOf } from '@/test/board'

import { PagesList } from './pages-list'

const PAGES = [
  { ...pageOf([], 'home'), index: 0 },
  { ...pageOf([], 'pricing'), index: 1 },
  { ...pageOf([], 'about'), index: 2 },
]

function renderList(current: string) {
  const location = memoryLocation({ path: '/' })
  render(
    <Router hook={location.hook}>
      <TooltipProvider>
        <PagesList pages={PAGES} current={current} />
      </TooltipProvider>
    </Router>,
  )
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)'

describe('the current page', () => {
  it('reads by weight with no resting fill', () => {
    renderList('pricing')

    const row = getComputedStyle(screen.getByRole('link', { name: 'pricing' }))

    expect(row.fontWeight).toBe('600')
    expect(row.backgroundColor).toBe(TRANSPARENT)
  })

  it('leaves every other page at the regular weight', () => {
    renderList('pricing')

    expect(
      getComputedStyle(screen.getByRole('link', { name: 'home' })).fontWeight,
    ).toBe('400')
  })
})

describe('a search match', () => {
  it('is bold and underlined rather than filled', async () => {
    renderList('home')
    await userEvent.click(screen.getByRole('button', { name: 'Search pages' }))

    await userEvent.keyboard('ric')

    const mark = getComputedStyle(
      within(screen.getByRole('navigation', { name: 'Pages' })).getByText(
        'ric',
      ),
    )
    expect(mark.fontWeight).toBe('600')
    expect(mark.textDecorationLine).toBe('underline')
    expect(mark.backgroundColor).toBe(TRANSPARENT)
  })
})
