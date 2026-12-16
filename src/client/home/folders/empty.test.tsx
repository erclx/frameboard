import '../../styles.css'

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

import { Toaster } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { createStructure, type Structure } from '@/client/live/structure'
import { projectStore } from '@/client/projects/actions'
import type { FolderRecord, ProjectRecord } from '@/shared/records/list'

import { Home } from '../home'
import type { HomeLayout } from '../layout'

function project(
  name: string,
  modifiedAt: string,
  group: string | null = null,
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

/** Dev holds nothing, and Personal holds `notes`. */
const FOLDERS: FolderRecord[] = [
  { name: 'Dev', createdAt: '2026-10-14T12:00:00.000Z' },
  { name: 'Personal', createdAt: '2026-09-01T09:00:00.000Z' },
]
const BOARD = [
  project('drawings', '2026-10-15T09:00:00.000Z'),
  project('notes', '2026-10-01T09:00:00.000Z', 'Personal'),
]

/** Answers each write with what `answer` returns, recording what was sent. */
function server(
  answer: () => Response = () => Response.json({ ok: true, data: {} }),
) {
  const sent: { path: string; body: unknown }[] = []
  const calls = createStructure(async (path, init) => {
    sent.push({ path: String(path), body: JSON.parse(String(init?.body)) })
    return answer()
  })
  return { sent, calls }
}

/** Renders the live home over the board, as its store holds it. */
function renderBoard({
  projects = BOARD,
  calls = server().calls,
  layout = 'grid',
}: {
  projects?: ProjectRecord[]
  calls?: Structure
  layout?: HomeLayout
} = {}) {
  localStorage.setItem('frameboard.home.layout', layout)
  const hold = (current: ProjectRecord[]) =>
    liveStore.setState({
      canWrite: true,
      board: { root: '/board', projects: current, folders: FOLDERS },
    })
  hold(projects)
  const { hook } = memoryLocation({ path: '/' })
  const tree = (current: ProjectRecord[]) => (
    <Router hook={hook}>
      <Toaster>
        <Home projects={current} folders={FOLDERS} calls={calls} />
      </Toaster>
    </Router>
  )
  const view = render(tree(projects))
  return {
    /** Delivers the board the server would send after a write. */
    receive(next: ProjectRecord[]) {
      act(() => hold(next))
      view.rerender(tree(next))
    },
  }
}

const folderCard = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) })

afterEach(() => {
  cleanup()
  localStorage.clear()
  liveStore.setState({ canWrite: false, board: null })
  projectStore.setState({
    focused: null,
    folder: null,
    renaming: null,
    renamingFolder: null,
    openFolder: null,
    selected: [],
    selectedFolders: [],
  })
})

