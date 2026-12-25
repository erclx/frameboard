import '../../styles.css'

import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/client/components/ui/tooltip'
import { liveStore } from '@/client/live/store'
import { frameTheme, themeStore } from '@/client/theme/store'
import type { TreeElement } from '@/shared/records/elements'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'
import { frameOf } from '@/test/board'

import { useBoardActions } from '../board-actions'
import { useCompareActions } from '../changes/compare'
import type { NestOption, OutdentOption } from '../chrome/reorder'
import { trees } from '../element/tree'
import type { Box } from '../geometry/box'
import { hoverElement, hoverStore } from '../hover'
import { useMenuActions } from '../menus/actions'
import { modeStore } from '../mode'
import { enteredStore, leaveFrame } from '../play/entered'
import { useSectionActions } from '../sections/actions'
import {
  clear,
  select,
  selectElement,
  selectionStore,
  selectSections,
} from '../selection'
import { useStructureActions } from '../structure/actions'
import { attachCanvas } from '../view'
import { LayersList } from './layers-list'
import { leftTabStore } from './tab-store'

/** The drop options each row last handed the reorder hook, by its list and place. */
const rowDrops = vi.hoisted(
  () => new Map<string, { nest?: NestOption; outdent?: OutdentOption }>(),
)

vi.mock('../chrome/reorder', async (original) => {
  const real = await original<typeof import('../chrome/reorder')>()
  return {
    ...real,
    useReorderRow: (
      ...args: Parameters<typeof real.useReorderRow>
    ): ReturnType<typeof real.useReorderRow> => {
      const [, { list, index, nest, outdent }] = args
      rowDrops.set(`${list}#${index}`, { nest, outdent })
      return real.useReorderRow(...args)
    },
  }
})

const HERO = frameOf('hero', {
  box: { x: 2000, y: 0, width: 390, height: 844 },
})
const ABOUT = frameOf('about')

/** A canvas showing the top left 800 by 600, recording each box it centers. */
function attachView() {
  const centered: Box[] = []
  const detach = attachCanvas(
    {
      zoomBy: () => {},
      zoomTo: () => {},
      fit: () => {},
      fitTo: () => {},
      panBy: () => {},
      centerOn: (box) => centered.push(box),
      visible: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    },
    'studio/home',
  )
  return { centered, detach }
}

function renderList() {
  render(
    <TooltipProvider>
      <LayersList frames={[ABOUT, HERO]} />
    </TooltipProvider>,
  )
}

/** An element at the top of its frame, named and shaped as `edit` reads a heading. */
function elementOf(index: number, name: string): TreeElement {
  return {
    index,
    parent: null,
    tag: 'h1',
    name,
    textOnly: true,
    layout: 'block',
    round: false,
    placed: false,
  }
}

/** Holds hero's tree entry as the server's answer left it, ready with these elements or still loading. */
function holdTree(
  elements: TreeElement[] | 'loading',
  hash: string = 'a'.repeat(64),
) {
  act(() =>
    trees.store.setState({
      byRef: {
        [HERO.ref]:
          elements === 'loading'
            ? { status: 'loading', version: 0 }
            : {
                status: 'ready',
                version: 0,
                tree: { ref: HERO.ref, hash, elements },
              },
      },
    }),
  )
}

// Open rows outlive a mount, so each test starts with none.
afterEach(() => {
  act(() => leftTabStore.setState({ open: {} }))
})

describe("a frame's element rows across a re-read", () => {
  afterEach(() => {
    act(() => trees.store.setState({ byRef: {} }))
  })

  it('keeps the rows mounted while the tree is read again', async () => {
    holdTree([elementOf(6, 'Headline')])
    renderList()
    await userEvent.click(
      screen.getByRole('button', { name: 'Show the elements of hero' }),
    )
    const row = within(
      screen.getByRole('list', { name: 'Elements of hero' }),
    ).getByText('Headline')

    holdTree('loading')

    expect(
      within(screen.getByRole('list', { name: 'Elements of hero' })).getByText(
        'Headline',
      ),
    ).toBe(row)
    expect(screen.queryByText('Reading elements')).toBeNull()
  })

  it('drops a row the new tree no longer holds', async () => {
    holdTree([elementOf(6, 'Headline'), elementOf(7, 'Footer')])
    renderList()
    await userEvent.click(
      screen.getByRole('button', { name: 'Show the elements of hero' }),
    )
    holdTree('loading')

    holdTree([elementOf(6, 'Headline')])

    expect(
      within(
        screen.getByRole('list', { name: 'Elements of hero' }),
      ).queryByText('Footer'),
    ).toBeNull()
  })

  it('says it is reading on a first read', async () => {
    holdTree('loading')
    renderList()

    await userEvent.click(
      screen.getByRole('button', { name: 'Show the elements of hero' }),
    )

    expect(screen.getByText('Reading elements')).toBeVisible()
  })
})

