import '../../styles.css'

import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { liveStore } from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import { projectStore } from '@/client/projects/actions'
import type { ProjectRecord } from '@/shared/records/list'

import { Home } from '../home'

function project(
  name: string,
  modifiedAt: string,
  group: string | null = 'Client A',
): ProjectRecord {
  return {
    name,
    path: `/board/${name}`,
    modifiedAt,
    title: null,
    createdAt: null,
    group,
    archived: false,
    projectFileError: null,
    transitions: [],
    checksOff: [],
    kits: [],
    pages: [],
  }
}

/** Newest edit first, so Last edited and Name order the members apart. */
const BOARD = [
  project('web', '2026-10-15T09:00:00.000Z'),
  project('drawings', '2026-10-14T09:00:00.000Z', null),
  project('app', '2026-10-13T09:00:00.000Z'),
  project('email', '2026-10-12T09:00:00.000Z'),
]

function renderHome() {
  const calls = createStructure(async () =>
    Response.json({ ok: true, data: {} }),
  )
  liveStore.setState({
    canWrite: true,
    board: { root: '/board', projects: BOARD },
  })
  render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <Home projects={BOARD} calls={calls} />
    </Router>,
  )
}

async function openPanel() {
  await userEvent.click(screen.getByRole('button', { name: /^Client A/ }))
  const panel = await screen.findByRole('dialog', { name: 'Client A' })
  await Promise.all(panel.getAnimations().map((motion) => motion.finished))
  return panel
}

const memberNames = (panel: HTMLElement) =>
  within(panel)
    .getAllByRole('link')
    .map((link) => link.querySelector('[title]')?.getAttribute('title'))

afterEach(() => {
  cleanup()
  act(() => {
    liveStore.setState({ canWrite: false, board: null })
    projectStore.setState({ focused: null, folder: null, openFolder: null })
  })
  localStorage.removeItem('frameboard.home.sort')
})

describe('FolderPanel sort', () => {
  it("puts home's sort menu in the panel header", async () => {
    renderHome()

    const panel = await openPanel()

    expect(
      within(panel).getByRole('button', { name: 'Sort: Last edited' }),
    ).toBeVisible()
  })

  it('re-sorts the members from the panel', async () => {
    renderHome()
    const panel = await openPanel()

    await userEvent.click(
      within(panel).getByRole('button', { name: 'Sort: Last edited' }),
    )
    await userEvent.click(
      await screen.findByRole('menuitemradio', { name: 'Name' }),
    )

    expect(memberNames(panel)).toEqual(['app', 'email', 'web'])
  })

  it("carries the panel's order to home's own sort menu", async () => {
    renderHome()
    const panel = await openPanel()
    await userEvent.click(
      within(panel).getByRole('button', { name: 'Sort: Last edited' }),
    )
    await userEvent.click(
      await screen.findByRole('menuitemradio', { name: 'Name' }),
    )

    await userEvent.keyboard('{Escape}')

    expect(
      await screen.findByRole('button', { name: 'Sort: Name' }),
    ).toBeVisible()
  })
})
