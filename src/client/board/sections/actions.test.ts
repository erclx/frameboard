import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type Action, registerActions } from '@/client/actions/registry'
import { createLiveStore } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import { CommandPalette } from '@/client/palette/commands'
import { openOverlay } from '@/client/palette/overlay'
import { createThemeStore, flipFrame } from '@/client/theme/store'
import type { SectionRecord } from '@/shared/records/list'
import { frameOf } from '@/test/board'

import { NUDGE_REST_MS } from '../geometry/actions'
import { createModeStore } from '../mode'
import {
  createSelectionStore,
  select,
  selectElement,
  selectSection,
  selectSections,
} from '../selection'
import {
  boxToolStore,
  placeSection,
  sectionActions,
  stopSectionRename,
} from './actions'

const PAGE = 'studio/home'
const A = frameOf('a', { box: { x: 0, y: 0, width: 400, height: 300 } })
const B = frameOf('b', { box: { x: 500, y: 100, width: 200, height: 400 } })
const FLOW: SectionRecord = {
  name: 'flow',
  box: { x: -40, y: -80, width: 800, height: 660 },
  order: 0,
  tone: null,
  frames: ['a', 'b'],
}

/** The calls the actions sent, by name with their arguments, each answering as the server would. */
function fakeCalls() {
  const sent: [string, ...unknown[]][] = []
  const answer =
    <T>(name: string, value: T) =>
    async (...args: unknown[]) => {
      sent.push([name, ...args])
      return value
    }
  const calls = {
    addSection: answer('addSection', FLOW),
    deleteSections: answer('deleteSections', { deleted: ['flow'] }),
  } as unknown as Structure
  return { sent, calls }
}

function setup(
  frames = [A, B],
  {
    sections = [FLOW],
    backend = 'wsl',
  }: { sections?: SectionRecord[]; backend?: string | null } = {},
) {
  const selection = createSelectionStore()
  const mode = createModeStore(1280)
  const live = createLiveStore()
  live.setState({ canWrite: true })
  const { sent, calls } = fakeCalls()
  const writes: unknown[][] = []
  const held: unknown[][] = []
  const copies: unknown[][] = []
  const theme = createThemeStore()
  const actions = sectionActions({
    page: () => PAGE,
    frames: () => frames,
    sections: () => sections,
    selection,
    mode,
    live,
    calls,
    hold: (...args) => {
      held.push(args)
    },
    write: async (...args) => {
      writes.push(args)
      return true
    },
    theme,
    copyImage: async (...args) => {
      copies.push(args)
    },
    copyImages: async (...args) => {
      copies.push(args)
      return { copied: args[1].length, backend: 'wsl' }
    },
    clipboardBackend: () => backend,
  })
  const action = (id: string): Action => {
    const found = actions.find((candidate) => candidate.id === id)
    if (!found) throw new Error(`no action ${id}`)
    return found
  }
  const enabled = (id: string) => action(id).enabled?.() ?? true
  return {
    selection,
    mode,
    live,
    sent,
    writes,
    held,
    copies,
    theme,
    calls,
    action,
    enabled,
  }
}

