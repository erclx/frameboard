import '../../styles.css'

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { toast } from '@/client/components/ui/toast'
import { TooltipProvider } from '@/client/components/ui/tooltip'
import { liveStore } from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import {
  type BrowsedPath,
  createServers,
  type RecentBoard,
} from '@/client/servers/servers'
import type { ProjectRecord } from '@/shared/records/list'
import { BOARDS_PARAM, CARRIED_CHOICES } from '@/shared/switch-carry'
import { contrastOnPage } from '@/test/contrast'
import { contrastHovered } from '@/test/hover-contrast'

import { Home } from '../home'
import { RAIL_KEY, railStore } from './collapse'
import { initialsOf } from './initials'
import { BoardRail } from './rail'
import { boardRename, railSelection, recentStore } from './recent'

const SELF: RecentBoard = {
  root: '/home/ada/Documents/Frameboard',
  name: 'Frameboard',
  folder: '~/Documents/Frameboard',
  running: true,
  self: true,
  missing: false,
}
const CLIENT: RecentBoard = {
  root: '/home/ada/repos/client-site/.frameboard',
  name: 'client-site',
  folder: '~/repos/client-site',
  running: true,
  self: false,
  missing: false,
}
const PORTFOLIO: RecentBoard = {
  root: '/home/ada/Dropbox/Portfolio',
  name: 'Portfolio',
  folder: '~/Dropbox/Portfolio',
  running: false,
  self: false,
  missing: false,
}

const SKETCHES: RecentBoard = {
  root: '/home/ada/Desktop/sketches',
  name: 'sketches',
  folder: '~/Desktop/sketches',
  running: false,
  self: false,
  missing: true,
}

const LINK = 'http://127.0.0.1:4174/api/access/redeem?ticket=t1'
const SWITCH = `${LINK}&landing=home&theme=system`

/** Each opened link without what the switch carries beside the theme, which `carry.test.ts` covers. */
function withoutCarry(went: readonly string[]): string[] {
  return went.map((entry) => {
    const [how, url] = entry.split(/ (?=http)/)
    const link = new URL(url ?? '')
    for (const name of [...Object.keys(CARRIED_CHOICES), BOARDS_PARAM])
      link.searchParams.delete(name)
    return `${how} ${link}`
  })
}
/** The kit's tooltip popup. */
const TOOLTIP = '[data-slot="tooltip-content"]'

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

function browsed(overrides: Partial<BrowsedPath>): BrowsedPath {
  return {
    path: '/home/ada',
    parent: '/home',
    home: '/home/ada',
    board: null,
    populated: false,
    folders: [],
    truncated: false,
    ...overrides,
  }
}

/**
 * A stand-in for the board routes: the recent list as given, a start or
 * open answering a link, and a browse answering by path. Records each call.
 */
function boardServer({
  boards,
  folders = {},
  listing,
  renaming,
}: {
  boards: RecentBoard[]
  folders?: Record<string, BrowsedPath>
  /** Answers a rename in place of the stand-in's own titling. */
  renaming?: () => Promise<Response>
  /** Holds each browse answer until it settles. */
  listing?: Promise<void>
}) {
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const went: string[] = []
  let listed = boards
  const send: typeof fetch = async (path, init) => {
    const body = JSON.parse(String(init?.body))
    sent.push({ path: String(path), body })
    switch (String(path)) {
      case '/api/boards/list':
        return Response.json({ ok: true, data: { boards: listed } })
      case '/api/boards/browse': {
        await listing
        const shown = folders[body.path ?? '/home/ada']
        return shown
          ? Response.json({ ok: true, data: shown })
          : Response.json(
              {
                ok: false,
                error: { code: 'board-not-found', message: 'No folder' },
              },
              { status: 404 },
            )
      }
      case '/api/boards/forget':
        listed = listed.filter((board) => board.root !== body.root)
        return Response.json({ ok: true, data: { forgotten: true } })
      case '/api/boards/rename': {
        if (renaming) return renaming()
        const named = (board: RecentBoard) =>
          body.title || (board.folder.split('/').at(-1) ?? '')
        listed = listed.map((board) =>
          board.root === body.root ? { ...board, name: named(board) } : board,
        )
        const name = listed.find((board) => board.root === body.root)?.name
        return Response.json({ ok: true, data: { root: body.root, name } })
      }
      default:
        return Response.json({ ok: true, data: { url: LINK } })
    }
  }
  const calls = createServers(send, {
    here: (url) => went.push(`here ${url}`),
    newTab: (url) => went.push(`new tab ${url}`),
  })
  return { calls, sent, went }
}

function renderHome(
  boards: RecentBoard[],
  folders?: Record<string, BrowsedPath>,
  listing?: Promise<void>,
  renaming?: () => Promise<Response>,
) {
  const server = boardServer({ boards, folders, listing, renaming })
  renderHomeOn(server.calls)
  return server
}

function renderHomeOn(calls: ReturnType<typeof createServers>) {
  const projects = [project('drawings')]
  liveStore.setState({ canWrite: true, board: { root: SELF.root, projects } })
  render(
    <TooltipProvider>
      <Router hook={memoryLocation({ path: '/' }).hook}>
        <Home
          projects={projects}
          calls={createStructure(async () =>
            Response.json({ ok: true, data: [] }),
          )}
          boards={calls}
        />
      </Router>
    </TooltipProvider>,
  )
}

function rail() {
  return screen
    .getAllByRole('navigation', { name: 'Boards' })
    .find((nav) => getComputedStyle(nav).display !== 'none') as HTMLElement
}

