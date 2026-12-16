import {
  act,
  cleanup,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  findAction,
  isEnabled,
  registerActions,
} from '@/client/actions/registry'
import { toast, Toaster } from '@/client/components/ui/toast'
import { pinnedProjects } from '@/client/home/pins'
import { liveStore } from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import type { KitRecord } from '@/shared/kits'
import type { ProjectRecord } from '@/shared/records/list'
import { boardOf, frameOf, pageOf } from '@/test/board'

import {
  focusedProject,
  focusFolder,
  focusProject,
  folderCard,
  projectStore,
  renameProject,
  saveAsKit,
  selectCards,
  selectProjects,
  startProjectRename,
  useFolderActions,
  useNewProjectAction,
  useProjectActions,
} from './actions'

interface Sent {
  path: string
  body: unknown
}

/** Answers every write with `data`, recording what was sent. */
function server(data: unknown = {}) {
  const sent: Sent[] = []
  const calls = createStructure(async (path, init) => {
    sent.push({ path: String(path), body: JSON.parse(String(init?.body)) })
    return Response.json({ ok: true, data })
  })
  return { sent, calls }
}

const OPEN = () => 'studio'

beforeEach(() => {
  liveStore.setState({ canWrite: true, board: boardOf() })
})

afterEach(() => {
  localStorage.clear()
  liveStore.setState({ canWrite: false, board: null })
  projectStore.setState({
    focused: null,
    renaming: null,
    selected: [],
    anchor: null,
  })
})

/** The board holding `studio` and the projects named, each a copy of it. */
function boardWith(...names: string[]) {
  const board = boardOf(pageOf([frameOf('hero')]))
  const [studio] = board.projects
  if (!studio) throw new Error('boardOf holds no project')
  return {
    ...board,
    projects: [
      studio,
      ...names.map((name) => ({ ...studio, name, path: `/board/${name}` })),
    ],
  }
}

describe('useProjectActions', () => {
  it('acts on the focused card on the home view', async () => {
    const { sent, calls } = server()
    renderHook(() => useProjectActions(focusedProject, { calls }))
    focusProject('studio')

    findAction('project.duplicate')?.run()

    await expect
      .poll(() => sent)
      .toEqual([{ path: '/api/project/duplicate', body: { ref: 'studio' } }])
  })

  it('offers nothing on the home view while no card is focused', () => {
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    const rename = findAction('project.rename')

    expect(rename ? isEnabled(rename) : true).toBe(false)
  })

  it('acts on the open project on the board', async () => {
    const { sent, calls } = server()
    renderHook(() => useProjectActions(OPEN, { calls }))

    findAction('project.delete')?.run()

    await expect
      .poll(() => sent)
      .toEqual([{ path: '/api/project/delete', body: { ref: 'studio' } }])
  })

  it('names the project it acts on as the palette hint', () => {
    renderHook(() => useProjectActions(OPEN, { calls: server().calls }))

    expect(
      ['project.rename', 'project.duplicate', 'project.delete'].map((id) =>
        findAction(id)?.command?.hint?.(),
      ),
    ).toEqual(['studio', 'studio', 'studio'])
  })

  it('leaves the board once its project is deleted', async () => {
    let left = 0
    const onDeleted = () => {
      left += 1
    }
    renderHook(() =>
      useProjectActions(OPEN, { calls: server().calls, onDeleted }),
    )

    findAction('project.delete')?.run()

    await expect.poll(() => left).toBe(1)
  })
})

describe('useNewProjectAction', () => {
  it('leaves the board before the add, then opens the new name for renaming', async () => {
    const { sent, calls } = server({ name: 'untitled' })
    const steps: string[] = []
    const leave = () => {
      steps.push(`left with ${projectStore.getState().renaming?.project}`)
    }
    renderHook(() => useNewProjectAction(calls, leave))

    findAction('project.new')?.run()

    await expect
      .poll(() => projectStore.getState().renaming?.project)
      .toBe('untitled')
    expect(steps).toEqual(['left with undefined'])
    expect(sent).toEqual([{ path: '/api/project/add', body: {} }])
  })
})

