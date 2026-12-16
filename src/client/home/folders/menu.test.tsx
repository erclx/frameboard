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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { Toaster } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import { projectStore } from '@/client/projects/actions'
import type { ProjectRecord } from '@/shared/records/list'
import { keyboardFocus } from '@/test/focus-ring'
import { pointerOff, pointerOver, realClick } from '@/test/real-pointer'

import { Home } from '../home'
import { dropPin, folderPin, pinnedProjects } from '../pins'
import { SECOND_CLICK_MS } from './title-click'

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
  project('web', 'Client A'),
  project('app', 'Client A'),
]

/** Renders the live home over `BOARD`, recording each write it sends. */
function renderHome({
  layout = 'grid',
  canWrite = true,
  board = BOARD,
}: {
  layout?: 'grid' | 'list'
  canWrite?: boolean
  board?: ProjectRecord[]
} = {}) {
  const sent: { path: string; body: unknown }[] = []
  const calls = createStructure(async (path, init) => {
    sent.push({ path: String(path), body: JSON.parse(String(init?.body)) })
    return Response.json({ ok: true, data: {} })
  })
  localStorage.setItem('frameboard.home.layout', layout)
  liveStore.setState({ canWrite, board: { root: '/board', projects: board } })
  render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <Toaster>
        <Home projects={board} calls={calls} />
      </Toaster>
    </Router>,
  )
  return sent
}

const folder = () => screen.getByRole('button', { name: /^Client A/ })

async function openMenu() {
  await userEvent.pointer({ keys: '[MouseRight]', target: folder() })
  return screen.findByRole('menu')
}

const item = (menu: HTMLElement, name: string) =>
  within(menu).getByRole('menuitem', { name })

/** The open folder panel once its zoom in has finished, so its boxes read at rest. */
async function openPanel() {
  const panel = await screen.findByRole('dialog', { name: 'Client A' })
  await Promise.all(panel.getAnimations().map((motion) => motion.finished))
  return panel
}

const firstCard = (panel: HTMLElement) =>
  within(panel).getByRole('link', { name: /^app/ })

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  act(() => {
    liveStore.setState({ canWrite: false, board: null })
    projectStore.setState({
      focused: null,
      folder: null,
      renaming: null,
      renamingFolder: null,
      openFolder: null,
      pendingRename: null,
      focusTarget: null,
    })
    dropPin(folderPin('client a'))
    dropPin(folderPin('client b'))
  })
  localStorage.removeItem('frameboard.home.layout')
})