describe("an element row's eye and lock", () => {
  /** The body of each edit the rows sent, each answered as written. */
  let sent: unknown[]
  const hash = 'a'.repeat(64)

  beforeEach(() => {
    sent = []
    act(() => liveStore.setState({ canWrite: true }))
    vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
      if (url === '/api/frames/edit') {
        sent.push(JSON.parse(String(init?.body)))
      }
      return Response.json({
        ok: true,
        data: { ref: HERO.ref, index: 6, indexes: [6], hash, elements: [] },
      })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    act(() => liveStore.setState({ canWrite: false }))
    act(() => trees.store.setState({ byRef: {} }))
  })

  /** Opens hero's rows, hero holding these elements. */
  async function open(elements: TreeElement[]) {
    holdTree(elements)
    renderList()
    await userEvent.click(
      screen.getByRole('button', { name: 'Show the elements of hero' }),
    )
  }

  it('hides the element it is pressed on', async () => {
    await open([elementOf(6, 'Headline')])

    await userEvent.click(screen.getByRole('button', { name: 'Hide Headline' }))

    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      ref: HERO.ref,
      hash: 'a'.repeat(64),
      edits: [{ index: 6, change: { kind: 'hidden', value: true } }],
    })
  })

  it('shows a hidden element again', async () => {
    await open([{ ...elementOf(6, 'Headline'), hidden: true }])

    await userEvent.click(screen.getByRole('button', { name: 'Show Headline' }))

    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      edits: [{ index: 6, change: { kind: 'hidden', value: false } }],
    })
  })

  it('locks the element in its file', async () => {
    await open([elementOf(6, 'Headline')])

    await userEvent.click(screen.getByRole('button', { name: 'Lock Headline' }))

    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      edits: [
        {
          index: 6,
          change: { kind: 'attribute', name: 'data-locked', value: '' },
        },
      ],
    })
  })

  it('unlocks a locked element', async () => {
    await open([{ ...elementOf(6, 'Headline'), locked: true }])

    await userEvent.click(
      screen.getByRole('button', { name: 'Unlock Headline' }),
    )

    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      edits: [
        {
          index: 6,
          change: { kind: 'attribute', name: 'data-locked', remove: true },
        },
      ],
    })
  })

  it('shows its state and takes no press in a tab that may not write', async () => {
    act(() => liveStore.setState({ canWrite: false }))
    await open([{ ...elementOf(6, 'Headline'), hidden: true, locked: true }])

    const eye = screen.getByRole('button', { name: 'Show Headline' })
    const lock = screen.getByRole('button', { name: 'Unlock Headline' })

    expect(
      [eye, lock].map((button) => getComputedStyle(button).opacity),
    ).toEqual(['1', '1'])
    expect(eye).toBeDisabled()
    expect(lock).toBeDisabled()
  })

  it('draws only on the row hover or focus while both are off', async () => {
    await open([elementOf(6, 'Headline')])
    const eye = screen.getByRole('button', { name: 'Hide Headline' })
    act(() => (document.activeElement as HTMLElement | null)?.blur())
    await userEvent.unhover(eye)
    expect(getComputedStyle(eye).opacity).toBe('0')

    act(() => eye.focus())

    expect(getComputedStyle(eye).opacity).toBe('1')
  })

  it('dims a hidden parent and what it holds, and not its sibling', async () => {
    await open([
      { ...elementOf(6, 'Card'), textOnly: false, hidden: true },
      { ...elementOf(7, 'Title'), parent: 6 },
      elementOf(8, 'Footer'),
    ])
    await userEvent.click(
      screen.getByRole('button', { name: 'Show what Card holds' }),
    )

    const rows = within(
      screen.getByRole('list', { name: 'Elements of hero' }),
    ).getAllByRole('listitem')

    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Card, hidden',
      'Title, hidden',
      null,
    ])
    const [card, title, footer] = rows.map((row) => getComputedStyle(row).color)
    expect(title).toBe(card)
    expect(footer).not.toBe(card)
    expect(screen.getByRole('button', { name: 'Hide Title' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })
})