describe('saveAsKit', () => {
  const studio = () => {
    const [project] = boardOf().projects
    if (!project) throw new Error('boardOf holds no project')
    return project
  }
  const kits =
    (...names: string[]) =>
    async (): Promise<KitRecord[]> =>
      names.map((name) => ({
        name,
        title: name,
        description: '',
        source: 'shipped',
        preview: null,
        modifiers: [],
      }))

  it('saves the project as a kit named after its folder', async () => {
    const { sent, calls } = server()

    await saveAsKit(studio(), calls, kits('clean', 'sketch'))

    expect(sent).toEqual([
      { path: '/api/kits/save', body: { project: 'studio', name: 'studio' } },
    ])
  })

  it('takes the next free name where a kit already holds the folder name', async () => {
    const { sent, calls } = server()

    await saveAsKit(studio(), calls, kits('studio', 'studio-2'))

    expect(sent).toEqual([
      { path: '/api/kits/save', body: { project: 'studio', name: 'studio-3' } },
    ])
  })
})

describe('project.pin', () => {
  it('pins the focused card, and unpins it on a second run', () => {
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    focusProject('studio')

    findAction('project.pin')?.run()
    const pinned = [...pinnedProjects()]
    findAction('project.pin')?.run()

    expect([pinned, [...pinnedProjects()]]).toEqual([['studio'], []])
  })

  it('pins in a tab that may not write, since a pin writes no board file', () => {
    liveStore.setState({ canWrite: false })
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    focusProject('studio')
    const pin = findAction('project.pin')

    expect(pin ? isEnabled(pin) : false).toBe(true)
  })

  it('keeps a pin for the visit when storage refuses the write', () => {
    renderHook(() => useProjectActions(OPEN, { calls: server().calls }))
    const write = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('quota')
      })

    findAction('project.pin')?.run()
    const pinned = [...pinnedProjects()]
    write.mockRestore()
    findAction('project.pin')?.run()

    expect([pinned, [...pinnedProjects()]]).toEqual([['studio'], []])
  })

  it('drops the pin once its project is deleted', async () => {
    renderHook(() => useProjectActions(OPEN, { calls: server().calls }))
    findAction('project.pin')?.run()

    findAction('project.delete')?.run()

    await expect.poll(() => [...pinnedProjects()]).toEqual([])
  })

  it('leaves a duplicate unpinned', async () => {
    renderHook(() =>
      useProjectActions(OPEN, { calls: server({ name: 'studio 2' }).calls }),
    )
    findAction('project.pin')?.run()

    findAction('project.duplicate')?.run()

    await expect.poll(() => projectStore.getState().focused).toBe('studio 2')
    expect([...pinnedProjects()]).toEqual(['studio'])
  })
})

describe('renameProject', () => {
  const landed = (name: string, title: string): ProjectRecord => {
    const [studio] = boardOf().projects
    if (!studio) throw new Error('The board holds no project.')
    return { ...studio, name, title }
  }

  it('sends the typed name as the title', async () => {
    const { sent, calls } = server(landed('atlas-mobile', 'Atlas mobile'))

    await renameProject('studio', 'Atlas mobile', calls)

    expect(sent).toEqual([
      {
        path: '/api/project/title',
        body: { ref: 'studio', title: 'Atlas mobile' },
      },
    ])
  })

  it('moves the pin to the folder the title landed in', async () => {
    localStorage.setItem('frameboard.home.pins', JSON.stringify(['studio']))

    await renameProject(
      'studio',
      'Atlas mobile',
      server(landed('atlas-mobile', 'Atlas mobile')).calls,
    )

    expect([...pinnedProjects()]).toEqual(['atlas-mobile'])
  })

  it('keeps the pin where a title kept the folder', async () => {
    localStorage.setItem('frameboard.home.pins', JSON.stringify(['studio']))

    await renameProject('studio', '!!!', server(landed('studio', '!!!')).calls)

    expect([...pinnedProjects()]).toEqual(['studio'])
  })

  it('opens the field on the title the project shows', () => {
    liveStore.setState({
      board: {
        root: '/board',
        projects: [landed('studio', 'Studio site')],
      },
    })

    startProjectRename('studio')

    expect(projectStore.getState().renaming?.draft).toBe('Studio site')
  })

  it('keeps the pin on the old name when the rename is refused', async () => {
    localStorage.setItem('frameboard.home.pins', JSON.stringify(['studio']))
    const calls = createStructure(async () =>
      Response.json(
        { ok: false, error: { code: 'invalid-name', message: 'Bad name' } },
        { status: 400 },
      ),
    )

    await renameProject('studio', '..', calls)

    expect([...pinnedProjects()]).toEqual(['studio'])
  })

  it('resolves the folder the title landed in', async () => {
    const { calls } = server(landed('atlas', 'Atlas'))

    expect(await renameProject('studio', 'Atlas', calls)).toBe('atlas')
  })

  it('resolves null when the server refuses the name', async () => {
    const calls = createStructure(async () =>
      Response.json(
        { ok: false, error: { code: 'invalid-name', message: 'Bad name' } },
        { status: 400 },
      ),
    )

    expect(await renameProject('studio', '..', calls)).toBeNull()
  })
})

