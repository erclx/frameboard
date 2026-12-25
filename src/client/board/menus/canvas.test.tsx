import '../../styles.css'

import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { IS_MAC } from '@/client/actions/keys'
import { registerActions } from '@/client/actions/registry'
import { liveStore, receiveBoard, receiveClaims } from '@/client/live/store'
import { receiveChanges, unseenStore } from '@/client/live/unseen'
import { frameTheme, themeStore } from '@/client/theme/store'
import type { PageRecord } from '@/shared/records/list'
import { boardOf, frameOf, pageOf } from '@/test/board'
import { contrastOnPage } from '@/test/contrast'

import { useBoardActions } from '../board-actions'
import { Canvas } from '../canvas'
import { useCompareActions } from '../changes/compare'
import { useElementActions } from '../element/actions'
import { trees } from '../element/tree'
import { modeStore } from '../mode'
import { notesUi, useNoteTool } from '../notes/tool'
import { useSectionActions } from '../sections/actions'
import {
  clear,
  select,
  selectElement,
  selectElements,
  selectionStore,
  selectSections,
} from '../selection'
import { clipboardStore, useStructureActions } from '../structure/actions'
import { useFrameTool } from '../structure/tool'

const MOD = IS_MAC ? '⌘' : 'Ctrl'

const A = frameOf('a', { box: { x: 0, y: 0, width: 300, height: 300 } })
const B = frameOf('b', { box: { x: 400, y: 0, width: 300, height: 300 } })
const C = frameOf('c', {
  box: { x: 800, y: 0, width: 300, height: 300 },
  locked: true,
})
const PAGE = pageOf([A, B, C])

/** The board's registered actions around one canvas, as the board screen mounts them. */
function Board({ page }: { page: PageRecord }) {
  useBoardActions()
  useStructureActions(page.ref, page.frames)
  useSectionActions(page.ref, page.frames, page.sections)
  useFrameTool()
  useNoteTool()
  useCompareActions()
  return (
    <div style={{ width: 1200, height: 700 }}>
      <Canvas page={page} reloads={{}} />
    </div>
  )
}

/** The board with the element keys registered, as the canvas screen mounts them. */
function ElementBoard({ page }: { page: PageRecord }) {
  useElementActions(page.ref)
  return <Board page={page} />
}

/** Frame `a` holding `<main 4>` with three children, held as already fetched. */
function holdTree(): void {
  const row = (index: number, parent: number | null) => ({
    index,
    parent,
    tag: 'div',
    name: `div ${index}`,
    textOnly: false,
    layout: 'block' as const,
    round: false,
    placed: false,
  })
  trees.store.setState({
    byRef: {
      [A.ref]: {
        status: 'ready',
        version: Number.MAX_SAFE_INTEGER,
        tree: {
          ref: A.ref,
          hash: 'h',
          elements: [row(4, null), row(5, 4), row(6, 4), row(7, 4)],
        },
      },
    },
  })
}

function hitLayer(): HTMLElement {
  const hit = document.querySelector<HTMLElement>('[data-hit-layer]')
  if (!hit) throw new Error('no hit layer')
  return hit
}

/** The center of a frame on screen, read from where the canvas drew it. */
function centerOf(ref: string): { x: number; y: number } {
  const drawn = document.querySelector(`[data-frame="${CSS.escape(ref)}"]`)
  if (!drawn) throw new Error(`no frame ${ref}`)
  const box = drawn.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

function rightClick(at: { x: number; y: number }, init: MouseEventInit = {}) {
  act(() => {
    hitLayer().dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: at.x,
        clientY: at.y,
        ...init,
      }),
    )
  })
}

/** A point on the canvas past every frame, inside the fit padding. */
function emptyPoint(): { x: number; y: number } {
  const box = hitLayer().getBoundingClientRect()
  return { x: box.left + 10, y: box.bottom - 10 }
}

