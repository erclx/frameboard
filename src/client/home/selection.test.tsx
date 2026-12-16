import '../styles.css'

import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { Toaster } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { createStructure, type Structure } from '@/client/live/structure'
import { projectStore } from '@/client/projects/actions'
import type { ProjectRecord } from '@/shared/records/list'

import { Home } from './home'
import type { HomeLayout } from './layout'

function project(name: string, modifiedAt: string): ProjectRecord {
  return {
    name,
    path: `/board/${name}`,
    modifiedAt,
    title: null,
    createdAt: null,
    group: null,
    archived: false,
    projectFileError: null,
    transitions: [],
    checksOff: [],
    kits: [],
    pages: [
      {
        ref: `${name}/home`,
        project: name,
        name: 'home',
        path: `/board/${name}/home`,
        index: 0,
        layoutError: null,
        frames: [],
        sections: [],
      },
    ],
  }
}

interface Sent {
  path: string
  body: unknown
}

/** Answers each write with what `answer` returns, recording what was sent. */
function server(
  answer: () => Response = () => Response.json({ ok: true, data: {} }),
) {
  const sent: Sent[] = []
  const calls = createStructure(async (path, init) => {
    sent.push({ path: String(path), body: JSON.parse(String(init?.body)) })
    return answer()
  })
  return { sent, calls }
}

/** Renders the live home view over `projects`, as the board's store holds them. */
function renderLive(
  projects: ProjectRecord[],
  calls: Structure,
  layout: HomeLayout = 'grid',
) {
  localStorage.setItem('frameboard.home.layout', layout)
  liveStore.setState({ canWrite: true, board: { root: '/board', projects } })
  const memory = memoryLocation({ path: '/', record: true })
  render(
    <Router hook={memory.hook}>
      <Toaster>
        <Home projects={projects} calls={calls} />
      </Toaster>
    </Router>,
  )
  return { memory }
}

async function openMenu(name: RegExp) {
  await userEvent.pointer({
    keys: '[MouseRight]',
    target: screen.getByRole('link', { name }),
  })
  return screen.findByRole('menu')
}

afterEach(() => {
  localStorage.clear()
})

