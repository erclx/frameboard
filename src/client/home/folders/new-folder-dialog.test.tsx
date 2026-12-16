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

import { findAction, isEnabled } from '@/client/actions/registry'
import { Toaster } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import { projectStore } from '@/client/projects/actions'
import type { FolderRecord, ProjectRecord } from '@/shared/records/list'

import { Home } from '../home'

function project(name: string, group: string | null = null): ProjectRecord {
  return {
    name,
    path: `/board/${name}`,
    modifiedAt: '2026-10-15T09:00:00.000Z',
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

const BOARD = [
  project('drawings'),
  project('showcase'),
  project('web', 'Client A'),
]

/** Renders the live home over `BOARD`, recording each write it sends. */
function renderHome({
  canWrite = true,
  folders,
}: { canWrite?: boolean; folders?: FolderRecord[] } = {}) {
  const sent: { path: string; body: unknown }[] = []
  const calls = createStructure(async (path, init) => {
    sent.push({ path: String(path), body: JSON.parse(String(init?.body)) })
    return Response.json({ ok: true, data: [] })
  })
  liveStore.setState({
    canWrite,
    board: { root: '/board', projects: BOARD, folders },
  })
  render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <Toaster>
        <Home projects={BOARD} folders={folders} calls={calls} />
      </Toaster>
    </Router>,
  )
  return sent
}

async function openDialog() {
  act(() => findAction('folder.create')?.run())
  return screen.findByRole('dialog', { name: 'New folder' })
}

async function nameFolder(dialog: HTMLElement, name: string) {
  const field = within(dialog).getByRole('textbox', { name: 'Name' })
  await userEvent.clear(field)
  await userEvent.type(field, name)
}

const create = (dialog: HTMLElement) =>
  userEvent.click(within(dialog).getByRole('button', { name: 'Create folder' }))

afterEach(() => {
  cleanup()
  act(() => {
    liveStore.setState({ canWrite: false, board: null })
    projectStore.setState({
      focused: null,
      folder: null,
      creatingFolder: false,
    })
  })
})

describe('NewFolderDialog', () => {
  it('files the picked projects under the typed name', async () => {
    const sent = renderHome()
    const dialog = await openDialog()

    await nameFolder(dialog, 'Client B')
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'drawings' }),
    )
    await create(dialog)

    expect(sent).toEqual([
      {
        path: '/api/folder/add',
        body: { name: 'Client B', refs: ['drawings'] },
      },
    ])
  })

  it('closes once the folder is filed', async () => {
    renderHome()
    const dialog = await openDialog()

    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'showcase' }),
    )
    await create(dialog)

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'New folder' })).toBeNull(),
    )
  })

  it('refuses a name another folder holds in a different case', async () => {
    const sent = renderHome()
    const dialog = await openDialog()

    await nameFolder(dialog, 'client a')
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'drawings' }),
    )
    await create(dialog)

    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'A folder named Client A already exists.',
    )
    expect(sent).toEqual([])
  })

  it('creates an empty folder with no project picked', async () => {
    const sent = renderHome()
    const dialog = await openDialog()
    await nameFolder(dialog, 'Dev')

    await create(dialog)

    expect(sent).toEqual([{ path: '/api/folder/add', body: { name: 'Dev' } }])
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
  })

  it('reads the project list as optional', async () => {
    renderHome()
    const dialog = await openDialog()

    expect(
      within(dialog).getByRole('group', { name: 'Add projects (optional)' }),
    ).toBeInTheDocument()
  })

  it('refuses the name of an empty folder', async () => {
    const sent = renderHome({ folders: [{ name: 'Dev', createdAt: null }] })
    const dialog = await openDialog()
    await nameFolder(dialog, 'dev')

    await create(dialog)

    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'A folder named Dev already exists.',
    )
    expect(sent).toEqual([])
  })

  it('refuses an empty name', async () => {
    const sent = renderHome()
    const dialog = await openDialog()

    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Name' }))
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'drawings' }),
    )
    await create(dialog)

    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Name the folder.',
    )
    expect(sent).toEqual([])
  })

  it('opens at the optical center, since its height holds still', async () => {
    renderHome()
    const dialog = await openDialog()
    await Promise.all(dialog.getAnimations().map((motion) => motion.finished))

    const box = dialog.getBoundingClientRect()

    expect(box.top).toBeCloseTo((window.innerHeight - box.height) * 0.45, 0)
  })

  it('holds still when an error line appears', async () => {
    renderHome()
    const dialog = await openDialog()
    await Promise.all(dialog.getAnimations().map((motion) => motion.finished))
    const before = dialog.getBoundingClientRect().top
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Name' }))

    await create(dialog)
    await within(dialog).findByRole('alert')

    expect(dialog.getBoundingClientRect().top).toBe(before)
  })

  it('keeps its footer flush with its bottom edge', async () => {
    renderHome()
    const dialog = await openDialog()
    await Promise.all(dialog.getAnimations().map((motion) => motion.finished))
    const footer = within(dialog)
      .getByRole('button', { name: 'Cancel' })
      .closest('[data-slot="dialog-footer"]')

    const gap =
      dialog.getBoundingClientRect().bottom -
      (footer?.getBoundingClientRect().bottom ?? 0)

    expect(gap).toBeCloseTo(1, 0)
  })

  it('opens on the next free folder name', async () => {
    renderHome()
    const dialog = await openDialog()

    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue(
      'Folder',
    )
  })

  it('stays off on a tab that may not write', () => {
    renderHome({ canWrite: false })

    const action = findAction('folder.create')

    expect(action && isEnabled(action)).toBe(false)
  })
})
