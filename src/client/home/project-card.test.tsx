import '../styles.css'

import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { projectStore } from '@/client/projects/actions'
import type { ProjectRecord } from '@/shared/records/list'
import { keyboardFocus } from '@/test/focus-ring'
import { contrastHovered } from '@/test/hover-contrast'
import { pointerOff, pointerOver } from '@/test/real-pointer'

import type { HomeLayout } from './layout'
import { Projects } from './projects'

function project(name: string, group: string | null = null): ProjectRecord {
  return {
    name,
    path: `/board/${name}`,
    modifiedAt: '2026-10-15T09:00:00.000Z',
    title: null,
    createdAt: '2026-09-02T10:00:00.000Z',
    group,
    archived: false,
    projectFileError: null,
    transitions: [],
    checksOff: [],
    kits: [],
    pages: [],
  }
}

function renderCards(layout: HomeLayout = 'grid') {
  render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <Projects
        projects={[project('drawings'), project('web', 'Client A')]}
        layout={layout}
        now={Date.parse('2026-10-15T12:00:00.000Z')}
      />
    </Router>,
  )
}

const CLEAR = 'rgba(0, 0, 0, 0)'

afterEach(() => {
  cleanup()
  act(() => projectStore.setState({ focused: null, folder: null }))
})

describe.each([
  ['folder', () => screen.getByRole('button', { name: /^Client A/ })],
  ['project', () => screen.getByRole('link', { name: /^drawings/ })],
])('a %s card border', (_kind, find) => {
  /** The card, held since an open menu hides it from a role query, and a read of its border. */
  function renderCard() {
    renderCards()
    const card = find()
    return { card, border: () => getComputedStyle(card).borderTopColor }
  }

  it('shows at rest', () => {
    const { border } = renderCard()

    expect(border()).not.toBe(CLEAR)
  })

  it('goes clear under the pointer and shows again after it', async () => {
    const { card, border } = renderCard()
    const atRest = border()

    await pointerOver(card)
    const hovered = border()
    await pointerOff(card)

    expect([hovered, border()]).toEqual([CLEAR, atRest])
  })

  it('goes clear under keyboard focus', async () => {
    const { card, border } = renderCard()

    await keyboardFocus(card)

    expect(border()).toBe(CLEAR)
  })

  it('goes clear while its menu is open and shows again once dismissed', async () => {
    const { card, border } = renderCard()
    const atRest = border()

    await userEvent.pointer({ keys: '[MouseRight]', target: card })
    await screen.findByRole('menu')
    const open = border()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    // The closed menu hands the card focus, whose ring clears the border too.
    act(() => card.blur())

    expect([open, border()]).toEqual([CLEAR, atRest])
  })

  it('goes clear while a project is held over it', () => {
    const { card, border } = renderCard()

    // Set by hand, since a native drag needs the real pointer e2e drives.
    card.closest('li')?.setAttribute('data-drop-over', 'true')

    expect(border()).toBe(CLEAR)
  })
})

describe('a hovered list row', () => {
  afterEach(() => document.documentElement.classList.remove('dark'))

  it.each(['light', 'dark'])(
    "reads a project's edited and made times at 4.5:1 or better in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderCards('list')
      const row = within(screen.getByRole('link', { name: /^drawings/ }))

      expect(
        await contrastHovered(row.getByText('3 hours ago')),
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        await contrastHovered(row.getByText('2026-09-02')),
      ).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['light', 'dark'])(
    "reads a folder's edited time at 4.5:1 or better in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderCards('list')
      const row = within(screen.getByRole('button', { name: /^Client A/ }))

      expect(
        await contrastHovered(row.getByText('3 hours ago')),
      ).toBeGreaterThanOrEqual(4.5)
    },
  )
})