describe('board rail', () => {
  beforeEach(() => {
    localStorage.removeItem(RAIL_KEY)
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
  })

  afterEach(() => {
    cleanup()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  it('draws the boards and the collapse it is handed over the stores', () => {
    render(
      <TooltipProvider>
        <BoardRail
          boards={[SELF, CLIENT]}
          collapsed
          calls={boardServer({ boards: [] }).calls}
        />
      </TooltipProvider>,
    )

    expect(
      within(rail()).getByRole('button', { name: /^client-site,/ }),
    ).toHaveTextContent('CS')
  })

  it('reads the list once when the home rail takes over from the loading one', async () => {
    const server = boardServer({ boards: [SELF, CLIENT] })
    const mount = () =>
      render(
        <TooltipProvider>
          <Router hook={memoryLocation({ path: '/' }).hook}>
            <BoardRail calls={server.calls} />
          </Router>
        </TooltipProvider>,
      )
    const loading = mount()
    await waitFor(() => expect(recentStore.getState().boards).toHaveLength(2))

    loading.unmount()
    mount()
    await act(async () => {})

    expect(
      server.sent.filter((each) => each.path === '/api/boards/list'),
    ).toHaveLength(1)
  })

  it('lists every recorded board with the open one marked', async () => {
    renderHome([SELF, CLIENT, PORTFOLIO])

    const open = await within(rail()).findByRole('button', {
      name: 'Frameboard, ~/Documents/Frameboard, open here',
    })

    expect(open).toHaveAttribute('aria-current', 'true')
    expect(
      within(rail()).getByRole('button', {
        name: 'client-site, ~/repos/client-site, running',
      }),
    ).not.toHaveAttribute('aria-current')
    expect(
      within(rail()).getByRole('button', {
        name: 'Portfolio, ~/Dropbox/Portfolio, stopped',
      }),
    ).toBeInTheDocument()
  })

  it("leaves the first row's whole focus ring inside the scroll box", async () => {
    renderHome([SELF, CLIENT])
    const row = await within(rail()).findByRole('button', { name: /open here/ })
    const list = within(rail()).getByRole('list')

    const ring = 3
    expect(
      row.getBoundingClientRect().top - list.getBoundingClientRect().top,
    ).toBeGreaterThanOrEqual(ring)
  })

  it('names the open board in the header once the list answers', async () => {
    renderHome([SELF, CLIENT])

    expect(
      await within(screen.getByRole('banner')).findByText('Frameboard'),
    ).toBeInTheDocument()
  })

  it('stays off a tab that may not write', () => {
    renderHome([SELF])
    act(() => liveStore.setState({ canWrite: false }))

    expect(screen.queryByRole('navigation', { name: 'Boards' })).toBeNull()
  })

  it('says what fills the list while it holds the open board alone', async () => {
    renderHome([SELF])

    expect(
      await within(rail()).findByText(/Boards you open show here/),
    ).toBeInTheDocument()
  })

  it('drops the one-board line once a second board is listed', async () => {
    renderHome([SELF, PORTFOLIO])

    await within(rail()).findByRole('button', { name: /^Portfolio,/ })
    expect(within(rail()).queryByText(/Boards you open show here/)).toBeNull()
  })

  it('starts a stopped board and opens it here', async () => {
    const { sent, went } = renderHome([SELF, PORTFOLIO])

    await userEvent.click(
      await within(rail()).findByRole('button', { name: /^Portfolio,/ }),
    )

    await waitFor(() => expect(withoutCarry(went)).toEqual([`here ${SWITCH}`]))
    expect(sent).toContainEqual({
      path: '/api/boards/start',
      body: { root: PORTFOLIO.root },
    })
  })

  it('reads a starting board by its state before its folder', async () => {
    const server = boardServer({ boards: [SELF, PORTFOLIO] })
    renderHomeOn({
      ...server.calls,
      // Never answered, so the row stays on Starting.
      start: () => new Promise(() => {}),
    })

    await userEvent.click(
      await within(rail()).findByRole('button', { name: /^Portfolio,/ }),
    )

    expect(
      within(rail()).getByRole('button', { name: /^Portfolio,/ }),
    ).toHaveAccessibleName('Portfolio, starting, ~/Dropbox/Portfolio')
  })

  it('opens a board in a new tab on Ctrl and a press', async () => {
    const { went } = renderHome([SELF, CLIENT])
    const user = userEvent.setup()
    const row = await within(rail()).findByRole('button', {
      name: /^client-site,/,
    })

    await user.keyboard('{Control>}')
    await user.click(row)
    await user.keyboard('{/Control}')

    await waitFor(() =>
      expect(withoutCarry(went)).toEqual([`new tab ${SWITCH}`]),
    )
  })

  it('opens a board from the keyboard on Enter', async () => {
    const { went } = renderHome([SELF, CLIENT])
    const row = await within(rail()).findByRole('button', {
      name: /^client-site,/,
    })

    row.focus()
    await userEvent.keyboard('{Enter}')

    await waitFor(() => expect(withoutCarry(went)).toEqual([`here ${SWITCH}`]))
  })

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
  ])(
    'opens a board in a new tab on %s+Enter, which fires no click',
    async (_key, modifier) => {
      const { went } = renderHome([SELF, CLIENT])
      const row = await within(rail()).findByRole('button', {
        name: /^client-site,/,
      })

      fireEvent.keyDown(row, { key: 'Enter', ...modifier })

      await waitFor(() =>
        expect(withoutCarry(went)).toEqual([`new tab ${SWITCH}`]),
      )
    },
  )

  it('opens a board in a new tab on Ctrl+Enter from the strip', async () => {
    railStore.setState({ collapsed: true })
    const { went } = renderHome([SELF, CLIENT])
    const initial = await within(rail()).findByRole('button', {
      name: /^client-site,/,
    })

    fireEvent.keyDown(initial, { key: 'Enter', ctrlKey: true })

    await waitFor(() =>
      expect(withoutCarry(went)).toEqual([`new tab ${SWITCH}`]),
    )
  })

  it("shows a row's full board folder on hover", async () => {
    renderHome([SELF, CLIENT])
    const row = await within(rail()).findByRole('button', {
      name: /^client-site,/,
    })

    await userEvent.hover(row)

    const root = await screen.findByText(CLIENT.root)
    expect(root.closest(TOOLTIP)).not.toBeNull()
  })

  it("shows a row's full board folder on keyboard focus", async () => {
    renderHome([SELF, CLIENT])
    const row = await within(rail()).findByRole('button', {
      name: /^client-site,/,
    })

    act(() => row.focus())

    const root = await screen.findByText(CLIENT.root)
    expect(root.closest(TOOLTIP)).not.toBeNull()
  })

  it('starts nothing on a press of the open board', async () => {
    const { sent } = renderHome([SELF, CLIENT])

    await userEvent.click(
      await within(rail()).findByRole('button', { name: /open here/ }),
    )

    expect(sent.map((call) => call.path)).not.toContain('/api/boards/start')
  })

  it('removes a board from the list through its menu', async () => {
    const { sent } = renderHome([SELF, PORTFOLIO])

    await userEvent.click(
      await within(rail()).findByRole('button', { name: 'More for Portfolio' }),
    )
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Remove from list' }),
    )

    await waitFor(() =>
      expect(
        within(rail()).queryByRole('button', { name: /^Portfolio,/ }),
      ).toBeNull(),
    )
    expect(sent).toContainEqual({
      path: '/api/boards/forget',
      body: { root: PORTFOLIO.root },
    })
  })
})