describe("an element row's hover", () => {
  const hash = 'a'.repeat(64)
  const headline = { frame: HERO.ref, index: 6, hash }

  afterEach(() => {
    act(() => hoverElement(null))
    act(() => trees.store.setState({ byRef: {} }))
  })

  /** Opens hero's rows, a headline over a footer, answering the row for each. */
  async function open() {
    holdTree([elementOf(6, 'Headline'), elementOf(7, 'Footer')], hash)
    renderList()
    await userEvent.click(
      screen.getByRole('button', { name: 'Show the elements of hero' }),
    )
    const [row, other] = within(
      screen.getByRole('list', { name: 'Elements of hero' }),
    ).getAllByRole('listitem')
    if (!row || !other) throw new Error('expected two rows')
    return { row, other }
  }

  it('marks its element while the pointer rests on it', async () => {
    const { row } = await open()

    await userEvent.hover(row)

    expect(hoverStore.getState().element).toEqual(headline)
  })

  it('lets the mark go when the pointer leaves', async () => {
    const { row } = await open()
    await userEvent.hover(row)

    await userEvent.unhover(row)

    expect(hoverStore.getState().element).toBeNull()
  })

  it('marks nothing while a button is held, as a drag passing over it', async () => {
    const { row, other } = await open()

    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: other },
      { target: row },
    ])

    expect(hoverStore.getState().element).toBeNull()
  })

  it('lets the mark go on a press, which may start a drag', async () => {
    const { row } = await open()
    await userEvent.hover(row)

    await userEvent.pointer({ keys: '[MouseLeft>]', target: row })

    expect(hoverStore.getState().element).toBeNull()
  })

  it('tints the row of an element hovered elsewhere', async () => {
    const { row, other } = await open()
    const resting = getComputedStyle(row).backgroundColor

    act(() => hoverElement(headline))

    expect(getComputedStyle(row).backgroundColor).not.toBe(resting)
    expect(getComputedStyle(other).backgroundColor).toBe(resting)
  })

  it('keeps the selected tint on a hovered row', async () => {
    const { row } = await open()
    act(() => selectElement(selectionStore, 'studio/home', headline))
    const selected = getComputedStyle(row).backgroundColor

    act(() => hoverElement(headline))

    expect(getComputedStyle(row).backgroundColor).toBe(selected)
    act(() => clear(selectionStore))
  })
})

describe('a layers row in Play', () => {
  let detach = () => {}

  beforeEach(() => {
    modeStore.setState({ mode: 'play' })
  })

  afterEach(() => {
    detach()
    leaveFrame()
    clear(selectionStore)
    modeStore.setState({ mode: 'edit', tool: 'move' })
  })

  it('enters its frame', async () => {
    detach = attachView().detach
    renderList()

    await userEvent.click(screen.getByRole('button', { name: 'Select hero' }))

    expect(enteredStore.getState().ref).toBe(HERO.ref)
  })

  it('brings its frame into view', async () => {
    const view = attachView()
    detach = view.detach
    renderList()

    await userEvent.click(screen.getByRole('button', { name: 'Select hero' }))

    expect(view.centered).toEqual([HERO.box])
  })

  it('writes no selection', async () => {
    detach = attachView().detach
    renderList()

    await userEvent.click(screen.getByRole('button', { name: 'Select hero' }))

    expect(selectionStore.getState().frames).toEqual([])
  })
})