describe('a selection of projects', () => {
  const FOUR = [
    project('alpha', '2026-10-15T09:00:00.000Z'),
    project('beta', '2026-10-14T09:00:00.000Z'),
    project('gamma', '2026-10-13T09:00:00.000Z'),
    project('delta', '2026-10-12T09:00:00.000Z'),
  ]
  const link = (name: string) =>
    screen.getByRole('link', { name: new RegExp(`^${name}`) })
  const folderLink = (name: string) =>
    within(screen.getByRole('main')).getAllByRole('button', {
      name: new RegExp(`^${name}`),
    })[0] as HTMLElement
  /** Each ringed card in the order drawn, a folder's read as `folder <key>`. */
  const selected = () =>
    [...document.querySelectorAll<HTMLElement>('[data-selected]')].map(
      (each) => each.dataset.project ?? `folder ${each.dataset.folder}`,
    )

  afterEach(() => {
    cleanup()
    liveStore.setState({ canWrite: false, board: null })
    projectStore.setState({
      focused: null,
      folder: null,
      selected: [],
      selectedFolders: [],
      anchor: null,
      openFolder: null,
    })
  })

  /** Shift-clicks each project named, in turn. */
  const shiftClick = async (...names: string[]) => {
    const user = userEvent.setup()
    await user.keyboard('{Shift>}')
    for (const name of names) await user.click(link(name))
    await user.keyboard('{/Shift}')
  }

  it('selects the range between two Shift-clicks and rings each', async () => {
    const home = renderLive(FOUR, server().calls)

    await shiftClick('beta', 'delta')

    expect(selected()).toEqual(['beta', 'gamma', 'delta'])
    expect(link('gamma')).toHaveAccessibleName(/selected$/)
    expect(home.memory.history).toEqual(['/'])
  })

  it('starts a range at the clicked project alone when there is no anchor', async () => {
    renderLive(FOUR, server().calls)

    await shiftClick('gamma')

    expect(selected()).toEqual(['gamma'])
  })

  it('selects every shown project on Ctrl+A', async () => {
    renderLive(FOUR, server().calls)
    link('alpha').focus()

    await userEvent.keyboard('{Control>}a{/Control}')

    expect(selected()).toEqual(['alpha', 'beta', 'gamma', 'delta'])
  })

  it('leaves Ctrl+A to the filter field', async () => {
    renderLive(FOUR, server().calls)
    await userEvent.click(screen.getByRole('searchbox'))

    await userEvent.keyboard('{Control>}a{/Control}')

    expect(selected()).toEqual([])
  })

  it('opens a Ctrl-clicked project the browser way and selects nothing', async () => {
    const home = renderLive(FOUR, server().calls)
    // Reads whether home held the browser back, then holds it, so the test page stays.
    let held: boolean | null = null
    document.addEventListener(
      'click',
      (event) => {
        held = event.defaultPrevented
        event.preventDefault()
      },
      { once: true },
    )

    const user = userEvent.setup()
    await user.keyboard('{Control>}')
    await user.click(link('beta'))
    await user.keyboard('{/Control}')

    expect(held).toBe(false)
    expect(selected()).toEqual([])
    expect(home.memory.history).toEqual(['/'])
  })

  it('clears the selection on Escape', async () => {
    renderLive(FOUR, server().calls)
    await shiftClick('alpha', 'gamma')

    await userEvent.keyboard('{Escape}')

    expect(selected()).toEqual([])
  })

  it('clears the selection on a plain press outside the cards', async () => {
    renderLive(FOUR, server().calls)
    await shiftClick('alpha', 'gamma')

    await userEvent.click(screen.getByRole('heading', { name: 'Projects' }))

    expect(selected()).toEqual([])
  })

  it('spans a folder card in a range', async () => {
    renderLive(
      [
        FOUR[0] as ProjectRecord,
        { ...(FOUR[1] as ProjectRecord), group: 'Kept' },
        FOUR[2] as ProjectRecord,
      ],
      server().calls,
    )

    await shiftClick('alpha', 'gamma')

    expect(selected()).toEqual(['alpha', 'folder kept', 'gamma'])
    expect(folderLink('Kept')).toHaveAccessibleName(/selected$/)
  })

  it('starts a range on a folder card without opening it', async () => {
    renderLive(
      [
        { ...(FOUR[0] as ProjectRecord), group: 'Kept' },
        FOUR[1] as ProjectRecord,
        FOUR[2] as ProjectRecord,
      ],
      server().calls,
    )
    const user = userEvent.setup()
    await user.keyboard('{Shift>}')
    await user.click(folderLink('Kept'))
    await user.click(link('gamma'))
    await user.keyboard('{/Shift}')

    expect(selected()).toEqual(['folder kept', 'beta', 'gamma'])
    expect(projectStore.getState().openFolder).toBeNull()
  })

  it('selects every shown card on Ctrl+A, folders as well', async () => {
    renderLive(
      [
        FOUR[0] as ProjectRecord,
        { ...(FOUR[1] as ProjectRecord), group: 'Kept' },
        FOUR[2] as ProjectRecord,
      ],
      server().calls,
    )
    link('alpha').focus()

    await userEvent.keyboard('{Control>}a{/Control}')

    expect(selected()).toEqual(['alpha', 'folder kept', 'gamma'])
  })

  it('spans a folder row in a list range', async () => {
    renderLive(
      [
        FOUR[0] as ProjectRecord,
        { ...(FOUR[1] as ProjectRecord), group: 'Kept' },
        FOUR[2] as ProjectRecord,
      ],
      server().calls,
      'list',
    )

    await shiftClick('alpha', 'gamma')

    expect(selected()).toEqual(['alpha', 'folder kept', 'gamma'])
  })

  it('selects nothing in a tab that may not write', async () => {
    renderLive(FOUR, server().calls)
    act(() => liveStore.setState({ canWrite: false }))

    await shiftClick('alpha', 'gamma')

    expect(selected()).toEqual([])
  })

  it('selects a range by Shift+Enter', async () => {
    renderLive(FOUR, server().calls)
    link('alpha').focus()
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')
    link('gamma').focus()

    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')

    expect(selected()).toEqual(['alpha', 'beta', 'gamma'])
  })

  it('deletes the selection on the Delete key in one call', async () => {
    const { sent, calls } = server()
    renderLive(FOUR, calls)
    await shiftClick('alpha', 'gamma')
    link('beta').focus()

    await userEvent.keyboard('{Delete}')

    await expect
      .poll(() => sent)
      .toEqual([
        {
          path: '/api/project/delete',
          body: { refs: ['alpha', 'beta', 'gamma'] },
        },
      ])
  })

  it('clears the selection when a list folder row closes', async () => {
    renderLive(
      [
        { ...(FOUR[0] as ProjectRecord), group: 'Kept' },
        { ...(FOUR[1] as ProjectRecord), group: 'Kept' },
      ],
      server().calls,
      'list',
    )
    const row = screen.getByRole('button', { name: /^Kept/ })
    await userEvent.click(row)
    await shiftClick('alpha', 'beta')

    await userEvent.click(row)

    expect(projectStore.getState().selected).toEqual([])
  })

  describe('its checkbox', () => {
    const box = (name: string) =>
      screen.getByRole('checkbox', { name: `Select ${name}` })

    it('adds a project apart from the selection and drops it again', async () => {
      const home = renderLive(FOUR, server().calls)

      await userEvent.click(box('beta'))
      await userEvent.click(box('delta'))

      expect(selected()).toEqual(['beta', 'delta'])
      expect(box('delta')).toBeChecked()
      expect(box('gamma')).not.toBeChecked()

      await userEvent.click(box('beta'))

      expect(selected()).toEqual(['delta'])
      expect(home.memory.history).toEqual(['/'])
    })

    it('keeps the selection when pressed', async () => {
      renderLive(FOUR, server().calls)
      await shiftClick('alpha', 'beta')

      await userEvent.click(box('delta'))

      expect(selected()).toEqual(['alpha', 'beta', 'delta'])
    })

    it('spans a later Shift-click from the toggled project', async () => {
      renderLive(FOUR, server().calls)
      await userEvent.click(box('beta'))

      await shiftClick('delta')

      expect(selected()).toEqual(['beta', 'gamma', 'delta'])
    })

    it('toggles in a list row', async () => {
      const home = renderLive(FOUR, server().calls, 'list')

      await userEvent.click(box('gamma'))

      expect(selected()).toEqual(['gamma'])
      expect(home.memory.history).toEqual(['/'])
    })

    it('toggles the focused project on Space without scrolling', async () => {
      renderLive(FOUR, server().calls)
      let held: boolean | null = null
      document.addEventListener(
        'keydown',
        (event) => {
          held = event.defaultPrevented
        },
        { once: true },
      )
      link('gamma').focus()

      await userEvent.keyboard(' ')

      expect(held).toBe(true)
      expect(selected()).toEqual(['gamma'])

      await userEvent.keyboard(' ')

      expect(selected()).toEqual([])
    })

    const FILED: ProjectRecord[] = [
      FOUR[0] as ProjectRecord,
      { ...(FOUR[1] as ProjectRecord), group: 'Kept' },
      FOUR[2] as ProjectRecord,
    ]

    it('toggles a folder card without opening it', async () => {
      renderLive(FILED, server().calls)

      await userEvent.click(box('Kept'))
      await userEvent.click(box('gamma'))

      expect(selected()).toEqual(['folder kept', 'gamma'])
      expect(box('Kept')).toBeChecked()
      expect(projectStore.getState().openFolder).toBeNull()

      await userEvent.click(box('Kept'))

      expect(selected()).toEqual(['gamma'])
    })

    it('toggles a folder row without expanding it', async () => {
      renderLive(FILED, server().calls, 'list')

      await userEvent.click(box('Kept'))

      expect(selected()).toEqual(['folder kept'])
      expect(folderLink('Kept')).toHaveAttribute('aria-expanded', 'false')
    })

    it('toggles the focused folder card on Space without opening it', async () => {
      renderLive(FILED, server().calls)
      folderLink('Kept').focus()

      await userEvent.keyboard(' ')

      expect(selected()).toEqual(['folder kept'])
      expect(projectStore.getState().openFolder).toBeNull()
    })

    it('spans a Shift-click from a toggled folder', async () => {
      renderLive(FILED, server().calls)
      await userEvent.click(box('Kept'))

      await shiftClick('gamma')

      expect(selected()).toEqual(['folder kept', 'gamma'])
    })

    it('draws no box in a tab that may not write', () => {
      renderLive(FOUR, server().calls)
      act(() => liveStore.setState({ canWrite: false }))

      expect(screen.queryAllByRole('checkbox')).toEqual([])
    })
  })

  describe('its menu', () => {
    const FILED = [...FOUR, project('kept', '2026-10-11T09:00:00.000Z')].map(
      (record) =>
        record.name === 'kept' ? { ...record, group: 'Kept' } : record,
    )

    it('heads the menu with the count and holds the acts on a set', async () => {
      renderLive(FILED, server().calls)
      await shiftClick('alpha', 'gamma')

      const menu = await openMenu(/^beta/)

      expect(within(menu).getByText('3 projects')).toBeInTheDocument()
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual(['Move to folder', 'Archive', 'Pin', 'Delete 3 projects⌫'])
    })

    it('deletes the set from the menu in one call', async () => {
      const { sent, calls } = server()
      renderLive(FILED, calls)
      await shiftClick('alpha', 'gamma')

      const menu = await openMenu(/^beta/)
      await userEvent.click(
        within(menu).getByRole('menuitem', { name: 'Delete 3 projects' }),
      )

      expect(sent).toEqual([
        {
          path: '/api/project/delete',
          body: { refs: ['alpha', 'beta', 'gamma'] },
        },
      ])
    })

    it('moves the set to a folder in one call', async () => {
      const { sent, calls } = server(() =>
        Response.json({ ok: true, data: [] }),
      )
      renderLive(FILED, calls)
      await shiftClick('alpha', 'beta')

      const menu = await openMenu(/^alpha/)
      await userEvent.click(
        within(menu).getByRole('menuitem', { name: 'Move to folder' }),
      )
      await userEvent.click(
        await screen.findByRole('menuitem', { name: 'Kept' }),
      )

      expect(sent).toEqual([
        {
          path: '/api/project/group',
          body: { refs: ['alpha', 'beta'], group: 'Kept' },
        },
      ])
    })

    it('archives the set in one call', async () => {
      const { sent, calls } = server(() =>
        Response.json({ ok: true, data: [] }),
      )
      renderLive(FILED, calls)
      await shiftClick('alpha', 'beta')

      const menu = await openMenu(/^alpha/)
      await userEvent.click(
        within(menu).getByRole('menuitem', { name: 'Archive' }),
      )

      expect(sent).toEqual([
        {
          path: '/api/project/archive',
          body: { refs: ['alpha', 'beta'], archived: true },
        },
      ])
    })

    it('pins the set from the menu', async () => {
      renderLive(FILED, server().calls)
      await shiftClick('alpha', 'beta')

      const menu = await openMenu(/^beta/)
      await userEvent.click(within(menu).getByRole('menuitem', { name: 'Pin' }))

      expect(
        JSON.parse(localStorage.getItem('frameboard.home.pins') ?? '[]'),
      ).toEqual(expect.arrayContaining(['alpha', 'beta']))
    })

    describe('holding a folder', () => {
      /** alpha and beta loose, Kept holding gamma and delta, Old holding kept. */
      const MIXED: ProjectRecord[] = FOUR.map((record) =>
        record.name === 'gamma' || record.name === 'delta'
          ? { ...record, group: 'Kept' }
          : record,
      ).concat({
        ...project('kept', '2026-10-11T09:00:00.000Z'),
        group: 'Old',
      })
      const box = (name: string) =>
        screen.getByRole('checkbox', { name: `Select ${name}` })
      const items = (menu: HTMLElement) =>
        within(menu)
          .getAllByRole('menuitem')
          .map((each) => each.textContent)

      it('counts the folders, the projects, and the projects reached', async () => {
        renderLive(MIXED, server().calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('alpha'))

        const menu = await openMenu(/^alpha/)

        expect(
          within(menu).getByText('1 folder, 1 project · 3 projects'),
        ).toBeInTheDocument()
        expect(items(menu)).toEqual([
          'Move to folder',
          'Ungroup',
          'Archive',
          'Pin',
          'Delete 1 folder, 3 projects⌫',
        ])
      })

      it('shows the selection menu on the selected folder', async () => {
        renderLive(MIXED, server().calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('Old'))

        await userEvent.pointer({
          keys: '[MouseRight]',
          target: folderLink('Kept'),
        })
        const menu = await screen.findByRole('menu')

        expect(
          within(menu).getByText('2 folders · 3 projects'),
        ).toBeInTheDocument()
        expect(projectStore.getState().selectedFolders).toEqual(['kept', 'old'])
      })

      it('deletes every reached project in one call', async () => {
        const { sent, calls } = server()
        renderLive(MIXED, calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('alpha'))

        const menu = await openMenu(/^alpha/)
        await userEvent.click(
          within(menu).getByRole('menuitem', {
            name: 'Delete 1 folder, 3 projects',
          }),
        )

        expect(sent).toEqual([
          {
            path: '/api/folder/remove',
            body: { folders: ['Kept'], refs: ['alpha', 'gamma', 'delta'] },
          },
        ])
      })

      it('names the emptied folder in the Deleted toast', async () => {
        renderLive(MIXED, server().calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('alpha'))

        const menu = await openMenu(/^alpha/)
        await userEvent.click(
          within(menu).getByRole('menuitem', {
            name: 'Delete 1 folder, 3 projects',
          }),
        )

        expect(
          await screen.findByText('Deleted Kept and 1 project'),
        ).toBeInTheDocument()
      })

      it('names every emptied folder when only folders are selected', async () => {
        renderLive(MIXED, server().calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('Old'))
        folderLink('Kept').focus()

        await userEvent.keyboard('{Delete}')

        expect(
          await screen.findByText('Deleted Kept and Old'),
        ).toBeInTheDocument()
      })

      it('deletes the selection on the Delete key from a selected folder', async () => {
        const { sent, calls } = server()
        renderLive(MIXED, calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('beta'))
        folderLink('Kept').focus()

        await userEvent.keyboard('{Delete}')

        await expect
          .poll(() => sent)
          .toEqual([
            {
              path: '/api/folder/remove',
              body: { folders: ['Kept'], refs: ['beta', 'gamma', 'delta'] },
            },
          ])
      })

      it('leaves out an archived project filed in a selected folder', async () => {
        const { sent, calls } = server()
        renderLive(
          MIXED.concat({
            ...project('stored', '2026-10-10T09:00:00.000Z'),
            group: 'Kept',
            archived: true,
          }),
          calls,
        )
        await userEvent.click(box('Kept'))
        await userEvent.click(box('alpha'))

        const menu = await openMenu(/^alpha/)

        expect(
          within(menu).getByText('1 folder, 1 project · 3 projects'),
        ).toBeInTheDocument()
        await userEvent.click(
          within(menu).getByRole('menuitem', {
            name: 'Delete 1 folder, 3 projects',
          }),
        )
        expect(sent).toEqual([
          {
            path: '/api/folder/remove',
            body: { folders: ['Kept'], refs: ['alpha', 'gamma', 'delta'] },
          },
        ])
      })

      it('reaches a project in a selected folder once', async () => {
        renderLive(MIXED, server().calls, 'list')
        await userEvent.click(folderLink('Kept'))
        await userEvent.click(box('Kept'))
        await userEvent.click(box('gamma'))

        const menu = await openMenu(/^gamma/)

        expect(
          within(menu).getByText('1 folder, 1 project · 2 projects'),
        ).toBeInTheDocument()
      })

      it('moves every reached project to a folder in one call', async () => {
        const { sent, calls } = server(() =>
          Response.json({ ok: true, data: [] }),
        )
        renderLive(MIXED, calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('alpha'))

        const menu = await openMenu(/^alpha/)
        await userEvent.click(
          within(menu).getByRole('menuitem', { name: 'Move to folder' }),
        )
        await userEvent.click(
          await screen.findByRole('menuitem', { name: 'Old' }),
        )

        expect(sent).toEqual([
          {
            path: '/api/project/group',
            body: { refs: ['alpha', 'gamma', 'delta'], group: 'Old' },
          },
        ])
      })

      it('ungroups every selected folder in one call', async () => {
        const { sent, calls } = server(() =>
          Response.json({ ok: true, data: [] }),
        )
        renderLive(MIXED, calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('Old'))

        await userEvent.pointer({
          keys: '[MouseRight]',
          target: folderLink('Old'),
        })
        await userEvent.click(
          await screen.findByRole('menuitem', { name: 'Ungroup' }),
        )

        expect(sent).toEqual([
          { path: '/api/folder/remove', body: { folders: ['Kept', 'Old'] } },
        ])
      })

      it('pins a selected folder as a folder', async () => {
        renderLive(MIXED, server().calls)
        await userEvent.click(box('Kept'))
        await userEvent.click(box('alpha'))

        const menu = await openMenu(/^alpha/)
        await userEvent.click(
          within(menu).getByRole('menuitem', { name: 'Pin' }),
        )

        expect(
          JSON.parse(
            localStorage.getItem('frameboard.home.pins') ?? '[]',
          ).sort(),
        ).toEqual(['alpha', 'folder:kept'])
      })

      it('drops a folder from the selection once it holds no project', async () => {
        renderLive(MIXED, server().calls)
        await userEvent.click(box('Old'))
        await userEvent.click(box('alpha'))

        act(() =>
          liveStore.setState({
            board: {
              root: '/board',
              projects: MIXED.filter((record) => record.name !== 'kept'),
            },
          }),
        )

        expect(projectStore.getState().selectedFolders).toEqual([])
      })
    })

    it('clears the selection and acts alone on a project outside it', async () => {
      const { sent, calls } = server()
      renderLive(FILED, calls)
      await shiftClick('alpha', 'beta')

      const menu = await openMenu(/^delta/)
      await userEvent.click(
        within(menu).getByRole('menuitem', { name: 'Delete' }),
      )

      expect(selected()).toEqual([])
      expect(sent).toEqual([
        { path: '/api/project/delete', body: { ref: 'delta' } },
      ])
    })
  })
})