describe('a board whose folder is gone', () => {
  beforeEach(() => {
    localStorage.removeItem(RAIL_KEY)
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
  })

  afterEach(() => {
    cleanup()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  it('reads as Folder not found and starts nothing on a press', async () => {
    const { sent, went } = renderHome([SELF, SKETCHES])
    const row = await within(rail()).findByRole('button', {
      name: 'sketches, folder not found, ~/Desktop/sketches',
    })

    expect(within(row).getByText('Folder not found')).toBeVisible()
    await userEvent.click(row)

    expect(sent.map((call) => call.path)).not.toContain('/api/boards/start')
    expect(went).toEqual([])
  })

  // axe reads the shown text whole, so two lines with no space between them read as one word.
  it('parts its name from its state with a space', async () => {
    renderHome([SELF, SKETCHES])

    const row = await within(rail()).findByRole('button', {
      name: /^sketches,/,
    })

    expect(row).toHaveTextContent('sketches Folder not found')
  })

  it('offers Remove from list alone in its menu', async () => {
    renderHome([SELF, SKETCHES])

    await userEvent.click(
      await within(rail()).findByRole('button', { name: 'More for sketches' }),
    )

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['Remove from list'])
  })

  it('reads as folder not found in the strip', async () => {
    railStore.setState({ collapsed: true })
    renderHome([SELF, SKETCHES])

    expect(
      await within(rail()).findByRole('button', {
        name: 'sketches, ~/Desktop/sketches, folder not found',
      }),
    ).toBeInTheDocument()
  })
})

describe('the board menu', () => {
  beforeEach(() => {
    localStorage.removeItem(RAIL_KEY)
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  const items = async () =>
    (await screen.findAllByRole('menuitem')).map((item) => item.textContent)

  it('opens on a right-click with Open, Open in new tab, Copy path, and Remove from list', async () => {
    renderHome([SELF, PORTFOLIO])
    const row = await within(rail()).findByRole('button', {
      name: /^Portfolio,/,
    })

    fireEvent.contextMenu(row)

    expect(await items()).toEqual([
      'Open',
      'Open in new tab',
      'RenameF2',
      'Copy path',
      'Remove from list',
    ])
  })

  it('offers Stop on a running board, from the … too', async () => {
    renderHome([SELF, CLIENT])

    await userEvent.click(
      await within(rail()).findByRole('button', {
        name: 'More for client-site',
      }),
    )

    expect(await items()).toEqual([
      'Open',
      'Open in new tab',
      'Stop',
      'RenameF2',
      'Copy path',
      'Remove from list',
    ])
  })

  it('opens on Shift+F10 from a focused row', async () => {
    renderHome([SELF, PORTFOLIO])
    const row = await within(rail()).findByRole('button', {
      name: /^Portfolio,/,
    })

    act(() => row.focus())
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')

    expect(await items()).toContain('Copy path')
  })

  it('opens the board here or in a new tab', async () => {
    const { went } = renderHome([SELF, PORTFOLIO])
    const row = await within(rail()).findByRole('button', {
      name: /^Portfolio,/,
    })

    fireEvent.contextMenu(row)
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Open in new tab' }),
    )

    await waitFor(() =>
      expect(withoutCarry(went)).toEqual([`new tab ${SWITCH}`]),
    )
  })

  it('stops a running board and reads the list again', async () => {
    const { sent } = renderHome([SELF, CLIENT])
    fireEvent.contextMenu(
      await within(rail()).findByRole('button', { name: /^client-site,/ }),
    )

    await userEvent.click(await screen.findByRole('menuitem', { name: 'Stop' }))

    await waitFor(() =>
      expect(sent).toContainEqual({
        path: '/api/servers/stop',
        body: { root: CLIENT.root },
      }),
    )
    await waitFor(() =>
      expect(
        sent.filter((call) => call.path === '/api/boards/list'),
      ).toHaveLength(2),
    )
  })

  it("copies the board's folder path", async () => {
    const user = userEvent.setup()
    renderHome([SELF, PORTFOLIO])
    fireEvent.contextMenu(
      await within(rail()).findByRole('button', { name: /^Portfolio,/ }),
    )

    await user.click(await screen.findByRole('menuitem', { name: 'Copy path' }))

    expect(await navigator.clipboard.readText()).toBe(PORTFOLIO.root)
  })

  it('says so when the clipboard refuses the path', async () => {
    const said = vi.spyOn(toast, 'add')
    renderHome([SELF, PORTFOLIO])
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new Error('denied'),
    )
    fireEvent.contextMenu(
      await within(rail()).findByRole('button', { name: /^Portfolio,/ }),
    )

    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Copy path' }),
    )

    await waitFor(() =>
      expect(said).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Couldn't copy the path",
          type: 'error',
        }),
      ),
    )
  })

  it('opens on a right-click of a strip initial', async () => {
    railStore.setState({ collapsed: true })
    renderHome([SELF, PORTFOLIO])

    fireEvent.contextMenu(
      await within(rail()).findByRole('button', { name: /^Portfolio,/ }),
    )

    expect(await items()).toContain('Remove from list')
  })

  it('opens on Shift+F10 from a focused strip initial', async () => {
    railStore.setState({ collapsed: true })
    renderHome([SELF, PORTFOLIO])
    const initial = await within(rail()).findByRole('button', {
      name: /^Portfolio,/,
    })

    act(() => initial.focus())
    await userEvent.keyboard('{Shift>}{F10}{/Shift}')

    expect(await items()).toContain('Copy path')
  })

  it.each([
    ['a right-click', (row: HTMLElement) => fireEvent.contextMenu(row)],
    [
      'the …',
      () =>
        fireEvent.click(
          within(rail()).getByRole('button', { name: 'More for Frameboard' }),
        ),
    ],
  ])(
    'offers the open board Rename, Open in new tab, and Copy path from %s',
    async (_from, open) => {
      renderHome([SELF, PORTFOLIO])

      open(await within(rail()).findByRole('button', { name: /open here/ }))

      expect(await items()).toEqual([
        'RenameF2',
        'Open in new tab',
        'Copy path',
      ])
    },
  )

  it('opens the open board in a new tab from its menu', async () => {
    const { went } = renderHome([SELF, PORTFOLIO])
    fireEvent.contextMenu(
      await within(rail()).findByRole('button', { name: /open here/ }),
    )

    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Open in new tab' }),
    )

    await waitFor(() =>
      expect(withoutCarry(went)).toEqual([`new tab ${SWITCH}`]),
    )
  })
})