/** Lets the call a run started answer and its `then` run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('sectionActions', () => {
  afterEach(() => {
    vi.useRealTimers()
    stopSectionRename()
    boxToolStore.setState({ tool: 'frame' })
  })

  it('wraps the selected frames in one padded box and selects it', async () => {
    const { selection, sent, action } = setup()
    select(selection, PAGE, [A.ref, B.ref])

    action('section.wrap').run()
    await settle()

    expect(sent).toEqual([
      ['addSection', PAGE, { x: -40, y: -200, width: 780, height: 740 }],
    ])
    expect(selection.getState()).toMatchObject({
      frames: [],
      sections: ['flow'],
    })
  })

  it('wraps nothing with no frame selected', () => {
    const { enabled } = setup()

    expect(enabled('section.wrap')).toBe(false)
  })

  it('deletes the selected section and keeps its frames', async () => {
    const { selection, sent, action } = setup()
    selectSection(selection, PAGE, 'flow')

    action('section.delete').run()
    await settle()

    expect(sent).toEqual([['deleteSections', PAGE, ['flow']]])
    expect(selection.getState().page).toBeNull()
  })

  it('leaves Delete to the frame while a frame is selected', () => {
    const { selection, enabled } = setup()
    select(selection, PAGE, [A.ref])

    expect([enabled('section.delete'), enabled('section.rename')]).toEqual([
      false,
      false,
    ])
  })

  it('takes nothing while an element is selected', () => {
    const { selection, enabled } = setup()
    selectElement(selection, PAGE, { frame: A.ref, index: 3, hash: 'a' })

    expect(enabled('section.wrap')).toBe(false)
  })

  it.each(['section.wrap', 'section.rename', 'section.delete', 'tool.section'])(
    'greys out %s in a read-only tab',
    (id) => {
      const { selection, live, enabled } = setup()
      select(selection, PAGE, [A.ref])
      selectSection(selection, PAGE, 'flow')
      live.setState({ canWrite: false })

      expect(enabled(id)).toBe(false)
    },
  )

  it('is found in the palette by the word group', async () => {
    const { selection, action } = setup()
    select(selection, PAGE, [A.ref])
    const unregister = registerActions([action('section.wrap')])
    render(createElement(CommandPalette))
    act(() => openOverlay('commands'))

    await userEvent.type(await screen.findByRole('combobox'), 'group')

    expect(
      await screen.findByRole('option', { name: /^Wrap frames in a section/ }),
    ).toBeInTheDocument()
    act(() => openOverlay(null))
    unregister()
  })

  it('copies the selected section as one image, a flipped frame in its own theme', () => {
    const { selection, theme, copies, action } = setup()
    selectSection(selection, PAGE, 'flow')
    flipFrame(B.ref, theme)

    action('section.copyPng').run()

    expect(copies).toEqual([
      [{ page: PAGE, name: 'flow', flipped: [B.ref] }, 'light'],
    ])
  })

  it('copies no section whose every frame is hidden', () => {
    const { selection, enabled } = setup([
      { ...A, hidden: true },
      { ...B, hidden: true },
    ])
    selectSection(selection, PAGE, 'flow')

    expect(enabled('section.copyPng')).toBe(false)
  })

  it('copies a section in a read-only tab', () => {
    const { selection, live, enabled } = setup()
    selectSection(selection, PAGE, 'flow')
    live.setState({ canWrite: false })

    expect(enabled('section.copyPng')).toBe(true)
  })

  it('leaves the copy key to the frames while frames are selected', () => {
    const { selection, enabled } = setup()
    select(selection, PAGE, [A.ref])

    expect(enabled('section.copyPng')).toBe(false)
  })

  it('nudges the selected section with its frames in one write once the keys rest', () => {
    vi.useFakeTimers()
    const { selection, writes, action } = setup()
    selectSection(selection, PAGE, 'flow')

    action('section.nudgeRightFar').run()
    action('section.nudgeRight').run()
    const before = writes.length
    vi.advanceTimersByTime(NUDGE_REST_MS)

    expect(before).toBe(0)
    expect(writes).toEqual([
      [
        PAGE,
        {
          [A.ref]: { ...A.box, x: 11 },
          [B.ref]: { ...B.box, x: 511 },
        },
        { [A.ref]: A.box, [B.ref]: B.box },
        undefined,
        {
          boxes: { flow: { ...FLOW.box, x: -29 } },
          expected: { flow: FLOW.box },
        },
      ],
    ])
  })

  it('draws each press of a nudge before the run is sent', () => {
    vi.useFakeTimers()
    const { selection, held, action } = setup([A])
    selectSection(selection, PAGE, 'flow')

    action('section.nudgeUp').run()

    expect(held).toEqual([
      [
        { [A.ref]: { ...A.box, y: -1 } },
        { page: PAGE, boxes: { flow: { ...FLOW.box, y: -81 } } },
      ],
    ])
  })

  describe('with several selected', () => {
    const LEFT = { ...FLOW, name: 'left', frames: ['a'] }
    const RIGHT = {
      ...FLOW,
      name: 'right',
      box: { ...FLOW.box, x: 900 },
      frames: ['b'],
    }
    const EMPTY = { ...FLOW, name: 'empty', frames: [] }

    function selecting(names: string[], options: { backend?: null } = {}) {
      const board = setup([A, B], {
        sections: [LEFT, RIGHT, EMPTY],
        ...options,
      })
      selectSections(board.selection, PAGE, names)
      return board
    }

    it('deletes them all in one call and selects nothing', async () => {
      const { selection, sent, action } = selecting(['right', 'left'])

      action('section.delete').run()
      await settle()

      expect(sent).toEqual([['deleteSections', PAGE, ['left', 'right']]])
      expect(selection.getState().page).toBeNull()
    })

    it('renames none', () => {
      const { enabled } = selecting(['left', 'right'])

      expect(enabled('section.rename')).toBe(false)
    })

    it('nudges them all with their frames in one write', () => {
      vi.useFakeTimers()
      const { writes, action } = selecting(['left', 'right'])

      action('section.nudgeDown').run()
      vi.advanceTimersByTime(NUDGE_REST_MS)

      expect(writes).toEqual([
        [
          PAGE,
          { [A.ref]: { ...A.box, y: 1 }, [B.ref]: { ...B.box, y: 101 } },
          { [A.ref]: A.box, [B.ref]: B.box },
          undefined,
          {
            boxes: {
              left: { ...LEFT.box, y: -79 },
              right: { ...RIGHT.box, y: -79 },
            },
            expected: { left: LEFT.box, right: RIGHT.box },
          },
        ],
      ])
    })

    it('writes the open run before one added to them nudges', () => {
      vi.useFakeTimers()
      const { selection, writes, action } = selecting(['left'])
      const moved = () =>
        writes.map((args) => (args[4] as { boxes: object }).boxes)

      action('section.nudgeDown').run()
      selectSections(selection, PAGE, ['left', 'right'])
      action('section.nudgeDown').run()

      expect(moved().map((boxes) => Object.keys(boxes))).toEqual([['left']])
    })

    it('nudges none while one of them holds a locked frame', () => {
      const { selection, enabled } = setup([A, { ...B, locked: true }], {
        sections: [LEFT, RIGHT],
      })
      selectSections(selection, PAGE, ['left', 'right'])

      expect(enabled('section.nudgeLeft')).toBe(false)
    })

    it('copies one image of each, naming the frames shown in another theme', () => {
      const { theme, copies, action } = selecting(['left', 'right'])
      flipFrame(B.ref, theme)

      action('section.copyPng').run()

      expect(copies).toEqual([
        [PAGE, ['left', 'right'], 'light', { [B.ref]: 'dark' }],
      ])
    })

    it('copies the one that holds a visible frame as a single image', () => {
      const { copies, action } = selecting(['left', 'empty'], { backend: null })

      action('section.copyPng').run()

      expect(copies).toEqual([
        [{ page: PAGE, name: 'left', flipped: [] }, 'light'],
      ])
    })

    it('says why none are copied where the clipboard takes one image', () => {
      const { enabled, action } = selecting(['left', 'right'], {
        backend: null,
      })

      expect([
        enabled('section.copyPng'),
        action('section.copyPng').disabledReason?.(),
      ]).toEqual([false, 'This system copies one section at a time'])
    })

    it('says why none are copied from a read-only tab', () => {
      const { live, enabled, action } = selecting(['left', 'right'])
      live.setState({ canWrite: false })

      expect([
        enabled('section.copyPng'),
        action('section.copyPng').disabledReason?.(),
      ]).toEqual([false, 'A read-only tab copies one section at a time'])
    })
  })

  it('leaves the arrows to the frames while frames are selected', () => {
    const { selection, enabled } = setup()
    select(selection, PAGE, [A.ref])

    expect(enabled('section.nudgeLeft')).toBe(false)
  })

  it('turns the Section tool on and shows it in the Frame slot', () => {
    const { mode, action } = setup()
    mode.setState({ mode: 'play' })

    action('tool.section').run()

    expect([mode.getState(), boxToolStore.getState().tool]).toMatchObject([
      { mode: 'edit', tool: 'section' },
      'section',
    ])
  })
})

describe('placeSection', () => {
  it('draws the clicked size from the point, selects it, and returns to Move', async () => {
    const selection = createSelectionStore()
    const mode = createModeStore(1280)
    mode.setState({ tool: 'section' })
    const { sent, calls } = fakeCalls()

    await placeSection(PAGE, { x: 10.4, y: 20.6 }, { calls, selection, mode })

    expect([sent, mode.getState().tool, selection.getState().sections]).toEqual(
      [
        [['addSection', PAGE, { x: 10, y: 21, width: 800, height: 600 }]],
        'move',
        ['flow'],
      ],
    )
  })
})