describe('the Deleted toast', () => {
  let undone = 0
  let stopUndo: () => void = () => {}

  beforeEach(() => {
    undone = 0
    // Stands in for the history row, which answers from the server's journal.
    stopUndo = registerActions([
      {
        id: 'edit.undo',
        label: 'Undo',
        group: 'edit',
        palette: false,
        keys: ['$mod+KeyZ'],
        // As the history row's, lit only while the tab may write.
        enabled: () => liveStore.getState().canWrite,
        run: () => {
          undone++
        },
      },
    ])
    liveStore.setState({
      board: boardOf(pageOf([frameOf('hero'), frameOf('about')])),
      history: { undo: 0, redo: 0 },
    })
  })

  afterEach(() => {
    stopUndo()
    act(() => toast.close())
    cleanup()
  })

  const renderDeleting = (calls = server().calls) =>
    renderHook(() => useProjectActions(OPEN, { calls }), {
      wrapper: ({ children }) => createElement(Toaster, null, children),
    })

  const deleteAndLand = async () => {
    act(() => findAction('project.delete')?.run())
    await screen.findByText('Deleted studio')
    // The delete's own step reaches the journal.
    act(() => liveStore.setState({ history: { undo: 1, redo: 0 } }))
  }

  it('names the project and what it held', async () => {
    renderDeleting()

    act(() => findAction('project.delete')?.run())

    expect(await screen.findByText('Deleted studio')).toBeInTheDocument()
    expect(screen.getByText('1 page, 2 frames')).toBeInTheDocument()
  })

  it('runs undo from its Undo and closes', async () => {
    renderDeleting()
    await deleteAndLand()

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(undone).toBe(1)
    await waitFor(() => expect(screen.queryByText('Deleted studio')).toBeNull())
  })

  it("waits on the delete's own step when Undo is pressed ahead of it", async () => {
    renderDeleting()
    act(() => findAction('project.delete')?.run())
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))

    act(() => liveStore.setState({ history: { undo: 1, redo: 0 } }))

    expect(undone).toBe(1)
  })

  it('names the undo key on its Undo with no keycap', async () => {
    renderDeleting()
    await deleteAndLand()

    const undo = screen.getByRole('button', { name: 'Undo' })

    expect(undo).toHaveAttribute('aria-keyshortcuts')
    expect(undo.querySelector('kbd')).toBeNull()
  })

  it('puts back a pin the delete dropped', async () => {
    renderDeleting()
    act(() => findAction('project.pin')?.run())
    await deleteAndLand()

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect([...pinnedProjects()]).toEqual(['studio'])
  })

  it('leaves the pin off when the undo cannot run', async () => {
    renderDeleting()
    act(() => findAction('project.pin')?.run())
    await deleteAndLand()
    act(() => liveStore.setState({ canWrite: false }))

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(undone).toBe(0)
    expect([...pinnedProjects()]).toEqual([])
  })

  it("stays through the delete's own step", async () => {
    renderDeleting()

    await deleteAndLand()

    expect(screen.getByText('Deleted studio')).toBeInTheDocument()
  })

  it('closes on the next step after the delete', async () => {
    renderDeleting()
    await deleteAndLand()

    act(() => liveStore.setState({ history: { undo: 2, redo: 0 } }))

    await waitFor(() => expect(screen.queryByText('Deleted studio')).toBeNull())
  })

  it('shows no Deleted toast on a refused delete', async () => {
    renderDeleting(
      createStructure(async () =>
        Response.json(
          { ok: false, error: { code: 'busy', message: 'In use' } },
          { status: 400 },
        ),
      ),
    )

    act(() => findAction('project.delete')?.run())

    expect(
      await screen.findByText("Couldn't delete studio"),
    ).toBeInTheDocument()
    expect(screen.queryByText('Deleted studio')).toBeNull()
  })
})