describe('an empty folder', () => {
  const openOn = async (name: string) => {
    await userEvent.pointer({
      keys: '[MouseRight]',
      target: folderCard(name),
    })
    return screen.findByRole('menu')
  }

  it('draws a card reading No projects where its time puts it', () => {
    renderBoard()

    expect(folderCard('Dev')).toHaveTextContent('DevNo projects')
    expect(
      [
        ...document.querySelectorAll<HTMLElement>('main [data-project-link]'),
      ].map((card) => card.dataset.project ?? card.dataset.folder),
    ).toEqual(['drawings', 'dev', 'personal'])
  })

  it('draws a board holding folders and no project, rather than the empty home', () => {
    renderBoard({ projects: [] })

    expect(folderCard('Dev')).toBeVisible()
    expect(screen.queryByText('No projects yet')).toBeNull()
  })

  it('opens on a line pointing at New project, which holds focus', async () => {
    renderBoard()

    await userEvent.click(folderCard('Dev'))
    const panel = await screen.findByRole('dialog', { name: 'Dev' })

    expect(
      within(panel).getByText('No projects in this folder'),
    ).toBeInTheDocument()
    expect(
      within(panel).getByText(
        'Use New project above, or drag a project onto the folder on home.',
      ),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(
        within(panel).getByRole('button', { name: 'New project' }),
      ).toHaveFocus(),
    )
  })

  it('adds a project in it from its panel', async () => {
    const { sent, calls } = server(() =>
      Response.json({
        ok: true,
        data: project('untitled', '2026-10-15T11:59:00.000Z'),
      }),
    )
    renderBoard({ calls })
    await userEvent.click(folderCard('Dev'))
    const panel = await screen.findByRole('dialog', { name: 'Dev' })

    await userEvent.click(
      within(panel).getByRole('button', { name: 'New project' }),
    )

    expect(sent).toEqual([{ path: '/api/project/add', body: { group: 'Dev' } }])
  })

  it('reads as a row counting 0 with nothing to expand in the list', async () => {
    renderBoard({ layout: 'list' })
    const row = folderCard('Dev')

    await userEvent.click(row)

    expect(row).toHaveTextContent('Dev0 projects')
    expect(row).not.toHaveAttribute('aria-expanded')
    expect(screen.queryByRole('list', { name: 'Dev' })).toBeNull()
  })

  it('leaves Ungroup out of its menu and names no projects in Delete', async () => {
    renderBoard()

    const menu = await openOn('Dev')

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Open↵', 'RenameF2', 'Pin', 'Delete folder'])
  })

  it('renames', async () => {
    const { sent, calls } = server()
    renderBoard({ calls })
    act(() => folderCard('Dev').focus())

    await userEvent.keyboard('{F2}Build{Enter}')

    expect(sent).toEqual([
      {
        path: '/api/folder/rename',
        body: { folder: 'Dev', name: 'Build' },
      },
    ])
  })

  it('deletes, with Undo on the toast', async () => {
    const { sent, calls } = server()
    renderBoard({ calls })
    const menu = await openOn('Dev')

    await userEvent.click(
      within(menu).getByRole('menuitem', { name: 'Delete folder' }),
    )

    expect(sent).toEqual([
      { path: '/api/folder/remove', body: { folders: ['Dev'] } },
    ])
    expect(await screen.findByText('Deleted Dev')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible()
  })

  it('deletes a selection of it and a project in one call', async () => {
    const { sent, calls } = server()
    renderBoard({ calls })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Dev' }))
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Select drawings' }),
    )

    const menu = await openOn('Dev')
    await userEvent.click(
      within(menu).getByRole('menuitem', {
        name: 'Delete 1 folder, 1 project',
      }),
    )

    expect(sent).toEqual([
      {
        path: '/api/folder/remove',
        body: { folders: ['Dev'], refs: ['drawings'] },
      },
    ])
    expect(
      await screen.findByText('Deleted Dev and 1 project'),
    ).toBeInTheDocument()
  })

  it('offers a project the folder from Move to folder', async () => {
    const { sent, calls } = server(() => Response.json({ ok: true, data: [] }))
    renderBoard({ calls })
    await userEvent.pointer({
      keys: '[MouseRight]',
      target: screen.getByRole('link', { name: /^drawings/ }),
    })
    const menu = await screen.findByRole('menu')
    await userEvent.click(
      within(menu).getByRole('menuitem', { name: 'Move to folder' }),
    )

    await userEvent.click(await screen.findByRole('menuitem', { name: 'Dev' }))

    expect(sent).toEqual([
      {
        path: '/api/project/group',
        body: { refs: ['drawings'], group: 'Dev' },
      },
    ])
  })

  it('keeps its panel open and the focus inside once its last project leaves', async () => {
    const home = renderBoard()
    await userEvent.click(folderCard('Personal'))
    const panel = await screen.findByRole('dialog', { name: 'Personal' })
    act(() =>
      within(panel)
        .getByRole('link', { name: /^notes/ })
        .focus(),
    )

    home.receive(BOARD.map((record) => ({ ...record, group: null })))

    expect(
      within(panel).getByText('No projects in this folder'),
    ).toBeInTheDocument()
    expect(
      within(panel).getByRole('button', { name: 'New project' }),
    ).toHaveFocus()
  })
})