describe('a layers row picked with a modifier key', () => {
  const [A, B, C, D, E] = ['a', 'b', 'c', 'd', 'e'].map((name) => frameOf(name))
  /** Bottom of the stack first, as the server sends them, so Layers lists a to e. */
  const FRAMES = [E, D, C, B, A].flatMap((frame) => (frame ? [frame] : []))
  const section = (name: string, frames: string[]): SectionRecord => ({
    name,
    box: { x: 0, y: 0, width: 100, height: 100 },
    order: 0,
    tone: null,
    frames,
  })
  let detach = () => {}

  afterEach(() => {
    detach()
    clear(selectionStore)
  })

  function renderRows(
    frames: readonly FrameRecord[] = FRAMES,
    sections: readonly SectionRecord[] = [],
  ) {
    detach = attachView().detach
    render(
      <TooltipProvider>
        <LayersList frames={frames} sections={sections} />
      </TooltipProvider>,
    )
  }

  const row = (name: string) =>
    screen.getByRole('button', { name: `Select ${name}` })
  const selected = () => [...selectionStore.getState().frames].sort()
  const refs = (...names: string[]) =>
    names.map((name) => `studio/home/${name}`)

  async function clickWith(key: string, name: string) {
    const user = userEvent.setup()
    await user.keyboard(`{${key}>}`)
    await user.click(row(name))
    await user.keyboard(`{/${key}}`)
  }

  it('selects every row from the anchor forward to a Shift-clicked row', async () => {
    renderRows()
    await userEvent.click(row('b'))

    await clickWith('Shift', 'd')

    expect(selected()).toEqual(refs('b', 'c', 'd'))
  })

  it('selects every row from the anchor back to a Shift-clicked row', async () => {
    renderRows()
    await userEvent.click(row('d'))

    await clickWith('Shift', 'a')

    expect(selected()).toEqual(refs('a', 'b', 'c', 'd'))
  })

  it('spans from the same anchor on a second Shift-click', async () => {
    renderRows()
    await userEvent.click(row('c'))
    await clickWith('Shift', 'e')

    await clickWith('Shift', 'a')

    expect(selected()).toEqual(refs('a', 'b', 'c'))
  })

  it('spans across a section into the rows below it', async () => {
    renderRows(FRAMES, [section('Top', ['a', 'b'])])
    await userEvent.click(row('a'))

    await clickWith('Shift', 'd')

    expect(selected()).toEqual(refs('a', 'b', 'c', 'd'))
  })

  it('leaves out a collapsed section and a hidden frame', async () => {
    const hidden = FRAMES.map((frame) =>
      frame.name === 'd' ? { ...frame, hidden: true } : frame,
    )
    // Bottom first, so Layers lists Top then Mid.
    renderRows(hidden, [section('Mid', ['c']), section('Top', ['a', 'b'])])
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide the frames of Mid' }),
    )
    await userEvent.click(row('b'))

    await clickWith('Shift', 'e')

    expect(selected()).toEqual(refs('b', 'e'))
  })

  it('spans from a row clicked just before, ahead of the next render', () => {
    renderRows()

    act(() => {
      row('b').click()
      row('d').dispatchEvent(
        new MouseEvent('click', { bubbles: true, shiftKey: true }),
      )
    })

    expect(selected()).toEqual(refs('b', 'c', 'd'))
  })

  it('selects a Shift-clicked row alone with nothing selected', async () => {
    renderRows()

    await clickWith('Shift', 'c')

    expect(selected()).toEqual(refs('c'))
  })

  it.each(['Control', 'Meta'])(
    'adds one row and takes it out again on %s-click',
    async (key) => {
      renderRows()
      await userEvent.click(row('a'))

      await clickWith(key, 'c')
      const added = selected()
      await clickWith(key, 'a')

      expect(added).toEqual(refs('a', 'c'))
      expect(selected()).toEqual(refs('c'))
    },
  )
})