describe('renaming a board', () => {
  beforeEach(() => {
    localStorage.removeItem(RAIL_KEY)
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
    boardRename.setState({ editing: null, writing: null })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  const row = (name: RegExp) => within(rail()).findByRole('button', { name })
  const field = (name: string) =>
    within(rail()).findByRole('textbox', { name: `Rename ${name}` })

  /** Opens the rename field on a row with F2. */
  async function pressF2(name: RegExp) {
    const target = await row(name)
    act(() => target.focus())
    await userEvent.keyboard('{F2}')
  }

  it('edits the name in place on F2, with the folder still shown', async () => {
    renderHome([SELF, PORTFOLIO])

    await pressF2(/open here/)

    expect(await field('Frameboard')).toHaveFocus()
    expect(await field('Frameboard')).toHaveValue('Frameboard')
    expect(
      within(rail()).getByText('~/Documents/Frameboard'),
    ).toBeInTheDocument()
  })

  it('keeps the row its height, with the folder line clear of the field', async () => {
    renderHome([SELF, PORTFOLIO])
    const target = await row(/open here/)
    const rest = target.closest('li')?.getBoundingClientRect().height

    await pressF2(/open here/)

    const input = (await field('Frameboard')).getBoundingClientRect()
    const folder = within(rail()).getByText('~/Documents/Frameboard')
    expect(folder.closest('li')?.getBoundingClientRect().height).toBe(rest)
    expect(folder.getBoundingClientRect().top).toBeGreaterThan(input.bottom)
  })

  it("edits the name in place from the row's menu", async () => {
    renderHome([SELF, PORTFOLIO])
    fireEvent.contextMenu(await row(/^Portfolio,/))

    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Rename' }),
    )

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(await field('Portfolio')).toHaveFocus()
  })

  it('keeps the name on Enter, in the row and the header, and focuses the row', async () => {
    const { sent } = renderHome([SELF, PORTFOLIO])
    await pressF2(/open here/)

    await userEvent.keyboard('Bakery opening{Enter}')

    expect(await row(/^Bakery opening,/)).toHaveFocus()
    expect(
      within(screen.getByRole('banner')).getByText('Bakery opening'),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(sent).toContainEqual({
        path: '/api/boards/rename',
        body: { root: SELF.root, title: 'Bakery opening' },
      }),
    )
  })

  it('shows the new name while the write is out, over a list read meanwhile', async () => {
    let answer: (response: Response) => void = () => {}
    const held = new Promise<Response>((resolve) => {
      answer = resolve
    })
    renderHome([SELF, PORTFOLIO], undefined, undefined, () => held)
    await pressF2(/^Portfolio,/)

    await userEvent.keyboard('Spring work{Enter}')
    fireEvent(window, new Event('focus'))
    await act(async () => {})

    expect(await row(/^Spring work,/)).toBeInTheDocument()
    await act(async () =>
      answer(
        Response.json({
          ok: true,
          data: { root: PORTFOLIO.root, name: 'Spring work' },
        }),
      ),
    )
    expect(await row(/^Spring work,/)).toBeInTheDocument()
  })

  it('writes nothing on Escape and focuses the row', async () => {
    const { sent } = renderHome([SELF, PORTFOLIO])
    await pressF2(/^Portfolio,/)

    await userEvent.keyboard('Spring work{Escape}')

    expect(await row(/^Portfolio,/)).toHaveFocus()
    expect(sent.map((call) => call.path)).not.toContain('/api/boards/rename')
  })

  it("takes a blank name back to the folder's", async () => {
    renderHome([{ ...SELF, name: 'Bakery opening' }, PORTFOLIO])
    await pressF2(/open here/)

    await userEvent.keyboard('{Backspace}   {Enter}')

    expect(await row(/^Frameboard,/)).toHaveFocus()
  })

  it('puts the old name back and says why on a refusal', async () => {
    const said = vi.spyOn(toast, 'add')
    renderHome([SELF, PORTFOLIO], undefined, undefined, async () =>
      Response.json(
        { ok: false, error: { code: 'lock-timeout', message: 'Held.' } },
        { status: 503 },
      ),
    )
    await pressF2(/^Portfolio,/)

    await userEvent.keyboard('Spring work{Enter}')

    expect(await row(/^Portfolio,/)).toBeInTheDocument()
    expect(said).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Couldn't rename Portfolio",
        description: 'Held.',
        type: 'error',
      }),
    )
  })

  it('opens no field on F2 over a board whose folder is gone', async () => {
    renderHome([SELF, SKETCHES])

    await pressF2(/^sketches,/)

    expect(within(rail()).queryByRole('textbox')).toBeNull()
  })

  it.each([
    [
      'its menu',
      async () => {
        fireEvent.contextMenu(await row(/open here/))
        await userEvent.click(
          await screen.findByRole('menuitem', { name: 'Rename' }),
        )
      },
    ],
    ['F2', () => pressF2(/open here/)],
  ])(
    "opens the rail's list on the field from a strip initial by %s",
    async (_how, start) => {
      railStore.setState({ collapsed: true })
      renderHome([SELF, PORTFOLIO])

      await start()

      expect(await field('Frameboard')).toHaveFocus()
      expect(rail().getBoundingClientRect().width).toBe(260)
    },
  )

  it('leaves Rename out of the strip where the window has no room for the list', async () => {
    railStore.setState({ collapsed: true })
    vi.spyOn(window, 'matchMedia').mockReturnValue(
      window.matchMedia('(width < 1px)'),
    )
    renderHome([SELF, PORTFOLIO])

    fireEvent.contextMenu(await row(/open here/))

    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Open in new tab',
      'Copy path',
    ])
  })

  it.each(['light', 'dark'])(
    'reads the folder line under the field at 4.5:1 or better in %s',
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, PORTFOLIO])
      await pressF2(/open here/)

      const folder = within(rail()).getByText('~/Documents/Frameboard')

      expect(contrastOnPage(folder)).toBeGreaterThanOrEqual(4.5)
      document.documentElement.classList.remove('dark')
    },
  )
})

