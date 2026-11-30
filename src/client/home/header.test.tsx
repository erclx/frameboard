import '../styles.css'

import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { liveStore } from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import { projectStore } from '@/client/projects/actions'
import type { ProjectRecord } from '@/shared/records/list'
import { contrastOnPage } from '@/test/contrast'

import { HomeHeader, NewProjectButton } from './header'
import { Home } from './home'

function project(name: string): ProjectRecord {
  return {
    name,
    path: `/board/${name}`,
    modifiedAt: '2026-10-15T09:00:00.000Z',
    title: null,
    createdAt: null,
    group: null,
    archived: false,
    projectFileError: null,
    transitions: [],
    checksOff: [],
    kits: [],
    pages: [],
  }
}

/** Renders the live home over two projects, so the header carries its actions. */
function renderHome({ canWrite = true }: { canWrite?: boolean } = {}) {
  const projects = [project('drawings'), project('showcase')]
  const calls = createStructure(async () =>
    Response.json({ ok: true, data: [] }),
  )
  liveStore.setState({ canWrite, board: { root: '/board', projects } })
  render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <Home projects={projects} calls={calls} />
    </Router>,
  )
}

async function openNewMenu() {
  await userEvent.click(screen.getByRole('button', { name: 'More to add' }))
  return screen.findByRole('menu')
}

describe('NewProjectButton', () => {
  afterEach(() => {
    cleanup()
    document.documentElement.classList.remove('dark')
  })

  it.each(['light', 'dark'])(
    'reads its label at 4.5:1 or better at rest in %s',
    (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      render(<NewProjectButton action={undefined} />)

      expect(
        contrastOnPage(screen.getByText('New project')),
      ).toBeGreaterThanOrEqual(4.5)
    },
  )
})

describe('HomeHeader', () => {
  afterEach(() => cleanup())

  it('keeps the logo label from selecting, with the arrow cursor', () => {
    render(<HomeHeader hasProjects />)

    const label = screen.getByText('Frameboard')

    expect(getComputedStyle(label).userSelect).toBe('none')
    expect(getComputedStyle(label).cursor).toBe('default')
    expect(label.closest('a')).toBeNull()
  })
})

describe('HomeHeader new menu', () => {
  afterEach(() => {
    cleanup()
    act(() => {
      liveStore.setState({ canWrite: false, board: null })
      projectStore.setState({ creatingFolder: false })
    })
  })

  it('offers New project and New folder from the caret', async () => {
    renderHome()

    const menu = await openNewMenu()

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['New project', 'New folder'])
  })

  it('opens the New folder dialog from its row', async () => {
    renderHome()

    await userEvent.click(
      within(await openNewMenu()).getByRole('menuitem', { name: 'New folder' }),
    )

    expect(
      await screen.findByRole('dialog', { name: 'New folder' }),
    ).toBeInTheDocument()
  })

  it('disables New folder on a tab that may not write', async () => {
    renderHome({ canWrite: false })

    const menu = await openNewMenu()

    expect(
      within(menu).getByRole('menuitem', { name: 'New folder' }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('keeps the caret off the empty home', () => {
    liveStore.setState({
      canWrite: true,
      board: { root: '/board', projects: [] },
    })
    render(
      <Router hook={memoryLocation({ path: '/' }).hook}>
        <Home projects={[]} />
      </Router>,
    )

    expect(screen.queryByRole('button', { name: 'More to add' })).toBeNull()
  })
})