describe('a selection', () => {
  beforeEach(() => {
    liveStore.setState({ board: boardWith('brand', 'docs', 'extra') })
  })

  // A delete here raises its toast with no Toaster once it lands, which the next one would draw.
  afterEach(async () => {
    await act(async () => {})
    act(() => toast.close())
  })

  it('deletes the selected projects in one call when the focused one is among them', async () => {
    const { sent, calls } = server({ deleted: ['studio', 'brand', 'docs'] })
    renderHook(() => useProjectActions(focusedProject, { calls }))
    selectProjects(['studio', 'brand', 'docs'])
    focusProject('brand')

    findAction('project.delete')?.run()

    await expect
      .poll(() => sent)
      .toEqual([
        {
          path: '/api/project/delete',
          body: { refs: ['studio', 'brand', 'docs'] },
        },
      ])
  })

  it('names the count as the hint of an act on the selection', () => {
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    selectProjects(['studio', 'brand', 'docs'])
    focusProject('docs')

    expect(
      ['project.delete', 'project.pin', 'project.rename'].map((id) =>
        findAction(id)?.command?.hint?.(),
      ),
    ).toEqual(['3 projects', '3 projects', 'docs'])
  })

  it('acts on the focused project alone when it sits outside the selection', async () => {
    const { sent, calls } = server()
    renderHook(() => useProjectActions(focusedProject, { calls }))
    selectProjects(['studio', 'brand'])
    focusProject('extra')

    findAction('project.delete')?.run()

    await expect
      .poll(() => sent)
      .toEqual([{ path: '/api/project/delete', body: { ref: 'extra' } }])
  })

  it('pins every unpinned one of a mixed selection', () => {
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    focusProject('brand')
    findAction('project.pin')?.run()
    selectProjects(['studio', 'brand', 'docs'])

    findAction('project.pin')?.run()

    expect([...pinnedProjects()].sort()).toEqual(['brand', 'docs', 'studio'])
  })

  it('unpins all only when every one is pinned', () => {
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    selectProjects(['studio', 'brand'])
    focusProject('studio')
    findAction('project.pin')?.run()

    findAction('project.pin')?.run()

    expect([...pinnedProjects()]).toEqual([])
  })

  it('offers neither Archive nor Restore with no project focused', () => {
    renderHook(() => useFolderActions(server().calls))

    expect(
      ['project.archive', 'project.restore'].map((id) => {
        const action = findAction(id)
        return action ? isEnabled(action) : null
      }),
    ).toEqual([false, false])
  })

  it('archives the selection in one call', async () => {
    const { sent, calls } = server([])
    renderHook(() => useFolderActions(calls))
    selectProjects(['studio', 'docs'])
    focusProject('docs')

    findAction('project.archive')?.run()

    await expect
      .poll(() => sent)
      .toEqual([
        {
          path: '/api/project/archive',
          body: { refs: ['studio', 'docs'], archived: true },
        },
      ])
  })
})