describe('FolderMenu', () => {
  it('offers Open, Rename, Ungroup, Pin, and Delete on a right click', async () => {
    renderHome()

    const menu = await openMenu()

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((entry) => entry.textContent),
    ).toEqual([
      'Open↵',
      'RenameF2',
      'Ungroup',
      'Pin',
      'Delete folder and its projects',
    ])
  })

  it('deletes the folder with its projects in one call, naming it in the toast', async () => {
    const sent = renderHome()

    await userEvent.click(
      item(await openMenu(), 'Delete folder and its projects'),
    )

    expect(sent).toEqual([
      {
        path: '/api/folder/remove',
        body: { folders: ['Client A'], refs: ['web', 'app'] },
      },
    ])
    act(() => liveStore.setState({ history: { undo: 1, redo: 0 } }))
    expect(await screen.findByText('Deleted Client A')).toBeInTheDocument()
  })

  it('leaves an archived project filed in the folder out of its Delete', async () => {
    const sent = renderHome({
      board: [...BOARD, { ...project('old', 'Client A'), archived: true }],
    })

    await userEvent.click(
      item(await openMenu(), 'Delete folder and its projects'),
    )

    expect(sent).toEqual([
      {
        path: '/api/folder/remove',
        body: { folders: ['Client A'], refs: ['web', 'app'] },
      },
    ])
  })

  it('leaves Delete off a tab that cannot write', async () => {
    renderHome({ canWrite: false })

    expect(
      item(await openMenu(), 'Delete folder and its projects'),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('opens the folder panel from Open', async () => {
    renderHome()

    await userEvent.click(item(await openMenu(), 'Open'))

    expect(
      await screen.findByRole('dialog', { name: 'Client A' }),
    ).toBeInTheDocument()
  })

  it('leaves the open folder grid room past a card ring on every side', async () => {
    renderHome()
    await userEvent.click(item(await openMenu(), 'Open'))
    const panel = await openPanel()
    const clip = within(panel).getByRole('list').getBoundingClientRect()

    const card = firstCard(panel).getBoundingClientRect()

    const room = Math.min(
      card.top - clip.top,
      clip.right - card.right,
      clip.bottom - card.bottom,
      card.left - clip.left,
    )
    // The 2 px ring plus a pixel, since the centered dialog can land on a half pixel.
    expect(room).toBeGreaterThanOrEqual(3)
  })

  it('insets the open folder cards as far from the scrollbar gutter as from the left border', async () => {
    renderHome()
    await userEvent.click(item(await openMenu(), 'Open'))
    const panel = await openPanel()
    const list = within(panel).getByRole('list')
    const border = panel.getBoundingClientRect().left + panel.clientLeft
    const gutter =
      list.getBoundingClientRect().left + list.clientLeft + list.clientWidth

    const cards = within(panel).getAllByRole('link')
    const first = cards[0]?.getBoundingClientRect()
    const last = cards.at(-1)?.getBoundingClientRect()

    expect(first && last && gutter - last.right).toBeCloseTo(
      first ? first.left - border : Number.NaN,
    )
  })

  it('fades the card ⋯ once a pointer closes its menu off the card', async () => {
    renderHome()
    const more = screen.getByRole('button', {
      name: 'Folder actions for Client A',
    })
    await realClick(more)
    await screen.findByRole('menu')

    await realClick(screen.getByRole('heading', { name: 'Projects' }))

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(getComputedStyle(more).opacity).toBe('0')
  })

  it('opens the same menu from the card ⋯', async () => {
    renderHome()

    await userEvent.click(
      screen.getByRole('button', { name: 'Folder actions for Client A' }),
    )

    expect(
      item(await screen.findByRole('menu'), 'Ungroup'),
    ).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('takes the folder away and deletes nothing from Ungroup', async () => {
    const sent = renderHome()

    await userEvent.click(item(await openMenu(), 'Ungroup'))

    expect(sent).toEqual([
      { path: '/api/folder/remove', body: { folders: ['Client A'] } },
    ])
  })

  it('pins the folder above the rest, marked, and offers Unpin', async () => {
    renderHome()

    await userEvent.click(item(await openMenu(), 'Pin'))

    const [first] = screen.getAllByRole('listitem')
    expect(first).toContainElement(folder())
    expect(
      within(folder()).getByRole('img', { name: 'Pinned' }),
    ).toBeInTheDocument()
    expect(item(await openMenu(), 'Unpin')).toBeInTheDocument()
  })

  it('opens the menu on a row in the list', async () => {
    renderHome({ layout: 'list' })

    await userEvent.click(item(await openMenu(), 'Open'))

    expect(folder()).toHaveAttribute('aria-expanded', 'true')
  })

  it('leaves Open off an expanded row, so a later grid opens no panel unasked', async () => {
    renderHome({ layout: 'list' })
    await userEvent.click(item(await openMenu(), 'Open'))

    const menu = await openMenu()

    expect(within(menu).queryByRole('menuitem', { name: 'Open' })).toBeNull()
    expect(projectStore.getState().openFolder).toBeNull()
  })

  describe('a card whose tab rings', () => {
    const more = () =>
      screen.getByRole('button', { name: 'Folder actions for Client A' })

    /** Whether a card draws its ring with its border clear, as its tab draws its own. */
    const ringed = (card: HTMLElement, rest: string) => {
      const { boxShadow, borderTopColor } = getComputedStyle(card)
      return boxShadow !== rest && borderTopColor === 'rgba(0, 0, 0, 0)'
    }

    it('rings while the pointer is on its ⋯', async () => {
      renderHome()
      const card = folder()
      const rest = getComputedStyle(card).boxShadow

      await pointerOver(more())
      const hovered = ringed(card, rest)
      await pointerOff(more())

      expect(hovered).toBe(true)
    })

    it('rings while its ⋯ holds keyboard focus', async () => {
      renderHome()
      const card = folder()
      const rest = getComputedStyle(card).boxShadow

      await keyboardFocus(more())

      expect(ringed(card, rest)).toBe(true)
    })

    it('rings while its ⋯ menu is open', async () => {
      renderHome()
      const card = folder()
      const rest = getComputedStyle(card).boxShadow

      await userEvent.click(more())
      await screen.findByRole('menu')

      expect(ringed(card, rest)).toBe(true)
    })

    it('rings while it is renamed in place', async () => {
      renderHome()
      const rest = getComputedStyle(folder()).boxShadow

      act(() => folder().focus())
      await userEvent.keyboard('{F2}')
      const field = await screen.findByRole('textbox', {
        name: 'Rename folder Client A',
      })

      // The card is no button while it holds the field.
      const card = field.closest<HTMLElement>('.bg-card')
      expect(card && ringed(card, rest)).toBe(true)
    })
  })

  describe('New project', () => {
    const addCalls = (sent: { path: string; body: unknown }[]) =>
      sent.filter((call) => call.path === '/api/project/add')

    it('adds a project filed in the folder from the open folder header', async () => {
      const sent = renderHome()
      await userEvent.click(item(await openMenu(), 'Open'))
      const panel = await screen.findByRole('dialog', { name: 'Client A' })

      await userEvent.click(
        within(panel).getByRole('button', { name: 'New project' }),
      )

      await waitFor(() =>
        expect(addCalls(sent)).toEqual([
          { path: '/api/project/add', body: { group: 'Client A' } },
        ]),
      )
    })

    it('is off in the header on a read-only tab', async () => {
      renderHome({ canWrite: false })
      await userEvent.click(item(await openMenu(), 'Open'))
      const panel = await screen.findByRole('dialog', { name: 'Client A' })

      expect(
        within(panel).getByRole('button', { name: 'New project' }),
      ).toBeDisabled()
    })

    it('adds from a list row menu into that folder', async () => {
      const sent = renderHome({ layout: 'list' })

      await userEvent.click(item(await openMenu(), 'New project'))

      await waitFor(() =>
        expect(addCalls(sent)).toEqual([
          { path: '/api/project/add', body: { group: 'Client A' } },
        ]),
      )
    })
  })

  describe('on a read-only tab', () => {
    it('opens with its writes off and Pin still on', async () => {
      renderHome({ canWrite: false })

      const menu = await openMenu()

      expect(item(menu, 'Rename')).toHaveAttribute('aria-disabled', 'true')
      expect(item(menu, 'Ungroup')).toHaveAttribute('aria-disabled', 'true')
      expect(item(menu, 'Pin')).not.toHaveAttribute('aria-disabled', 'true')
    })

    it('opens the folder rather than renaming on a double click', async () => {
      renderHome({ canWrite: false })

      await userEvent.dblClick(within(folder()).getByText('Client A'))

      expect(screen.queryByRole('textbox')).toBeNull()
      expect(await screen.findByRole('dialog')).toBeInTheDocument()
    })
  })
})

describe('renaming in place', () => {
  it('renames from a double click on the card title without opening it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderHome()

    await userEvent.dblClick(within(folder()).getByText('Client A'))
    act(() => vi.advanceTimersByTime(SECOND_CLICK_MS))

    expect(
      screen.getByRole('textbox', { name: 'Rename folder Client A' }),
    ).toHaveFocus()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the folder from one click on its title', async () => {
    renderHome()

    await userEvent.click(within(folder()).getByText('Client A'))

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('renames from a double click on the open folder title', async () => {
    const sent = renderHome()
    await userEvent.click(folder())
    const panel = await screen.findByRole('dialog')

    await userEvent.dblClick(within(panel).getByText('Client A'))
    await userEvent.keyboard('Client B{Enter}')

    expect(sent).toEqual([
      {
        path: '/api/folder/rename',
        body: { folder: 'Client A', name: 'Client B' },
      },
    ])
  })

  describe('the pen in the open folder', () => {
    it('opens the rename field from one click', async () => {
      renderHome()
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')

      await userEvent.click(
        within(panel).getByRole('button', { name: 'Rename folder' }),
      )

      expect(
        screen.getByRole('textbox', { name: 'Rename folder Client A' }),
      ).toHaveFocus()
    })

    it('closes the field on a click in the header beside it, keeping the name', async () => {
      renderHome()
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')
      await userEvent.click(
        within(panel).getByRole('button', { name: 'Rename folder' }),
      )
      const title = document.getElementById(
        panel.getAttribute('aria-labelledby') ?? '',
      ) as HTMLElement

      await realClick(title)
      await pointerOff(title)

      expect(screen.queryByRole('textbox')).toBeNull()
      expect(panel).toHaveAccessibleName('Client A')
    })

    it('leaves the header while the field is open', async () => {
      renderHome()
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')

      await userEvent.click(
        within(panel).getByRole('button', { name: 'Rename folder' }),
      )

      expect(
        within(panel).queryByRole('button', { name: 'Rename folder' }),
      ).toBeNull()
    })

    it('comes back once Esc cancels the rename', async () => {
      renderHome()
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')
      await userEvent.click(
        within(panel).getByRole('button', { name: 'Rename folder' }),
      )

      await userEvent.keyboard('{Escape}')

      expect(
        within(panel).getByRole('button', { name: 'Rename folder' }),
      ).toBeInTheDocument()
      expect(screen.getByRole('dialog')).toBe(panel)
    })

    it('keeps the pen out of the panel name', async () => {
      renderHome()
      await userEvent.click(folder())

      const panel = await screen.findByRole('dialog')

      expect(
        within(panel).getByRole('button', { name: 'Rename folder' }),
      ).toBeInTheDocument()
      expect(panel).toHaveAccessibleName('Client A')
    })

    it('keeps the pen hidden when a pointer opens the folder away from its header', async () => {
      renderHome()

      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')

      const pen = within(panel).getByRole('button', { name: 'Rename folder' })
      expect(getComputedStyle(pen).opacity).toBe('0')
    })

    it('shows the pen while the keyboard focuses it', async () => {
      renderHome()
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')
      const pen = within(panel).getByRole('button', { name: 'Rename folder' })

      await keyboardFocus(pen)

      expect(getComputedStyle(pen).opacity).toBe('1')
    })

    it('lays the Deleted toast over the open folder, so its Undo takes a click', async () => {
      renderHome()
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')
      act(() => within(panel).getByRole('link', { name: /^web/ }).focus())

      await userEvent.keyboard('{Backspace}')
      const undo = await screen.findByRole('button', { name: 'Undo' })

      await waitFor(() => {
        const box = undo.getBoundingClientRect()
        expect(
          document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          ),
        ).toBe(undo)
      })
    })

    it('shows no pen in a tab that cannot write', async () => {
      renderHome({ canWrite: false })
      await userEvent.click(folder())
      const panel = await screen.findByRole('dialog')

      expect(
        within(panel).queryByRole('button', { name: 'Rename folder' }),
      ).toBeNull()
    })
  })

  it('renames from a double click on a row title, leaving it closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderHome({ layout: 'list' })

    await userEvent.dblClick(within(folder()).getByText('Client A'))
    act(() => vi.advanceTimersByTime(SECOND_CLICK_MS))

    expect(
      screen.getByRole('textbox', { name: 'Rename folder Client A' }),
    ).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Client A' })).toBeNull()
  })

  it('carries a pin to the folder under its new name', async () => {
    renderHome()
    await userEvent.click(item(await openMenu(), 'Pin'))

    await userEvent.dblClick(within(folder()).getByText('Client A'))
    await userEvent.keyboard('{Control>}a{/Control}Client B{Enter}')

    await waitFor(() =>
      expect(pinnedProjects().has(folderPin('client b'))).toBe(true),
    )
    expect(pinnedProjects().has(folderPin('client a'))).toBe(false)
  })

  it('keeps the field open with its refusal on a name another folder holds', async () => {
    const sent = renderHome()
    liveStore.setState({
      board: {
        root: '/board',
        projects: [...BOARD, project('notes', 'Personal')],
      },
    })
    await userEvent.dblClick(within(folder()).getByText('Client A'))

    await userEvent.keyboard('{Control>}a{/Control}personal{Enter}')

    expect(screen.getByRole('alert')).toHaveTextContent(
      'A folder named Personal already exists.',
    )
    expect(sent).toEqual([])
  })
})