describe('selecting several boards', () => {
  const WORKSHOP: RecentBoard = {
    root: '/home/ada/Desktop/Workshop deck',
    name: 'Workshop deck',
    folder: '~/Desktop/Workshop deck',
    running: false,
    self: false,
    missing: false,
  }

  beforeEach(() => {
    localStorage.removeItem(RAIL_KEY)
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
    railSelection.setState({ roots: [], anchor: null })
  })

  afterEach(() => {
    cleanup()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  const row = (name: string) =>
    within(rail()).findByRole('button', { name: new RegExp(`^${name},`) })

  async function shiftClick(
    user: ReturnType<typeof userEvent.setup>,
    name: string,
  ) {
    await user.keyboard('{Shift>}')
    await user.click(await row(name))
    await user.keyboard('{/Shift}')
  }

  it('selects a range on Shift-click and starts nothing', async () => {
    const user = userEvent.setup()
    const { sent } = renderHome([SELF, CLIENT, PORTFOLIO, WORKSHOP, SKETCHES])

    await shiftClick(user, 'client-site')
    await shiftClick(user, 'Workshop deck')

    expect(await row('client-site')).toHaveAccessibleName(/, selected$/)
    expect(await row('Portfolio')).toHaveAccessibleName(/, selected$/)
    expect(await row('Workshop deck')).toHaveAccessibleName(/, selected$/)
    expect(await row('sketches')).not.toHaveAccessibleName(/selected/)
    expect(sent.map((call) => call.path)).not.toContain('/api/boards/start')
  })

  it('selects a range on Shift+Enter', async () => {
    renderHome([SELF, CLIENT, PORTFOLIO])
    const client = await row('client-site')

    act(() => client.focus())
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')
    act(() => client.blur())
    ;(await row('Portfolio')).focus()
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')

    expect(railSelection.getState().roots).toHaveLength(2)
  })

  it('takes in a missing board too', async () => {
    const user = userEvent.setup()
    renderHome([SELF, PORTFOLIO, SKETCHES])

    await shiftClick(user, 'Portfolio')
    await shiftClick(user, 'sketches')

    expect(await row('sketches')).toHaveAccessibleName(
      'sketches, folder not found, ~/Desktop/sketches, selected',
    )
  })

  it('removes the selection together from the menu', async () => {
    const user = userEvent.setup()
    const { sent } = renderHome([SELF, CLIENT, PORTFOLIO, SKETCHES])
    await shiftClick(user, 'Portfolio')
    await shiftClick(user, 'sketches')

    fireEvent.contextMenu(await row('Portfolio'))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Remove 2 from list',
    ])
    await user.click(items[0] as HTMLElement)

    await waitFor(() =>
      expect(
        sent
          .filter((call) => call.path === '/api/boards/forget')
          .map((call) => call.body.root),
      ).toEqual([PORTFOLIO.root, SKETCHES.root]),
    )
    await waitFor(() =>
      expect(
        within(rail()).queryByRole('button', { name: /^sketches,/ }),
      ).toBeNull(),
    )
    expect(railSelection.getState().roots).toEqual([])
  })

  it('acts on one board when the menu opens off the selection', async () => {
    const user = userEvent.setup()
    renderHome([SELF, CLIENT, PORTFOLIO, SKETCHES])
    await shiftClick(user, 'Portfolio')
    await shiftClick(user, 'sketches')

    fireEvent.contextMenu(await row('client-site'))

    expect(
      (await screen.findAllByRole('menuitem')).map((item) => item.textContent),
    ).toContain('Stop')
  })

  it('clears on Escape', async () => {
    const user = userEvent.setup()
    renderHome([SELF, CLIENT, PORTFOLIO])
    await shiftClick(user, 'client-site')
    await shiftClick(user, 'Portfolio')

    await user.keyboard('{Escape}')

    expect(await row('Portfolio')).not.toHaveAccessibleName(/selected/)
  })

  it('clears on a plain press, which opens the board', async () => {
    const user = userEvent.setup()
    const { went } = renderHome([SELF, CLIENT, PORTFOLIO])
    await shiftClick(user, 'client-site')
    await shiftClick(user, 'Portfolio')

    await user.click(await row('Portfolio'))

    expect(railSelection.getState().roots).toEqual([])
    await waitFor(() => expect(withoutCarry(went)).toEqual([`here ${SWITCH}`]))
  })

  it('opens a new tab on Ctrl and a press, selecting nothing', async () => {
    const user = userEvent.setup()
    const { went } = renderHome([SELF, CLIENT, PORTFOLIO])

    await user.keyboard('{Control>}')
    await user.click(await row('Portfolio'))
    await user.keyboard('{/Control}')

    expect(railSelection.getState().roots).toEqual([])
    await waitFor(() =>
      expect(withoutCarry(went)).toEqual([`new tab ${SWITCH}`]),
    )
  })

  it('starts the range fresh when its anchor left the list', async () => {
    const user = userEvent.setup()
    renderHome([SELF, CLIENT, PORTFOLIO, WORKSHOP])
    await shiftClick(user, 'client-site')
    act(() => recentStore.setState({ boards: [SELF, PORTFOLIO, WORKSHOP] }))
    act(() => railSelection.setState({ roots: [], anchor: CLIENT.root }))

    await shiftClick(user, 'Workshop deck')

    expect(railSelection.getState().roots).toEqual([WORKSHOP.root])
  })

  it('clears when a reread drops a selected board', async () => {
    const user = userEvent.setup()
    renderHome([SELF, CLIENT, PORTFOLIO])
    await shiftClick(user, 'client-site')
    await shiftClick(user, 'Portfolio')

    fireEvent.contextMenu(await row('client-site'))
    // Another tab removed Portfolio, which the next read answers without.
    await user.click(await screen.findByRole('menuitem', { name: /Remove 2/ }))

    await waitFor(() => expect(railSelection.getState().roots).toEqual([]))
  })

  it.each(['light', 'dark'])(
    "reads a selected row's folder line at 4.5:1 or better in %s",
    async (theme) => {
      const user = userEvent.setup()
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, CLIENT, PORTFOLIO])
      await shiftClick(user, 'client-site')
      await shiftClick(user, 'Portfolio')

      const folder = await within(rail()).findByText('~/Dropbox/Portfolio')

      expect(contrastOnPage(folder)).toBeGreaterThanOrEqual(4.5)
      document.documentElement.classList.remove('dark')
    },
  )

  it.each(['light', 'dark'])(
    "reads a selected missing board's name at 4.5:1 or better in %s",
    async (theme) => {
      const user = userEvent.setup()
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, CLIENT, SKETCHES])
      await shiftClick(user, 'client-site')
      await shiftClick(user, 'sketches')

      const name = await within(rail()).findByText('sketches')

      expect(contrastOnPage(name)).toBeGreaterThanOrEqual(4.5)
      document.documentElement.classList.remove('dark')
    },
  )
})