describe('the Deleted toast on a selection', () => {
  let undone = 0
  let stopUndo: () => void = () => {}

  beforeEach(() => {
    undone = 0
    stopUndo = registerActions([
      {
        id: 'edit.undo',
        label: 'Undo',
        group: 'edit',
        palette: false,
        keys: ['$mod+KeyZ'],
        enabled: () => liveStore.getState().canWrite,
        run: () => {
          undone++
        },
      },
    ])
    liveStore.setState({
      board: boardWith('brand', 'docs'),
      history: { undo: 0, redo: 0 },
    })
  })

  afterEach(() => {
    stopUndo()
    act(() => toast.close())
    cleanup()
  })

  const deleteThree = async () => {
    renderHook(
      () =>
        useProjectActions(focusedProject, {
          calls: server({ deleted: ['studio', 'brand', 'docs'] }).calls,
        }),
      { wrapper: ({ children }) => createElement(Toaster, null, children) },
    )
    act(() => {
      selectProjects(['studio', 'brand', 'docs'])
      focusProject('studio')
    })
    act(() => findAction('project.delete')?.run())
    await screen.findByText('Deleted 3 projects')
    act(() => liveStore.setState({ history: { undo: 1, redo: 0 } }))
  }

  it('raises one toast naming the count and what they held', async () => {
    await deleteThree()

    expect(screen.getAllByText(/^Deleted/)).toHaveLength(1)
    expect(screen.getByText('3 pages, 3 frames')).toBeInTheDocument()
  })

  it('undoes all of them in one step and puts back their pins', async () => {
    localStorage.setItem(
      'frameboard.home.pins',
      JSON.stringify(['studio', 'docs']),
    )
    await deleteThree()
    expect([...pinnedProjects()]).toEqual([])

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(undone).toBe(1)
    expect([...pinnedProjects()].sort()).toEqual(['docs', 'studio'])
  })

  it('clears the selection once the delete lands', async () => {
    await deleteThree()

    expect(projectStore.getState().selected).toEqual([])
  })
})

describe('deleting a folder', () => {
  let undone = 0
  let stopUndo: () => void = () => {}

  beforeEach(() => {
    undone = 0
    stopUndo = registerActions([
      {
        id: 'edit.undo',
        label: 'Undo',
        group: 'edit',
        palette: false,
        keys: ['$mod+KeyZ'],
        enabled: () => liveStore.getState().canWrite,
        run: () => {
          undone++
        },
      },
    ])
    const board = boardWith('brand', 'docs')
    liveStore.setState({
      board: {
        ...board,
        projects: board.projects.map((project) =>
          project.name === 'studio' ? project : { ...project, group: 'Kept' },
        ),
      },
      history: { undo: 0, redo: 0 },
    })
  })

  afterEach(() => {
    stopUndo()
    act(() => toast.close())
    cleanup()
  })

  it('deletes its projects as one undo step and puts back its pin', async () => {
    localStorage.setItem(
      'frameboard.home.pins',
      JSON.stringify(['folder:kept']),
    )
    const { sent, calls } = server({ deleted: ['brand', 'docs'] })
    renderHook(() => useFolderActions(calls), {
      wrapper: ({ children }) => createElement(Toaster, null, children),
    })
    act(() => focusFolder('kept'))

    act(() => findAction('folder.delete')?.run())
    await screen.findByText('Deleted Kept')
    act(() => liveStore.setState({ history: { undo: 1, redo: 0 } }))

    expect(sent).toEqual([
      {
        path: '/api/folder/remove',
        body: { folders: ['Kept'], refs: ['brand', 'docs'] },
      },
    ])
    expect([...pinnedProjects()]).toEqual([])

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))

    expect(undone).toBe(1)
    expect([...pinnedProjects()]).toEqual(['folder:kept'])
  })

  it('names a selected folder in the hint of a delete that takes it', () => {
    renderHook(() =>
      useProjectActions(focusedProject, { calls: server().calls }),
    )
    act(() => {
      selectCards(['studio', folderCard('kept')])
      focusProject('studio')
    })

    expect(findAction('project.delete')?.command?.hint?.()).toBe(
      'Kept and 1 project',
    )
  })

  it('names the folder and its count as the palette hint', () => {
    renderHook(() => useFolderActions(server().calls))
    focusFolder('kept')

    expect(findAction('folder.delete')?.command?.hint?.()).toBe(
      'Kept, 2 projects',
    )
  })
})