describe('a section row picked with a modifier key', () => {
  const FRAMES = ['f', 'e', 'd', 'c', 'b', 'a'].map((name) => frameOf(name))
  const section = (name: string, frames: string[]): SectionRecord => ({
    name,
    box: { x: 0, y: 0, width: 100, height: 100 },
    order: 0,
    tone: null,
    frames,
  })
  /** Bottom first, so Layers lists Top, then a loose frame, Mid, and Low. */
  const SECTIONS = [
    section('Low', ['e', 'f']),
    section('Mid', ['d']),
    section('Top', ['a', 'b']),
  ]
  let detach = () => {}

  afterEach(() => {
    detach()
    clear(selectionStore)
  })

  function renderRows() {
    detach = attachView().detach
    render(
      <TooltipProvider>
        <LayersList frames={FRAMES} sections={SECTIONS} />
      </TooltipProvider>,
    )
  }

  const row = (name: string) =>
    screen.getByRole('button', { name: `Select section ${name}` })
  const selected = () =>
    [...(selectionStore.getState().sections ?? [])].toSorted()

  async function clickWith(key: string, name: string) {
    const user = userEvent.setup()
    await user.keyboard(`{${key}>}`)
    await user.click(row(name))
    await user.keyboard(`{/${key}}`)
  }

  it('selects every section to a Shift-clicked one, and no frame between', async () => {
    renderRows()
    await userEvent.click(row('Top'))

    await clickWith('Shift', 'Low')

    expect(selected()).toEqual(['Low', 'Mid', 'Top'])
    expect(selectionStore.getState().frames).toEqual([])
  })

  it('spans from the same section on a second Shift-click', async () => {
    renderRows()
    await userEvent.click(row('Mid'))
    await clickWith('Shift', 'Low')

    await clickWith('Shift', 'Top')

    expect(selected()).toEqual(['Mid', 'Top'])
  })

  it('selects a Shift-clicked section alone while frames are selected', async () => {
    renderRows()
    await userEvent.click(screen.getByRole('button', { name: 'Select a' }))

    await clickWith('Shift', 'Low')

    expect([selected(), selectionStore.getState().frames]).toEqual([
      ['Low'],
      [],
    ])
  })

  it.each(['Control', 'Meta'])(
    'adds one section and takes it out again on %s-click',
    async (key) => {
      renderRows()
      await userEvent.click(row('Top'))

      await clickWith(key, 'Low')
      const added = selected()
      await clickWith(key, 'Top')

      expect([added, selected()]).toEqual([['Low', 'Top'], ['Low']])
    },
  )

  it('keeps the selected sections when the menu opens on one of them', async () => {
    renderRows()
    act(() => selectSections(selectionStore, 'studio/home', ['Top', 'Low']))

    await userEvent.pointer({ keys: '[MouseRight]', target: row('Low') })

    const menu = within(await screen.findByRole('menu'))
    expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('2 sections')
    expect(selected()).toEqual(['Low', 'Top'])
  })
})

describe("a frame row's menu", () => {
  const A = frameOf('a')
  const B = frameOf('b')
  const SKETCH = frameOf('sketch', { hidden: true })
  const FRAMES = [A, B, SKETCH]
  let detach = () => {}

  beforeEach(() => {
    liveStore.setState({ canWrite: true })
    themeStore.setState({ choice: 'light', flipped: new Set() })
  })

  afterEach(() => {
    detach()
    clear(selectionStore)
    liveStore.setState({ canWrite: false })
    themeStore.setState({ choice: 'light', flipped: new Set() })
  })

  /** The list beside the board's registered actions, as the board screen mounts them. */
  function Board() {
    useBoardActions()
    useStructureActions('studio/home', FRAMES)
    useSectionActions('studio/home', FRAMES, [])
    useCompareActions()
    useMenuActions('studio/home', FRAMES, () => null)
    return (
      <TooltipProvider>
        <LayersList frames={FRAMES} />
      </TooltipProvider>
    )
  }

  async function openMenu(name: string, selected: FrameRecord[] = []) {
    detach = attachView().detach
    render(<Board />)
    act(() =>
      select(
        selectionStore,
        'studio/home',
        selected.map(({ ref }) => ref),
      ),
    )
    await userEvent.pointer({
      keys: '[MouseRight]',
      target: screen.getByRole('button', { name: `Select ${name}` }),
    })
    return within(await screen.findByRole('menu'))
  }

  type Menu = Awaited<ReturnType<typeof openMenu>>
  const labels = (menu: Menu) =>
    menu
      .getAllByRole('menuitem')
      .map((item) => item.firstChild?.textContent ?? '')
  const live = (menu: Menu) =>
    menu
      .getAllByRole('menuitem')
      .filter((item) => item.getAttribute('aria-disabled') !== 'true')
      .map((item) => item.firstChild?.textContent ?? '')

  it("lists the canvas menu's items but Add a note, led by Zoom to frame", async () => {
    const menu = await openMenu('a')

    expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('Frame')
    expect(labels(menu)).toEqual([
      'Zoom to frame',
      'Copy',
      'Cut',
      'Copy as PNG',
      'Duplicate',
      'Wrap in section',
      'Rename',
      'Resize to fit',
      'Compare with before',
      'Hide',
      'Lock',
      'Flip to dark',
      'Delete',
    ])
  })

  it('counts several selected frames and greys what takes one', async () => {
    const menu = await openMenu('b', [A, B])

    expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('2 frames')
    expect(live(menu)).toEqual([
      'Zoom to frames',
      'Copy',
      'Cut',
      'Copy as PNG',
      'Duplicate',
      'Wrap in section',
      'Hide',
      'Lock',
      'Flip to dark',
      'Delete',
    ])
  })

  it('greys all but Rename on a hidden frame, whatever else is selected', async () => {
    const menu = await openMenu('sketch', [A, B])

    expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('Frame')
    expect(live(menu)).toEqual(['Rename'])
  })

  it('reads the theme of a second row whose menu opens over the first', async () => {
    themeStore.setState({ flipped: new Set([B.ref]) })
    await openMenu('a', [A, B])
    const first = screen.getByRole('menu')
    const second = document.querySelector('[aria-label="Select b"]')
    if (!second) throw new Error('no row b')

    await userEvent.pointer({ keys: '[MouseRight]', target: second })
    // The first menu lets go of its place as it finishes closing.
    await expect.poll(() => first.isConnected).toBe(false)

    expect(
      within(await screen.findByRole('menu')).getByText(/^Flip to/),
    ).toHaveTextContent('Flip to light')
  })

  it('flips every selected frame off the theme of the row it opened on', async () => {
    themeStore.setState({ flipped: new Set([B.ref]) })
    const menu = await openMenu('b', [A, B])

    await userEvent.click(menu.getByRole('menuitem', { name: 'Flip to light' }))

    expect([frameTheme(A.ref), frameTheme(B.ref)]).toEqual(['light', 'light'])
  })
})