describe('collapsing the rail', () => {
  beforeEach(() => {
    localStorage.removeItem(RAIL_KEY)
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
  })

  afterEach(() => {
    cleanup()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  it('narrows to the strip of initials and remembers it', async () => {
    renderHome([SELF, CLIENT, PORTFOLIO])
    await within(rail()).findByRole('button', { name: /^Portfolio,/ })

    await userEvent.click(
      screen.getByRole('button', { name: 'Collapse boards' }),
    )

    expect(rail().getBoundingClientRect().width).toBe(60)
    expect(
      within(rail()).getByRole('button', { name: /^Portfolio,/ }),
    ).toHaveTextContent('PO')
    expect(localStorage.getItem(RAIL_KEY)).toBe('strip')
    expect(
      screen.getByRole('button', { name: 'Expand boards' }),
    ).toHaveAttribute('aria-expanded', 'false')
  })

  it('widens back to the full rail', async () => {
    railStore.setState({ collapsed: true })
    renderHome([SELF, CLIENT])

    await userEvent.click(screen.getByRole('button', { name: 'Expand boards' }))

    expect(rail().getBoundingClientRect().width).toBe(260)
    expect(localStorage.getItem(RAIL_KEY)).toBe('rail')
  })

  it("shows an initial's full board folder on hover", async () => {
    railStore.setState({ collapsed: true })
    renderHome([SELF, CLIENT])
    const initial = await within(rail()).findByRole('button', {
      name: /^client-site,/,
    })

    await userEvent.hover(initial)

    const root = await screen.findByText(CLIENT.root)
    expect(root.closest(TOOLTIP)).toHaveTextContent('client-site')
  })

  it('keeps Open folder and New board in the strip', async () => {
    railStore.setState({ collapsed: true })
    renderHome([SELF])

    expect(
      within(rail()).getByRole('button', { name: 'Open folder…' }),
    ).toBeInTheDocument()
    expect(
      within(rail()).getByRole('button', { name: 'New board…' }),
    ).toBeInTheDocument()
  })
})

describe('opening a folder inside the desktop app', () => {
  beforeEach(() => {
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 Chrome/140.0 Electron/45.6.2 FrameboardDesktop/0.64.0',
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    cleanup()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  it('asks the app for its picker on Open folder, opening no dialog', async () => {
    const { went } = renderHome([SELF])

    await userEvent.click(
      within(rail()).getByRole('button', { name: 'Open folder…' }),
    )

    expect(went).toEqual(['here /_desktop/pick/open'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks the app for its picker on New board from the strip', async () => {
    railStore.setState({ collapsed: true })
    const { went } = renderHome([SELF])

    await userEvent.click(
      within(rail()).getByRole('button', { name: 'New board…' }),
    )

    expect(went).toEqual(['here /_desktop/pick/new'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('rail contrast', () => {
  beforeEach(() => {
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
  })

  afterEach(() => {
    cleanup()
    document.documentElement.classList.remove('dark')
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  it.each(['light', 'dark'])(
    "reads a row's folder line at 4.5:1 or better in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, PORTFOLIO])

      const folder = await within(rail()).findByText('~/Dropbox/Portfolio')

      expect(contrastOnPage(folder)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['light', 'dark'])(
    "reads the open board's folder line at 4.5:1 or better on its marked fill in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, PORTFOLIO])

      const folder = await within(rail()).findByText('~/Documents/Frameboard')

      expect(contrastOnPage(folder)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['light', 'dark'])(
    "reads a missing board's dimmed name at 4.5:1 or better in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, SKETCHES])

      const name = await within(rail()).findByText('sketches')

      expect(contrastOnPage(name)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['light', 'dark'])(
    "reads a hovered missing board's name at 4.5:1 or better in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, SKETCHES])

      const name = await within(rail()).findByText('sketches')

      expect(await contrastHovered(name)).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['light', 'dark'])(
    "reads a focused missing board's name at 4.5:1 or better in %s",
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      renderHome([SELF, SKETCHES])
      const row = await within(rail()).findByRole('button', {
        name: /^sketches,/,
      })

      row.focus({ focusVisible: true } as FocusOptions)

      expect(row).toHaveFocus()
      expect(
        contrastOnPage(within(row).getByText('sketches')),
      ).toBeGreaterThanOrEqual(4.5)
    },
  )

  it.each(['light', 'dark'])(
    'reads a strip initial at 4.5:1 or better in %s',
    async (theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
      railStore.setState({ collapsed: true })
      renderHome([SELF, PORTFOLIO])

      const initial = await within(rail()).findByRole('button', {
        name: /^Portfolio,/,
      })

      expect(contrastOnPage(initial)).toBeGreaterThanOrEqual(4.5)
    },
  )
})

describe('initialsOf', () => {
  it.each([
    ['client-site', 'CS'],
    ['Workshop deck', 'WD'],
    ['Portfolio', 'PO'],
    ['frameboard', 'FR'],
    ['x', 'X'],
  ])('reads %s as %s', (name, initials) => {
    expect(initialsOf(name)).toBe(initials)
  })
})

describe('Open folder dialog', () => {
  const HOME = browsed({
    folders: [
      { name: 'Documents', path: '/home/ada/Documents', board: false },
      { name: 'repos', path: '/home/ada/repos', board: false },
    ],
    populated: true,
  })
  const DOCUMENTS = browsed({
    path: '/home/ada/Documents',
    parent: '/home/ada',
    populated: true,
    folders: [
      { name: 'Photos', path: '/home/ada/Documents/Photos', board: false },
    ],
  })
  const EMPTY = browsed({ path: '/home/ada/Sketches', parent: '/home/ada' })
  const REPO = browsed({
    path: '/home/ada/repos/client-site',
    parent: '/home/ada/repos',
    board: '/home/ada/repos/client-site/.frameboard',
  })
  const FOLDERS = {
    '/home/ada': HOME,
    '/home/ada/Documents': DOCUMENTS,
    '/home/ada/Sketches': EMPTY,
    '/home/ada/repos/client-site': REPO,
  }

  beforeEach(() => {
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: null })
  })

  afterEach(() => {
    cleanup()
    act(() => liveStore.setState({ canWrite: false, board: null }))
  })

  async function openDialog(button: 'Open folder…' | 'New board…') {
    await userEvent.click(within(rail()).getByRole('button', { name: button }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('~')
    return dialog
  }

  it('asks a board folder name for a folder holding other files', async () => {
    const { sent, went } = renderHome([SELF], FOLDERS)
    const dialog = await openDialog('Open folder…')

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Documents' }),
    )
    await within(dialog).findByText('~/Documents')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open' }))

    await waitFor(() => expect(went).toEqual([`here ${LINK}`]))
    expect(within(dialog).getByLabelText('Board folder name')).toHaveValue(
      'Frameboard',
    )
    expect(sent).toContainEqual({
      path: '/api/boards/open',
      body: { folder: '/home/ada/Documents', name: 'Frameboard' },
    })
  })

  it('opens an empty folder as itself, asking no name', async () => {
    const { sent } = renderHome([SELF], {
      ...FOLDERS,
      '/home/ada': browsed({
        folders: [
          { name: 'Sketches', path: '/home/ada/Sketches', board: false },
        ],
      }),
    })
    const dialog = await openDialog('Open folder…')

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Sketches' }),
    )
    await within(dialog).findByText('~/Sketches')

    expect(within(dialog).queryByLabelText('Board folder name')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        path: '/api/boards/open',
        body: { folder: '/home/ada/Sketches' },
      }),
    )
  })

  it('names the board a repository folder opens as, asking no name', async () => {
    renderHome([SELF], {
      ...FOLDERS,
      '/home/ada': browsed({
        folders: [
          {
            name: 'client-site',
            path: '/home/ada/repos/client-site',
            board: true,
          },
        ],
      }),
    })
    const dialog = await openDialog('Open folder…')

    await userEvent.click(
      within(dialog).getByRole('button', { name: /^client-site/ }),
    )

    expect(
      await within(dialog).findByText(/keeps its board in \.frameboard/),
    ).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Board folder name')).toBeNull()
  })

  it('always asks a name for a new board', async () => {
    renderHome([SELF], {
      ...FOLDERS,
      '/home/ada': browsed({}),
    })
    const dialog = await openDialog('New board…')

    expect(
      within(dialog).getByRole('heading', { name: 'New board' }),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByLabelText('Board folder name'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'Create board' }),
    ).toBeInTheDocument()
  })

  it('holds New board back inside a board, sending nothing', async () => {
    const { sent } = renderHome([SELF], {
      ...FOLDERS,
      '/home/ada': browsed({ board: '/home/ada' }),
    })
    const dialog = await openDialog('New board…')

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' }),
    )

    expect(
      within(dialog).getByText(
        /is a board already, so a new board cannot go inside it/,
      ),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'Create board' }),
    ).toHaveAttribute('aria-disabled', 'true')
    expect(sent.map((call) => call.path)).not.toContain('/api/boards/open')
  })

  it("makes a new board beside a repository's .frameboard/ board, saying nothing of opening it", async () => {
    const { sent } = renderHome([SELF], {
      ...FOLDERS,
      '/home/ada': browsed({ board: '/home/ada/.frameboard' }),
    })
    const dialog = await openDialog('New board…')

    expect(within(dialog).queryByText(/so Open opens that/)).toBeNull()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' }),
    )

    await waitFor(() =>
      expect(sent).toContainEqual({
        path: '/api/boards/open',
        body: { folder: '/home/ada', name: 'Frameboard' },
      }),
    )
  })

  it('refuses an empty board folder name in place, sending nothing', async () => {
    const { sent } = renderHome([SELF], FOLDERS)
    const dialog = await openDialog('New board…')

    await userEvent.clear(within(dialog).getByLabelText('Board folder name'))
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create board' }),
    )

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Name the board folder',
    )
    expect(sent.map((call) => call.path)).not.toContain('/api/boards/open')
  })

  it('takes focus on the dialog itself while the folders load, ringing no button', async () => {
    renderHome([SELF], FOLDERS)

    const dialog = await openDialog('Open folder…')

    // The dialog moves focus a frame after it opens, which a loaded runner shows.
    await waitFor(() => expect(document.activeElement).toBe(dialog))
  })

  // 15vh of the 800px test window, the top line of a growing dialog.
  it('keeps its top edge when its folder list arrives', async () => {
    let arrive = () => {}
    const listing = new Promise<void>((resolve) => (arrive = resolve))
    renderHome([SELF], FOLDERS, listing)
    await userEvent.click(
      within(rail()).getByRole('button', { name: 'Open folder…' }),
    )
    const dialog = await screen.findByRole('dialog')
    const loading = dialog.offsetTop

    arrive()
    await within(dialog).findByText('~')

    expect([loading, dialog.offsetTop]).toEqual([120, 120])
  })

  it('goes up a folder', async () => {
    renderHome([SELF], FOLDERS)
    const dialog = await openDialog('Open folder…')
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Documents' }),
    )
    await within(dialog).findByText('~/Documents')

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Up one folder' }),
    )

    expect(await within(dialog).findByText('~')).toBeInTheDocument()
  })
})
