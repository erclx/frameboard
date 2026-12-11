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
import { resizeWindow } from '@/test/viewport'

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
  project('zine', '2026-10-11T09:00:00.000Z', 'Client B'),
  project('blog', '2026-10-10T09:00:00.000Z', 'Client B'),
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

async function openPanel(folder = 'Client A') {
  await userEvent.click(
    screen.getByRole('button', { name: new RegExp(`^${folder}`) }),
  )
  const panel = await screen.findByRole('dialog', { name: folder })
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
  localStorage.removeItem('frameboard.home.folderSort')
})

describe('FolderPanel sort', () => {
  it('puts a sort menu in the panel header', async () => {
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

  it("leaves home's own order as it was", async () => {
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
      await screen.findByRole('button', { name: 'Sort: Last edited' }),
    ).toBeVisible()
  })

  it("keeps each folder's order apart", async () => {
    renderHome()
    const first = await openPanel()
    await userEvent.click(
      within(first).getByRole('button', { name: 'Sort: Last edited' }),
    )
    await userEvent.click(
      await screen.findByRole('menuitemradio', { name: 'Name' }),
    )
    await userEvent.keyboard('{Escape}')

    const second = await openPanel('Client B')

    expect(memberNames(second)).toEqual(['zine', 'blog'])
  })

  it('opens a folder on the order it was last given', async () => {
    renderHome()
    const panel = await openPanel()
    await userEvent.click(
      within(panel).getByRole('button', { name: 'Sort: Last edited' }),
    )
    await userEvent.click(
      await screen.findByRole('menuitemradio', { name: 'Name' }),
    )
    await userEvent.keyboard('{Escape}')

    const again = await openPanel()

    expect(memberNames(again)).toEqual(['app', 'email', 'web'])
  })
})

describe('FolderPanel keys', () => {
  const focusedName = () =>
    document.activeElement?.querySelector('[title]')?.getAttribute('title')

  it('opens with focus on the first card', async () => {
    renderHome()

    await openPanel()

    expect(focusedName()).toBe('web')
  })

  it('moves focus across the cards with ArrowRight and l', async () => {
    renderHome()
    await openPanel()

    await userEvent.keyboard('{ArrowRight}')
    expect(focusedName()).toBe('app')

    await userEvent.keyboard('l')
    expect(focusedName()).toBe('email')
  })
})

describe('FolderPanel width', () => {
  /** A folder named Wide holding `count` projects, beside the board's own. */
  function renderFolderOf(count: number) {
    const members = Array.from({ length: count }, (_, index) =>
      project(`wide-${index + 1}`, '2026-10-09T09:00:00.000Z', 'Wide'),
    )
    const projects = [...BOARD, ...members]
    const calls = createStructure(async () =>
      Response.json({ ok: true, data: {} }),
    )
    liveStore.setState({ canWrite: true, board: { root: '/board', projects } })
    render(
      <Router hook={memoryLocation({ path: '/' }).hook}>
        <Home projects={projects} calls={calls} />
      </Router>,
    )
  }

  const width = (panel: HTMLElement) => panel.getBoundingClientRect().width
  const rows = (panel: HTMLElement) =>
    new Set(
      within(panel)
        .getAllByRole('listitem')
        .map((card) => card.getBoundingClientRect().top),
    ).size

  afterEach(async () => {
    await resizeWindow(1280, 800)
  })

  it('widens to 1180 px at 1280, showing nine projects with no scroll', async () => {
    renderFolderOf(9)

    const panel = await openPanel('Wide')
    const grid = within(panel).getByRole('list')

    expect(width(panel)).toBe(1180)
    expect(grid.scrollHeight).toBeLessThanOrEqual(grid.clientHeight)
  })

  it('follows a narrower window, 48 px in from each side', async () => {
    await resizeWindow(1000, 800)
    renderFolderOf(9)

    const panel = await openPanel('Wide')

    expect(width(panel)).toBe(904)
  })

  it('stays at 560 px for a folder of two rather than stretching', async () => {
    renderFolderOf(2)

    const panel = await openPanel('Wide')

    expect(width(panel)).toBe(560)
  })

  it('sizes a folder of four to its cards in one row', async () => {
    renderFolderOf(4)

    const panel = await openPanel('Wide')

    expect(width(panel)).toBeLessThan(1180)
    expect(rows(panel)).toBe(1)
  })
})