describe('CanvasMenu', () => {
  beforeEach(() => {
    receiveBoard(liveStore, boardOf(PAGE))
    liveStore.setState({ canWrite: true })
  })

  afterEach(() => {
    cleanup()
    clear(selectionStore)
    clipboardStore.setState({ held: 0, kind: null })
    themeStore.setState({ choice: 'light', flipped: new Set() })
    modeStore.setState({ mode: 'edit', tool: 'move', hideUi: false })
    notesUi.setState({ open: null, drafts: {} })
  })

  it('selects an unselected frame alone on opening, never the two selected before', async () => {
    render(<Board page={PAGE} />)
    select(selectionStore, PAGE.ref, [A.ref, C.ref])

    rightClick(centerOf(B.ref))

    await screen.findByRole('menu')
    expect(selectionStore.getState().frames).toEqual([B.ref])
  })

  it('keeps a selection holding the right-clicked frame', async () => {
    render(<Board page={PAGE} />)
    select(selectionStore, PAGE.ref, [A.ref, B.ref])

    rightClick(centerOf(B.ref))

    await screen.findByRole('menu')
    expect(selectionStore.getState().frames).toEqual([A.ref, B.ref])
  })

  it('heads the menu of one frame with Frame', async () => {
    render(<Board page={PAGE} />)

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('group')[0]).toHaveAccessibleName('Frame')
  })

  describe('on a reserved box', () => {
    function reserve() {
      act(() =>
        receiveClaims(liveStore, [
          {
            frame: 'studio/home/pricing',
            session: 'sess-a',
            agent: 'claude',
            tag: 'claude · a',
            claimedAt: '2026-10-19T10:00:00.000Z',
            expiresAt: '2999-01-01T00:00:00.000Z',
            box: { x: 0, y: 400, width: 300, height: 200 },
            set: 'set-1',
          },
        ]),
      )
    }

    function centerOfReserved(): { x: number; y: number } {
      const drawn = document.querySelector('[data-reserved]')
      if (!drawn) throw new Error('no reserved box')
      const box = drawn.getBoundingClientRect()
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    }

    afterEach(() => {
      act(() => receiveClaims(liveStore, []))
    })

    it('opens a Reservation menu offering Release reservation', async () => {
      render(<Board page={PAGE} />)
      reserve()

      rightClick(centerOfReserved())

      const menu = await screen.findByRole('menu')
      expect(within(menu).getAllByRole('group')[0]).toHaveAccessibleName(
        'Reservation',
      )
      expect(
        within(menu).getByRole('menuitem', { name: 'Release reservation' }),
      ).not.toHaveAttribute('aria-disabled', 'true')
    })

    it('shows Release reservation disabled in a read-only tab', async () => {
      liveStore.setState({ canWrite: false })
      render(<Board page={PAGE} />)
      reserve()

      rightClick(centerOfReserved())

      const menu = await screen.findByRole('menu')
      expect(
        within(menu).getByRole('menuitem', { name: 'Release reservation' }),
      ).toHaveAttribute('aria-disabled', 'true')
    })
  })

  describe("on a section's name", () => {
    const FLOW = {
      name: 'flow',
      box: { x: 400, y: 400, width: 700, height: 300 },
      order: 0,
      tone: null,
      frames: ['d'],
    }
    const D = frameOf('d', { box: { x: 600, y: 450, width: 100, height: 100 } })
    const SECTIONED = { ...pageOf([A, B, D]), sections: [FLOW] }

    /** Opens the menu on the name, with frame `a` or the sections named selected before it. */
    async function openOnName(
      page: PageRecord = SECTIONED,
      sections: readonly string[] = [],
    ) {
      receiveBoard(liveStore, boardOf(page))
      render(<Board page={page} />)
      act(() =>
        sections.length > 0
          ? selectSections(selectionStore, page.ref, sections)
          : select(selectionStore, page.ref, [A.ref]),
      )
      const name = document.querySelector('[data-section-label="flow"]')
      if (!name) throw new Error('no section name')
      const box = name.getBoundingClientRect()
      rightClick({ x: box.left + 4, y: box.top + box.height / 2 })
      return within(await screen.findByRole('menu'))
    }

    it('opens the Section menu with the section selected', async () => {
      const menu = await openOnName()

      expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('Section')
      expect(
        menu.getAllByRole('menuitem').map((item) => item.textContent),
      ).toEqual([
        IS_MAC ? 'Zoom to section⇧2' : 'Zoom to sectionShift2',
        IS_MAC ? 'Copy as PNG⇧⌘C' : 'Copy as PNGCtrlShiftC',
        'RenameF2',
        'Delete section⌫',
      ])
      expect(selectionStore.getState()).toMatchObject({
        frames: [],
        sections: ['flow'],
      })
    })

    describe('with several selected', () => {
      const FIRST = {
        ...FLOW,
        name: 'first',
        box: { x: 0, y: 1500, width: 700, height: 300 },
        frames: ['a'],
      }
      const SEVERAL = { ...SECTIONED, sections: [FIRST, FLOW] }

      it('keeps them, counts them, and greys Rename', async () => {
        const menu = await openOnName(SEVERAL, ['first', 'flow'])

        expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('2 sections')
        expect([
          menu.getByRole('menuitem', { name: /^Zoom to sections/ }),
          menu.getByRole('menuitem', { name: /^Delete sections/ }),
        ]).toHaveLength(2)
        expect(menu.getByRole('menuitem', { name: /^Rename/ })).toHaveAttribute(
          'aria-disabled',
          'true',
        )
        expect(selectionStore.getState().sections).toEqual(['first', 'flow'])
      })

      it('selects one outside them alone', async () => {
        await openOnName(
          {
            ...SEVERAL,
            sections: [FIRST, { ...FIRST, name: 'other' }, FLOW],
          },
          ['first', 'other'],
        )

        expect(selectionStore.getState().sections).toEqual(['flow'])
      })

      // No server answers here, so the board knows no clipboard taking files.
      it('says on hover why Copy as PNG is greyed', async () => {
        const menu = await openOnName(SEVERAL, ['first', 'flow'])
        const copy = menu.getByRole('menuitem', { name: /^Copy as PNG/ })

        await userEvent.hover(copy)

        expect(copy).toHaveAttribute('aria-disabled', 'true')
        const reason = await screen.findByText(
          'This system copies one section at a time',
        )
        await vi.waitFor(() => expect(reason).toBeVisible())
      })

      it('keeps that reason once the pointer moves onto it', async () => {
        const menu = await openOnName(SEVERAL, ['first', 'flow'])
        const tip = () =>
          document.querySelector('[data-slot="tooltip-content"]')
        await userEvent.hover(
          menu.getByRole('menuitem', { name: /^Copy as PNG/ }),
        )
        await vi.waitFor(() => expect(tip()).toBeVisible())

        await userEvent.hover(tip() as Element)
        // The menu takes the row's focus itself as a real pointer leaves it.
        act(() => screen.getByRole('menu').focus())
        // Longer than the close a pointer leaving the row starts.
        await new Promise((resolve) => setTimeout(resolve, 400))

        expect(tip()).not.toBeNull()
      })
    })

    it('opens it over a frame drawn at the name', async () => {
      const over = { ...D, box: { ...FLOW.box, height: 100 } }

      const menu = await openOnName({
        ...SECTIONED,
        frames: [A, B, over],
      })

      expect(menu.getAllByRole('group')[0]).toHaveAccessibleName('Section')
    })

    it('greys Zoom and Copy as PNG while every frame in it is hidden', async () => {
      const menu = await openOnName({
        ...SECTIONED,
        frames: [A, B, { ...D, hidden: true }],
      })

      expect(
        menu
          .getAllByRole('menuitem')
          .map((item) => item.getAttribute('aria-disabled')),
      ).toEqual(['true', 'true', null, null])
    })
  })

  describe.each(['light', 'dark'])('in the %s theme', (theme) => {
    beforeEach(() => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    })

    afterEach(() => {
      document.documentElement.classList.remove('dark')
    })

    it('reads the menu label at 4.5:1 or better once the menu settles', async () => {
      render(<Board page={PAGE} />)

      rightClick(centerOf(A.ref))
      const menu = await screen.findByRole('menu')
      await Promise.all(
        menu.getAnimations({ subtree: true }).map((each) => each.finished),
      )

      expect(
        contrastOnPage(within(menu).getByText('Frame')),
      ).toBeGreaterThanOrEqual(4.5)
    })
  })

  it('heads the menu of a selection of two with 2 frames', async () => {
    render(<Board page={PAGE} />)
    select(selectionStore, PAGE.ref, [A.ref, B.ref])

    rightClick(centerOf(B.ref))

    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('group')[0]).toHaveAccessibleName(
      '2 frames',
    )
  })

  it("lists the frame's items with their keys as chips", async () => {
    render(<Board page={PAGE} />)

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      `Copy${MOD}C`,
      `Cut${MOD}X`,
      IS_MAC ? 'Copy as PNG⇧⌘C' : 'Copy as PNGCtrlShiftC',
      `Duplicate${MOD}D`,
      IS_MAC ? 'Wrap in section⌥⌘G' : 'Wrap in sectionCtrlAltG',
      'RenameF2',
      IS_MAC ? 'Resize to fit⌥⇧⌘R' : 'Resize to fitCtrlAltShiftR',
      'Compare with before',
      'Add a noteN',
      IS_MAC ? 'Hide⇧⌘H' : 'HideCtrlShiftH',
      IS_MAC ? 'Lock⇧⌘L' : 'LockCtrlShiftL',
      'Flip to dark',
      'Delete⌫',
    ])
  })

  it('opens a note on the right-clicked frame from Add a note', async () => {
    render(<Board page={PAGE} />)
    rightClick(centerOf(A.ref))
    const menu = await screen.findByRole('menu')

    await userEvent.click(
      within(menu).getByRole('menuitem', { name: /^Add a note/ }),
    )

    expect([
      modeStore.getState().tool,
      notesUi.getState().open?.kind === 'new' ? notesUi.getState().open : null,
    ]).toMatchObject([
      'note',
      { pick: { frame: { ref: A.ref }, element: null } },
    ])
  })

  it('greys Cut on a locked frame and keeps Copy, as their keys do', async () => {
    render(<Board page={PAGE} />)
    rightClick(centerOf(C.ref))
    const menu = await screen.findByRole('menu')

    expect([
      within(menu)
        .getByRole('menuitem', { name: 'Copy' })
        .getAttribute('aria-disabled'),
      within(menu)
        .getByRole('menuitem', { name: /^Cut/ })
        .getAttribute('aria-disabled'),
    ]).toEqual([null, 'true'])
  })

  it('flips the right-clicked frame alone, writing nothing', async () => {
    render(<Board page={PAGE} />)
    rightClick(centerOf(A.ref))
    const menu = await screen.findByRole('menu')

    await userEvent.click(
      within(menu).getByRole('menuitem', { name: 'Flip to dark' }),
    )

    expect([frameTheme(A.ref), frameTheme(B.ref)]).toEqual(['dark', 'light'])
  })

  it('names the theme to flip back to once the frame is flipped', async () => {
    render(<Board page={PAGE} />)
    rightClick(centerOf(A.ref))
    await userEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: 'Flip to dark',
      }),
    )

    await expect.poll(() => screen.queryByRole('menu')).toBeNull()

    rightClick(centerOf(A.ref))

    expect(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: 'Flip to light',
      }),
    ).toBeInTheDocument()
  })

  it('offers Resize to fit on an unlocked frame and greys it on a locked one', async () => {
    render(<Board page={PAGE} />)
    rightClick(centerOf(A.ref))
    const open = within(await screen.findByRole('menu')).getByRole('menuitem', {
      name: 'Resize to fit',
    })
    expect(open).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => screen.queryByRole('menu')).toBeNull()

    rightClick(centerOf(C.ref))

    expect(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: 'Resize to fit',
      }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('offers Compare with before on a frame an agent changed and greys it on another', async () => {
    act(() =>
      receiveChanges(unseenStore, [
        {
          id: 'c1',
          frame: A.ref,
          at: '2026-10-25T12:00:00.000Z',
          hash: 'c'.repeat(64),
          author: null,
          elements: [1],
          removed: 0,
          whole: false,
          created: false,
          before: 'b'.repeat(64),
        },
      ]),
    )
    render(<Board page={PAGE} />)
    rightClick(centerOf(A.ref))
    const offered = within(await screen.findByRole('menu')).getByRole(
      'menuitem',
      { name: 'Compare with before' },
    )
    expect(offered).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => screen.queryByRole('menu')).toBeNull()
    act(() => unseenStore.setState({ unseen: {}, base: {} }))

    rightClick(centerOf(B.ref))

    expect(
      within(await screen.findByRole('menu')).getByRole('menuitem', {
        name: 'Compare with before',
      }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('greys Delete on a locked frame, as its key is', async () => {
    render(<Board page={PAGE} />)

    rightClick(centerOf(C.ref))

    const menu = await screen.findByRole('menu')
    expect(
      within(menu).getByRole('menuitem', { name: /Delete/ }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('opens the empty canvas menu with Paste here greyed while nothing is held', async () => {
    render(<Board page={PAGE} />)

    rightClick(emptyPoint())

    const menu = await screen.findByRole('menu')
    expect(
      within(menu).getByRole('menuitem', { name: /Paste here/ }),
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('lists the empty canvas items with the keys they stand in for', async () => {
    render(<Board page={PAGE} />)
    clipboardStore.setState({ held: 1, kind: 'frames' })

    rightClick(emptyPoint())

    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      `Paste here${MOD}V`,
      'New frame hereF',
      `Select all${MOD}A`,
      IS_MAC ? 'Zoom to fit⇧1' : 'Zoom to fitShift1',
      `Hide UI${MOD}\\`,
    ])
  })

  it('leaves the selection as it was on empty canvas', async () => {
    render(<Board page={PAGE} />)
    select(selectionStore, PAGE.ref, [A.ref])

    rightClick(emptyPoint())

    await screen.findByRole('menu')
    expect(selectionStore.getState().frames).toEqual([A.ref])
  })

  it('opens no menu on a Ctrl-press of the primary button, which the drag keeps', () => {
    render(<Board page={PAGE} />)

    rightClick(centerOf(A.ref), { button: 0, ctrlKey: true })

    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens the element menu inside the selected element', async () => {
    render(<Board page={PAGE} />)
    selectElement(selectionStore, PAGE.ref, {
      frame: A.ref,
      index: 2,
      hash: 'h',
    })
    // Drawn by hand, since no board serves the page that would draw the outline.
    const outline = document.createElement('div')
    outline.dataset.elementSelection = ''
    Object.assign(outline.style, {
      position: 'absolute',
      left: '100px',
      top: '100px',
      width: '100px',
      height: '100px',
    })
    document.querySelector('[data-layer]')?.append(outline)

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    expect([
      within(menu).getByText('Element'),
      selectionStore.getState().element?.index,
    ]).toEqual([expect.anything(), 2])
  })

  it('opens the element menu on any selected member, keeping them all', async () => {
    render(<Board page={PAGE} />)
    const member = { frame: A.ref, hash: 'h' }
    selectElements(selectionStore, PAGE.ref, [
      { ...member, index: 2 },
      { ...member, index: 3 },
    ])
    const layer = document.querySelector('[data-layer]')
    // The first picked sits under the click, the last picked far off it.
    for (const [index, at] of [
      [2, '100px'],
      [3, '1000px'],
    ] as const) {
      const outline = document.createElement('div')
      outline.dataset.elementSelection = ''
      outline.dataset.elementIndex = String(index)
      Object.assign(outline.style, {
        position: 'absolute',
        left: at,
        top: at,
        width: '100px',
        height: '100px',
      })
      layer?.append(outline)
    }

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    expect(within(menu).getByText('Element')).toBeInTheDocument()
    expect(selectionStore.getState().elements).toHaveLength(2)
  })

  it('ends the element menu with Delete', async () => {
    render(<Board page={PAGE} />)
    selectElement(selectionStore, PAGE.ref, {
      frame: A.ref,
      index: 2,
      hash: 'h',
    })
    const outline = document.createElement('div')
    outline.dataset.elementSelection = ''
    Object.assign(outline.style, {
      position: 'absolute',
      left: '100px',
      top: '100px',
      width: '100px',
      height: '100px',
    })
    document.querySelector('[data-layer]')?.append(outline)

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').at(-1)).toHaveTextContent(
      /^Delete/,
    )
  })

  describe('the restack rows', () => {
    afterEach(() => {
      trees.store.setState({ byRef: {} })
    })

    /** Opens the element menu on child `index` of frame `a` and answers whether `row` is greyed. */
    async function greyed(index: number, row: string) {
      holdTree()
      render(<ElementBoard page={PAGE} />)
      selectElement(selectionStore, PAGE.ref, {
        frame: A.ref,
        index,
        hash: 'h',
      })
      const outline = document.createElement('div')
      outline.dataset.elementSelection = ''
      Object.assign(outline.style, {
        position: 'absolute',
        left: '100px',
        top: '100px',
        width: '100px',
        height: '100px',
      })
      document.querySelector('[data-layer]')?.append(outline)
      rightClick(centerOf(A.ref))
      const menu = await screen.findByRole('menu')
      return within(menu)
        .getByRole('menuitem', { name: new RegExp(`^${row}`) })
        .hasAttribute('data-disabled')
    }

    it('greys Bring to front on the last sibling', async () => {
      expect(await greyed(7, 'Bring to front')).toBe(true)
    })

    it('greys Bring forward on the last sibling', async () => {
      expect(await greyed(7, 'Bring forward')).toBe(true)
    })

    it('greys Send backward on the first sibling', async () => {
      expect(await greyed(5, 'Send backward')).toBe(true)
    })

    it('greys Send to back on the first sibling', async () => {
      expect(await greyed(5, 'Send to back')).toBe(true)
    })

    it('offers every row on a middle sibling', async () => {
      holdTree()
      render(<ElementBoard page={PAGE} />)
      selectElement(selectionStore, PAGE.ref, {
        frame: A.ref,
        index: 6,
        hash: 'h',
      })
      const outline = document.createElement('div')
      outline.dataset.elementSelection = ''
      Object.assign(outline.style, {
        position: 'absolute',
        left: '100px',
        top: '100px',
        width: '100px',
        height: '100px',
      })
      document.querySelector('[data-layer]')?.append(outline)
      rightClick(centerOf(A.ref))

      const menu = await screen.findByRole('menu')
      // The rows read their actions once the element keys register, which can land after the menu opens.
      await waitFor(
        () =>
          expect(
            [
              'Bring to front',
              'Bring forward',
              'Send backward',
              'Send to back',
            ].map((row) =>
              within(menu)
                .getByRole('menuitem', { name: new RegExp(`^${row}`) })
                .hasAttribute('data-disabled'),
            ),
          ).toEqual([false, false, false, false]),
        { timeout: 2000 },
      )
    })
  })

  it('selects the frame when the right-click lands in it outside the selected element', async () => {
    render(<Board page={PAGE} />)
    selectElement(selectionStore, PAGE.ref, {
      frame: B.ref,
      index: 2,
      hash: 'h',
    })

    rightClick(centerOf(B.ref))

    await screen.findByRole('menu')
    expect(selectionStore.getState()).toMatchObject({
      frames: [B.ref],
      element: null,
    })
  })

  it('closes on Esc and keeps the selection', async () => {
    render(<Board page={PAGE} />)
    rightClick(centerOf(A.ref))
    await screen.findByRole('menu')

    await userEvent.keyboard('{Escape}')

    await expect.poll(() => screen.queryByRole('menu')).toBeNull()
    expect(selectionStore.getState().frames).toEqual([A.ref])
  })
})

describe('the wrap row', () => {
  const unregisters: (() => void)[] = []
  afterEach(() => {
    while (unregisters.length > 0) unregisters.pop()?.()
  })

  /** Stands in for `element.wrap`, which enables on one element too, so the menu holds the count. */
  function standIn() {
    const runs = { count: 0 }
    unregisters.push(
      registerActions([
        {
          id: 'element.wrap',
          label: 'Use auto layout',
          group: 'selection',
          palette: false,
          keys: ['Shift+KeyA'],
          enabled: () => true,
          run: () => (runs.count += 1),
        },
      ]),
    )
    return runs
  }

  function outline(): void {
    const drawn = document.createElement('div')
    drawn.dataset.elementSelection = ''
    Object.assign(drawn.style, {
      position: 'absolute',
      left: '100px',
      top: '100px',
      width: '100px',
      height: '100px',
    })
    document.querySelector('[data-layer]')?.append(drawn)
  }

  it('leads two selected elements menu with Use auto layout and runs it', async () => {
    const runs = standIn()
    render(<Board page={PAGE} />)
    const member = { frame: A.ref, hash: 'h' }
    selectElements(selectionStore, PAGE.ref, [
      { ...member, index: 2 },
      { ...member, index: 3 },
    ])
    outline()

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    const items = within(menu).getAllByRole('menuitem')
    expect(items[0]).toHaveTextContent(/^Use auto layout/)
    await userEvent.click(items[0] as HTMLElement)
    expect(runs.count).toBe(1)
  })

  it('lists Create component with its keys for one selected element and runs it', async () => {
    const runs = { count: 0 }
    unregisters.push(
      registerActions([
        {
          id: 'component.create',
          label: 'Create component',
          group: 'selection',
          palette: false,
          keys: ['$mod+Alt+KeyK'],
          enabled: () => true,
          run: () => (runs.count += 1),
        },
      ]),
    )
    render(<Board page={PAGE} />)
    selectElement(selectionStore, PAGE.ref, {
      frame: A.ref,
      index: 2,
      hash: 'h',
    })
    outline()

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    const row = within(menu).getByRole('menuitem', {
      name: /Create component/,
    })
    const rows = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent ?? '')
    expect(row).toHaveTextContent(/K$/)
    expect(rows.findIndex((text) => text.startsWith('Create component'))).toBe(
      rows.findIndex((text) => text.startsWith('Zoom to selection')) + 1,
    )
    await userEvent.click(row)
    expect(runs.count).toBe(1)
  })

  it('lists Remove container after Create component and runs it', async () => {
    const runs = { count: 0 }
    unregisters.push(
      registerActions(
        ['component.create', 'element.unwrap'].map((id) => ({
          id,
          label: id,
          group: 'selection' as const,
          palette: false,
          enabled: () => true,
          run: () => {
            if (id === 'element.unwrap') runs.count += 1
          },
        })),
      ),
    )
    render(<Board page={PAGE} />)
    selectElement(selectionStore, PAGE.ref, {
      frame: A.ref,
      index: 2,
      hash: 'h',
    })
    outline()

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    const rows = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent ?? '')
    expect(rows.findIndex((text) => text.startsWith('Remove container'))).toBe(
      rows.findIndex((text) => text.startsWith('Create component')) + 1,
    )
    await userEvent.click(
      within(menu).getByRole('menuitem', { name: /Remove container/ }),
    )
    expect(runs.count).toBe(1)
  })

  it('leaves Use auto layout out of one selected element menu', async () => {
    standIn()
    render(<Board page={PAGE} />)
    selectElement(selectionStore, PAGE.ref, {
      frame: A.ref,
      index: 2,
      hash: 'h',
    })
    outline()

    rightClick(centerOf(A.ref))

    const menu = await screen.findByRole('menu')
    expect(within(menu).queryByText('Use auto layout')).toBeNull()
  })
})