describe('the layers search', () => {
  const CARD = frameOf('card')
  const CHART = frameOf('chart')
  const LOGIN = frameOf('login')
  /** Bottom of the stack first, as the server sends them, so Layers lists card, chart, login. */
  const FRAMES = [LOGIN, CHART, CARD]
  const section = (name: string, frames: string[]): SectionRecord => ({
    name,
    box: { x: 0, y: 0, width: 100, height: 100 },
    order: 0,
    tone: null,
    frames,
  })

  afterEach(() => {
    act(() => trees.store.setState({ byRef: {} }))
  })

  function renderRows(sections: readonly SectionRecord[] = []) {
    render(
      <TooltipProvider>
        <LayersList frames={FRAMES} sections={sections} />
      </TooltipProvider>,
    )
  }

  async function search(query: string) {
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Search layers' }))
    await user.type(
      screen.getByRole('textbox', { name: 'Search layers' }),
      query,
    )
    return user
  }

  /** The names of the frame and element rows shown, sections left out. */
  const rowNames = () =>
    screen
      .queryAllByRole('button', { name: /^Select (?!section )/ })
      .map((button) => button.getAttribute('aria-label'))

  it('keeps the frames whose name matches', async () => {
    renderRows()

    await search('ca')

    expect(rowNames()).toEqual(['Select card'])
  })

  it("keeps a section's every frame when the section's name matches", async () => {
    renderRows([section('Charts', ['chart', 'login'])])

    await search('charts')

    expect(rowNames()).toEqual(['Select chart', 'Select login'])
  })

  it('lists no elements under a frame kept for its section alone', async () => {
    renderRows([section('Charts', ['chart', 'login'])])

    await search('charts')

    expect(screen.queryByRole('list', { name: /^Elements of / })).toBeNull()
    expect(screen.queryByText('Reading elements')).toBeNull()
  })

  it('keeps a section holding a matching frame, with that frame alone', async () => {
    renderRows([section('Auth', ['chart', 'login'])])

    await search('log')

    expect(screen.getByRole('listitem', { name: 'Section Auth' })).toBeVisible()
    expect(rowNames()).toEqual(['Select login'])
  })

  it('opens a collapsed section holding a match', async () => {
    renderRows([section('Auth', ['login'])])
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide the frames of Auth' }),
    )

    await search('login')

    expect(rowNames()).toEqual(['Select login'])
  })

  it('keeps a frame whose held tree holds a matching element, listing it', async () => {
    act(() =>
      trees.store.setState({
        byRef: {
          [LOGIN.ref]: {
            status: 'ready',
            version: 0,
            tree: {
              ref: LOGIN.ref,
              hash: 'a'.repeat(64),
              elements: [elementOf(1, 'Sign in button'), elementOf(2, 'Logo')],
            },
          },
        },
      }),
    )
    renderRows()

    await search('sign')

    expect(rowNames()).toEqual(['Select login'])
    expect(
      within(screen.getByRole('list', { name: 'Elements of login' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Sign in button'])
  })

  it('matches no element in a tree not held yet', async () => {
    renderRows()

    await search('sign')

    expect(rowNames()).toEqual([])
  })

  it('says so when nothing matches', async () => {
    renderRows()

    await search('zzz')

    expect(screen.getByText('No layers on this page match zzz')).toBeVisible()
  })

  it('clears the search and closes the field on Esc', async () => {
    renderRows()
    const user = await search('ca')

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('textbox', { name: 'Search layers' })).toBeNull()
    expect(rowNames()).toEqual(['Select card', 'Select chart', 'Select login'])
  })

  describe('over nested elements', () => {
    /** Login holds a Container holding a Rectangle, beside a Voice that matches nothing. */
    function holdNested() {
      act(() =>
        trees.store.setState({
          byRef: {
            [LOGIN.ref]: {
              status: 'ready',
              version: 0,
              tree: {
                ref: LOGIN.ref,
                hash: 'a'.repeat(64),
                elements: [
                  { ...elementOf(1, 'Container'), tag: 'div', textOnly: false },
                  {
                    ...elementOf(2, 'Rectangle'),
                    parent: 1,
                    tag: 'div',
                    textOnly: false,
                  },
                  elementOf(3, 'Voice'),
                ],
              },
            },
          },
        }),
      )
    }

    const elementRows = () =>
      within(screen.getByRole('list', { name: 'Elements of login' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent)

    it('shows the path to a match in a collapsed frame', async () => {
      holdNested()
      renderRows()

      await search('rect')

      expect(elementRows()).toEqual(['Container', 'Rectangle'])
    })

    it('shows the path alone in a frame that was open', async () => {
      holdNested()
      renderRows()
      await userEvent.click(
        screen.getByRole('button', { name: 'Show the elements of login' }),
      )

      await search('rect')

      expect(elementRows()).toEqual(['Container', 'Rectangle'])
    })

    it('mutes the ancestor and marks the match alone', async () => {
      holdNested()
      renderRows()

      await search('rect')

      const container = screen.getByText('Container')
      const match = screen.getByText('Rect')
      expect(container.querySelector('mark')).toBeNull()
      expect(match.tagName).toBe('MARK')
      expect(getComputedStyle(container).color).not.toBe(
        getComputedStyle(match.parentElement as HTMLElement).color,
      )
    })

    it('lists no elements under an open frame kept for its name alone', async () => {
      holdNested()
      renderRows()
      await userEvent.click(
        screen.getByRole('button', { name: 'Show the elements of login' }),
      )

      await search('login')

      expect(
        screen.queryByRole('list', { name: 'Elements of login' }),
      ).toBeNull()
    })

    it('brings an open frame back as it was once the search clears', async () => {
      holdNested()
      renderRows()
      await userEvent.click(
        screen.getByRole('button', { name: 'Show the elements of login' }),
      )
      const user = await search('rect')

      await user.keyboard('{Escape}')

      expect(elementRows()).toEqual(['Container', 'Voice'])
    })
  })

  it('marks the matching part of a name', async () => {
    renderRows()

    await search('ar')

    expect(
      screen.getByRole('button', { name: 'Select card' }).querySelector('mark')
        ?.textContent,
    ).toBe('ar')
  })
})

describe('a layers row dragged from a frame whose name extends this one', () => {
  const HERO2 = frameOf('hero2')
  /** A Container holding a Rectangle, as each of hero and hero2 hold them. */
  const NESTED: TreeElement[] = [
    { ...elementOf(1, 'Container'), tag: 'div', textOnly: false },
    { ...elementOf(2, 'Rectangle'), parent: 1, tag: 'div', textOnly: false },
  ]
  const hash = 'a'.repeat(64)
  /** hero2's Rectangle row, as a drag from it carries. */
  const fromHero2 = { list: 'elements\nstudio/home/hero2\n1', index: 0 }
  /** hero's own Rectangle row, as a drag from it carries. */
  const fromHero = { list: 'elements\nstudio/home/hero\n1', index: 0 }

  beforeEach(() => {
    act(() =>
      trees.store.setState({
        byRef: Object.fromEntries(
          [HERO, HERO2].map((frame) => [
            frame.ref,
            {
              status: 'ready',
              version: 0,
              tree: { ref: frame.ref, hash, elements: NESTED },
            },
          ]),
        ),
      }),
    )
    // A selected Rectangle opens hero's rows down to it.
    act(() =>
      selectElement(selectionStore, 'studio/home', {
        frame: HERO.ref,
        index: 2,
        hash,
      }),
    )
    render(
      <TooltipProvider>
        <LayersList frames={[HERO2, HERO]} />
      </TooltipProvider>,
    )
  })

  afterEach(() => {
    act(() => {
      trees.store.setState({ byRef: {} })
      clear(selectionStore)
    })
    rowDrops.clear()
  })

  /** The drop options hero's row at this list and place hands the reorder hook. */
  const heroRow = (parent: string, place: number) =>
    rowDrops.get(`elements\nstudio/home/hero\n${parent}#${place}`)

  it("nests no hero2 row in hero's container", () => {
    expect(heroRow('', 0)?.nest?.accepts(fromHero2)).toBe(false)
  })

  it("nests hero's own row in its container", () => {
    expect(
      heroRow('', 0)?.nest?.accepts({
        ...fromHero,
        list: 'elements\nstudio/home/hero\n',
        index: 1,
      }),
    ).toBe(true)
  })

  it("outdents no hero2 row past hero's last child", () => {
    expect(heroRow('1', 0)?.outdent?.accepts(fromHero2)).toBe(false)
  })

  it("outdents hero's own last child past it", () => {
    expect(heroRow('1', 0)?.outdent?.accepts(fromHero)).toBe(true)
  })
})

describe('open rows across a remount', () => {
  /** A Container holding a Rectangle, as a wrap leaves them. */
  const NESTED: TreeElement[] = [
    { ...elementOf(1, 'Container'), tag: 'div', textOnly: false },
    { ...elementOf(2, 'Rectangle'), parent: 1, tag: 'div', textOnly: false },
  ]

  afterEach(() => {
    act(() => {
      trees.store.setState({ byRef: {} })
      clear(selectionStore)
    })
  })

  it('keeps an opened frame open', async () => {
    holdTree(NESTED)
    const { unmount } = render(
      <TooltipProvider>
        <LayersList frames={[ABOUT, HERO]} />
      </TooltipProvider>,
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Show the elements of hero' }),
    )
    unmount()

    renderList()

    expect(screen.getByRole('list', { name: 'Elements of hero' })).toBeVisible()
  })

  it('keeps the selected row in view as a write moves every index, its tree to follow', () => {
    const written = 'b'.repeat(64)
    const at = (index: number, hash: string) =>
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          frame: HERO.ref,
          index,
          hash,
        }),
      )
    const list = () => screen.getByRole('list', { name: 'Elements of hero' })
    holdTree(NESTED)
    renderList()
    at(2, 'a'.repeat(64))
    expect(within(list()).getByText('Rectangle')).toBeVisible()

    at(3, written)
    holdTree(
      [
        elementOf(1, 'Title'),
        ...NESTED.map((element) => ({
          ...element,
          index: element.index + 1,
          parent: element.parent === null ? null : element.parent + 1,
        })),
      ],
      written,
    )

    expect(within(list()).getByText('Rectangle')).toBeVisible()
  })

  it('opens the rows down to an element selected while it was away', () => {
    holdTree(NESTED)
    act(() =>
      selectElement(selectionStore, 'studio/home', {
        frame: HERO.ref,
        index: 2,
        hash: 'a'.repeat(64),
      }),
    )

    renderList()

    expect(
      within(screen.getByRole('list', { name: 'Elements of hero' })).getByText(
        'Rectangle',
      ),
    ).toBeVisible()
  })
})
