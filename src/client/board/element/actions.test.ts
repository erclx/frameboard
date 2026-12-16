import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type Action,
  bindKeys,
  registerActions,
} from '@/client/actions/registry'
import { toast } from '@/client/components/ui/toast'
import { Toaster } from '@/client/components/ui/toast'
import { CommandPalette } from '@/client/palette/commands'
import { openOverlay } from '@/client/palette/overlay'
import type { ElementTree } from '@/shared/records/elements'

import { NUDGE_REST_MS } from '../geometry/actions'
import { createModeStore } from '../mode'
import {
  createSelectionStore,
  select,
  selectElement,
  selectElements,
} from '../selection'
import { createClipboardStore } from '../structure/actions'
import { cutToClipboard, elementActions, focusOnBoard } from './actions'
import type { GroupMember, MemberEdit } from './group'

const PAGE = 'studio/home'
const HERO = 'studio/home/hero'
const HASH = 'a'.repeat(64)

// <main 6><h1 7/><p 8/></main><footer 9/>
const TREE: ElementTree = {
  ref: HERO,
  hash: HASH,
  elements: [
    {
      index: 6,
      parent: null,
      tag: 'main',
      name: 'main',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
    },
    {
      index: 7,
      parent: 6,
      tag: 'h1',
      name: 'Hi',
      textOnly: true,
      layout: 'block',
      round: false,
      placed: false,
    },
    {
      index: 8,
      parent: 6,
      tag: 'p',
      name: 'x',
      textOnly: true,
      layout: 'block',
      round: false,
      placed: false,
    },
    {
      index: 9,
      parent: null,
      tag: 'footer',
      name: 'footer',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
    },
  ],
}

// <fb-card 6><h1 7/></fb-card>, a copy holding a part of its own.
const COPY_TREE: ElementTree = {
  ref: HERO,
  hash: HASH,
  elements: TREE.elements
    .slice(0, 2)
    .map((element) =>
      element.index === 6
        ? { ...element, tag: 'fb-card', name: 'fb-card' }
        : element,
    ),
}

function setup({
  noteOpen = false,
  tree = TREE as ElementTree | null,
  boardFocused = (): boolean => true,
  writable = true,
  members = null as readonly GroupMember[] | null,
  held = false,
  write = async (): Promise<boolean> => true,
  holdsElements = false,
} = {}) {
  const selection = createSelectionStore()
  const mode = createModeStore(1280)
  let press = () => {}
  const deleted: unknown[][] = []
  /** Each duplicate asked for, with the elements and offsets it carried. */
  const duplicated: unknown[][] = []
  /** Each copy, cut, and paste asked for, by its verb and what it named. */
  const clipboard: unknown[][] = []
  /** Each move asked for, with the place it lands an element holding place 1 of 3 on. */
  const moved: unknown[][] = []
  /** Each wrap asked for, with the keys and the request it carried. */
  const wraps: unknown[][] = []
  /** Each fit asked for, with the keys it named. */
  const fits: unknown[][] = []
  /** Each flag turned on or off, with the keys it names. */
  const flags: unknown[][] = []
  /** Each container removal asked for, with the key it names. */
  const unwraps: unknown[][] = []
  /** Each text opened for typing, by its key. */
  const opened: unknown[] = []
  /** Each group edit a nudge run started, with what it previewed and wrote. */
  const edits: {
    previews: (readonly MemberEdit[])[]
    commits: (readonly MemberEdit[])[]
    /** What was last previewed as each commit was made. */
    drawnAtCommit: (readonly MemberEdit[] | undefined)[]
    cancelled: boolean
  }[] = []
  const actions = elementActions({
    page: () => PAGE,
    selection,
    mode,
    treeOf: () => tree,
    noteOpen: () => noteOpen,
    boardFocused,
    writable: () => writable,
    onPress: (settle) => {
      press = settle
    },
    remove: (...args) => void deleted.push(args),
    duplicate: (...args) => void duplicated.push(args),
    copy: (...args) => void clipboard.push(['copy', ...args]),
    cut: (...args) => void clipboard.push(['cut', ...args]),
    paste: (...args) => void clipboard.push(['paste', ...args]),
    holdsElements: () => holdsElements,
    move: (at, key, to) => void moved.push([at, key, to(1, 3)]),
    group: () => members,
    wrap: (...args) => void wraps.push(args),
    fit: (...args) => void fits.push(args),
    unwrap: (...args) => void unwraps.push(args),
    flag: (...args) => void flags.push(args),
    openText: (key) => void opened.push(key),
    editGroup: () => {
      if (held) return null
      const edit = {
        previews: [] as (readonly MemberEdit[])[],
        commits: [] as (readonly MemberEdit[])[],
        drawnAtCommit: [] as (readonly MemberEdit[] | undefined)[],
        cancelled: false,
      }
      edits.push(edit)
      return {
        preview: (made) => edit.previews.push(made),
        commit: async (made) => {
          edit.drawnAtCommit.push(edit.previews.at(-1))
          edit.commits.push(made)
          return write()
        },
        cancel: () => {
          edit.cancelled = true
        },
      }
    },
  })
  /** A press on the board, which the actions settle what they hold at. */
  const pressBoard = () => press()
  const action = (id: string): Action => {
    const found = actions.find((candidate) => candidate.id === id)
    if (!found) throw new Error(`no action ${id}`)
    return found
  }
  const at = (index: number) =>
    selectElement(selection, PAGE, { frame: HERO, index, hash: HASH })
  return {
    selection,
    mode,
    action,
    at,
    actions,
    pressBoard,
    deleted,
    duplicated,
    clipboard,
    moved,
    edits,
    wraps,
    fits,
    unwraps,
    flags,
    opened,
  }
}

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

/** A focused button outside the canvas, as a layers row or a toolbar button is. */
function focusedButton(): void {
  const button = document.createElement('button')
  document.body.append(button)
  button.focus()
  cleanups.push(() => button.remove())
}

describe('elementActions', () => {
  it('binds Enter, Shift+Enter, Esc, Tab, and Shift+Tab', () => {
    const { action } = setup()

    expect(
      [
        'element.down',
        'element.type',
        'element.parent',
        'element.up',
        'element.next',
        'element.previous',
      ].map((id) => action(id).keys),
    ).toEqual([
      ['Enter'],
      ['Enter'],
      ['Shift+Enter'],
      ['Escape'],
      ['Tab'],
      ['Shift+Tab'],
    ])
  })

  describe('Enter', () => {
    it("goes from a frame to body's first child", () => {
      const { selection, action } = setup()
      select(selection, PAGE, [HERO])

      action('element.down').run()

      expect(selection.getState().element).toEqual({
        frame: HERO,
        index: 6,
        hash: HASH,
      })
    })

    it('stands aside at an element with no children', () => {
      const { action, at } = setup()
      at(7)

      expect(action('element.down').enabled?.()).toBe(false)
    })

    it('stands aside while a panel button holds focus, so Enter presses it', () => {
      const { selection, action } = setup({ boardFocused: focusOnBoard })
      select(selection, PAGE, [HERO])

      focusedButton()

      expect(action('element.down').enabled?.()).toBe(false)
    })

    it('stands aside while a note pin on the canvas holds focus, so Enter opens it', () => {
      const { selection, action } = setup({ boardFocused: focusOnBoard })
      select(selection, PAGE, [HERO])

      const canvas = document.createElement('div')
      canvas.setAttribute('data-canvas', '')
      const pin = document.createElement('button')
      pin.setAttribute('data-note-marker', '')
      canvas.append(pin)
      document.body.append(canvas)
      cleanups.push(() => canvas.remove())
      pin.focus()

      expect(action('element.down').enabled?.()).toBe(false)
    })

    it('stands aside while a row of a note card on the canvas holds focus, so Enter and Tab press it', () => {
      const { action, at } = setup({ boardFocused: focusOnBoard })
      at(6)

      const canvas = document.createElement('div')
      canvas.setAttribute('data-canvas', '')
      const card = document.createElement('section')
      card.setAttribute('data-note-card', '')
      const row = document.createElement('button')
      card.append(row)
      canvas.append(card)
      document.body.append(canvas)
      cleanups.push(() => canvas.remove())
      row.focus()

      expect([
        action('element.down').enabled?.(),
        action('element.next').enabled?.(),
      ]).toEqual([false, false])
    })

    it('stands aside while a button of a media bar on the canvas holds focus, so Tab moves through the bar', () => {
      const { action, at } = setup({ boardFocused: focusOnBoard })
      at(6)

      const canvas = document.createElement('div')
      canvas.setAttribute('data-canvas', '')
      const bar = document.createElement('div')
      bar.setAttribute('data-media-bar', '')
      const play = document.createElement('button')
      bar.append(play)
      canvas.append(bar)
      document.body.append(canvas)
      cleanups.push(() => canvas.remove())
      play.focus()

      expect([
        action('element.next').enabled?.(),
        action('element.previous').enabled?.(),
      ]).toEqual([false, false])
    })

    it('stands aside with several frames selected', () => {
      const { selection, action } = setup()
      select(selection, PAGE, [HERO, 'studio/home/about'])

      expect(action('element.down').enabled?.()).toBe(false)
    })

    it('stands aside until the frame tree has loaded', () => {
      const { selection, action } = setup({ tree: null })
      select(selection, PAGE, [HERO])

      expect(action('element.down').enabled?.()).toBe(false)
    })
    it('stands aside at a component copy, whose parts stay closed', () => {
      const { action, at } = setup({ tree: COPY_TREE })
      at(6)

      expect(action('element.down').enabled?.()).toBe(false)
    })

    it('opens the selected text for typing', () => {
      const { action, at, opened } = setup()
      at(7)

      action('element.type').run()

      expect(opened).toEqual([{ frame: HERO, index: 7, hash: HASH }])
    })

    it('opens no element holding more than text', () => {
      const { action, at } = setup()
      at(9)

      expect(action('element.type').enabled?.()).toBe(false)
    })

    it('opens no text while the tab may not write', () => {
      const { action, at } = setup({ writable: false })
      at(7)

      expect(action('element.type').enabled?.()).toBe(false)
    })

    it('opens no text while a panel button holds focus, so Enter presses it', () => {
      const { action, at } = setup({ boardFocused: focusOnBoard })
      at(7)

      focusedButton()

      expect(action('element.type').enabled?.()).toBe(false)
    })
  })

  describe('Shift+Enter', () => {
    it('goes up to the parent element', () => {
      const { selection, action, at } = setup()
      at(8)

      action('element.parent').run()

      expect(selection.getState().element?.index).toBe(6)
    })

    it('goes from a child of body to the frame', () => {
      const { selection, action, at } = setup()
      at(6)

      action('element.parent').run()

      expect(selection.getState()).toMatchObject({
        frames: [HERO],
        element: null,
      })
    })

    it('stands aside at a frame, so the frame stays selected', () => {
      const { selection, action } = setup()
      select(selection, PAGE, [HERO])

      expect(action('element.parent').enabled?.()).toBe(false)
    })
  })

  describe('Esc', () => {
    it('goes up to the parent element', () => {
      const { selection, action, at } = setup()
      at(8)

      action('element.up').run()

      expect(selection.getState().element?.index).toBe(6)
    })

    it('goes from a child of body to the frame', () => {
      const { selection, action, at } = setup()
      at(6)

      action('element.up').run()

      expect(selection.getState()).toMatchObject({
        frames: [HERO],
        element: null,
      })
    })

    it('stands aside at a frame, so the selection clears', () => {
      const { selection, action } = setup()
      select(selection, PAGE, [HERO])

      expect(action('element.up').enabled?.()).toBe(false)
    })

    it('holds the press while a note card is open, so the selection stays', () => {
      const { selection, actions, at } = setup({ noteOpen: true })
      at(7)
      let cleared = false
      cleanups.push(
        registerActions(actions),
        registerActions([
          {
            id: 'selection.clear',
            label: 'Clear selection',
            group: 'selection',
            palette: false,
            keys: ['Escape'],
            run: () => (cleared = true),
          },
        ]),
        bindKeys(window),
      )

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

      expect(cleared).toBe(false)
      expect(selection.getState().element?.index).toBe(7)
    })

    it('stands aside in Play', () => {
      const { mode, action, at } = setup()
      at(7)

      mode.setState({ mode: 'play' })

      expect(action('element.up').enabled?.()).toBe(false)
    })

    it('stands aside with a tool armed, which Esc returns to Move first', () => {
      const { mode, action, at } = setup()
      at(7)

      mode.setState({ tool: 'shape' })

      expect(action('element.up').enabled?.()).toBe(false)
    })
  })

  describe('Tab', () => {
    it('wraps from the last sibling to the first', () => {
      const { selection, action, at } = setup()
      at(8)

      action('element.next').run()

      expect(selection.getState().element?.index).toBe(7)
    })

    it('wraps from the first sibling to the last with Shift', () => {
      const { selection, action, at } = setup()
      at(7)

      action('element.previous').run()

      expect(selection.getState().element?.index).toBe(8)
    })

    it('stands aside at a frame, so focus moves as usual', () => {
      const { selection, action } = setup()
      select(selection, PAGE, [HERO])

      expect(action('element.next').enabled?.()).toBe(false)
    })

    it('stands aside while a panel button holds focus, so Tab moves focus', () => {
      const { action, at } = setup({ boardFocused: focusOnBoard })
      at(7)

      focusedButton()

      expect(action('element.next').enabled?.()).toBe(false)
    })

    it('stands aside once the tree is read from other bytes', () => {
      const { action, at } = setup({
        tree: { ...TREE, hash: 'b'.repeat(64) },
      })
      at(7)

      expect(action('element.next').enabled?.()).toBe(false)
    })
  })
})

describe('element.delete', () => {
  it('binds Delete and Backspace', () => {
    const { action } = setup()

    expect(action('element.delete').keys).toEqual(['Backspace', 'Delete'])
  })

  it('deletes the selected element at the hash it was selected at', () => {
    const { action, at, deleted } = setup()
    at(7)

    action('element.delete').run()

    expect(deleted).toEqual([[PAGE, [{ frame: HERO, index: 7, hash: HASH }]]])
  })

  it('deletes every selected element in one call', () => {
    const { action, selection, deleted } = setup()
    const keys = [
      { frame: HERO, index: 7, hash: HASH },
      { frame: HERO, index: 8, hash: HASH },
    ]
    selectElements(selection, PAGE, keys)

    action('element.delete').run()

    expect(deleted).toEqual([[PAGE, keys]])
  })

  it('stands aside with a frame selected, so the frame delete runs', () => {
    const { selection, action } = setup()

    select(selection, PAGE, [HERO])

    expect(action('element.delete').enabled?.()).toBe(false)
  })

  it('stands aside while the tab may not write', () => {
    const { action, at } = setup({ writable: false })

    at(7)

    expect(action('element.delete').enabled?.()).toBe(false)
  })

  it('stands aside in Play', () => {
    const { mode, action, at } = setup()
    at(7)

    mode.setState({ mode: 'play' })

    expect(action('element.delete').enabled?.()).toBe(false)
  })
})

describe('element.duplicate', () => {
  const H1 = { frame: HERO, index: 7, hash: HASH }
  const P = { frame: HERO, index: 8, hash: HASH }
  const member = (
    index: number,
    { placed }: Pick<GroupMember, 'placed'>,
  ): GroupMember => ({
    index,
    box: { x: 0, y: 0, width: 10, height: 10 },
    placed,
    read: null,
  })

  it('binds Ctrl+D, which the frame duplicate also holds', () => {
    const { action } = setup()

    expect(action('element.duplicate').keys).toEqual(['$mod+KeyD'])
  })

  it('duplicates every selected element with the offsets a placed one holds', () => {
    const { action, selection, duplicated } = setup({
      members: [
        member(7, { placed: { left: 10, top: 20 } }),
        member(8, { placed: null }),
      ],
    })
    selectElements(selection, PAGE, [H1, P])

    action('element.duplicate').run()

    expect(duplicated).toEqual([
      [
        PAGE,
        [
          { key: H1, placed: { left: 10, top: 20 } },
          { key: P, placed: null },
        ],
      ],
    ])
  })

  it('duplicates in the flow when the frame draws no element to measure', () => {
    const { action, at, duplicated } = setup({ members: null })
    at(7)

    action('element.duplicate').run()

    expect(duplicated).toEqual([[PAGE, [{ key: H1, placed: null }]]])
  })

  it('stands aside with a frame selected, so the frame duplicate runs', () => {
    const { selection, action } = setup()

    select(selection, PAGE, [HERO])

    expect(action('element.duplicate').enabled?.()).toBe(false)
  })

  it('stands aside while the tab may not write', () => {
    const { action, at } = setup({ writable: false })

    at(7)

    expect(action('element.duplicate').enabled?.()).toBe(false)
  })
})

describe('element.copy, element.cut, and element.paste', () => {
  const H1 = { frame: HERO, index: 7, hash: HASH }
  const P = { frame: HERO, index: 8, hash: HASH }

  it('binds Ctrl+C, Ctrl+X, and Ctrl+V, which the frame actions also hold', () => {
    const { action } = setup()

    expect(
      ['element.copy', 'element.cut', 'element.paste'].map(
        (id) => action(id).keys,
      ),
    ).toEqual([['$mod+KeyC'], ['$mod+KeyX'], ['$mod+KeyV']])
  })

  it.each([
    ['copy', 'element.copy'],
    ['cut', 'element.cut'],
  ])('%ss every selected element', (verb, id) => {
    const { action, selection, clipboard } = setup()
    selectElements(selection, PAGE, [H1, P])

    action(id).run()

    expect(clipboard).toEqual([[verb, PAGE, [H1, P]]])
  })

  it.each(['element.copy', 'element.cut'])(
    '%s stands aside with a frame selected, so the frame action runs',
    (id) => {
      const { selection, action } = setup()

      select(selection, PAGE, [HERO])

      expect(action(id).enabled?.()).toBe(false)
    },
  )

  it('pastes right after the selected element', () => {
    const { action, at, clipboard } = setup({ holdsElements: true })
    at(7)

    action('element.paste').run()

    expect(clipboard).toEqual([['paste', PAGE, { frame: HERO, element: H1 }]])
  })

  it('pastes into the one selected frame', () => {
    const { action, selection, clipboard } = setup({ holdsElements: true })
    select(selection, PAGE, [HERO])

    action('element.paste').run()

    expect(clipboard).toEqual([['paste', PAGE, { frame: HERO, element: null }]])
  })

  it('stands paste aside while the clipboard holds frames, so the frame paste runs', () => {
    const { action, at } = setup({ holdsElements: false })

    at(7)

    expect(action('element.paste').enabled?.()).toBe(false)
  })

  it('stands paste aside with nothing selected to paste into', () => {
    const { action } = setup({ holdsElements: true })

    expect(action('element.paste').enabled?.()).toBe(false)
  })

  it('stands paste aside with several frames selected', () => {
    const { action, selection } = setup({ holdsElements: true })

    select(selection, PAGE, [HERO, 'studio/home/mobile'])

    expect(action('element.paste').enabled?.()).toBe(false)
  })

  it.each(['element.copy', 'element.cut', 'element.paste'])(
    '%s stands aside while the tab may not write',
    (id) => {
      const { action, at } = setup({ writable: false, holdsElements: true })

      at(7)

      expect(action(id).enabled?.()).toBe(false)
    },
  )
})

describe('element.moveUp and element.moveDown', () => {
  it('binds Alt+Shift+ArrowUp and Alt+Shift+ArrowDown', () => {
    const { action } = setup()

    expect(
      ['element.moveUp', 'element.moveDown'].map((id) => action(id).keys),
    ).toEqual([['Alt+Shift+ArrowUp'], ['Alt+Shift+ArrowDown']])
  })

  it('moves the selected element one place up among its siblings', () => {
    const { action, at, moved } = setup()
    at(8)

    action('element.moveUp').run()

    expect(moved).toEqual([[PAGE, { frame: HERO, index: 8, hash: HASH }, 0]])
  })

  it('moves the selected element one place down among its siblings', () => {
    const { action, at, moved } = setup()
    at(7)

    action('element.moveDown').run()

    expect(moved).toEqual([[PAGE, { frame: HERO, index: 7, hash: HASH }, 2]])
  })

  it('holds the press at the first child, so it never reaches a frame key', () => {
    const { action, at } = setup()

    at(7)

    expect(action('element.moveUp').enabled?.()).toBe(true)
  })

  it('stands aside with a frame selected', () => {
    const { selection, action } = setup()

    select(selection, PAGE, [HERO])

    expect(action('element.moveDown').enabled?.()).toBe(false)
  })

  it('stands aside while a panel button holds focus', () => {
    const { action, at } = setup({ boardFocused: () => false })

    at(7)

    expect(action('element.moveDown').enabled?.()).toBe(false)
  })

  it('stands aside while the tab may not write', () => {
    const { action, at } = setup({ writable: false })

    at(7)

    expect(action('element.moveDown').enabled?.()).toBe(false)
  })
})

describe('element.toFront and element.toBack', () => {
  it('brings the selected element to the last place among its siblings', () => {
    const { action, at, moved } = setup()
    at(7)

    action('element.toFront').run()

    expect(moved).toEqual([[PAGE, { frame: HERO, index: 7, hash: HASH }, 2]])
  })

  it('sends the selected element to the first place among its siblings', () => {
    const { action, at, moved } = setup()
    at(8)

    action('element.toBack').run()

    expect(moved).toEqual([[PAGE, { frame: HERO, index: 8, hash: HASH }, 0]])
  })

  it('stands Bring to front aside on the last sibling', () => {
    const { action, at } = setup()

    at(8)

    expect(action('element.toFront').enabled?.()).toBe(false)
  })

  it('stands Send to back aside on the first sibling', () => {
    const { action, at } = setup()

    at(7)

    expect(action('element.toBack').enabled?.()).toBe(false)
  })

  it('stands aside while the tab may not write', () => {
    const { action, at } = setup({ writable: false })

    at(7)

    expect(action('element.toFront').enabled?.()).toBe(false)
  })
})

describe('element.forward and element.backward', () => {
  it('brings the selected element one place forward', () => {
    const { action, at, moved } = setup()
    at(7)

    action('element.forward').run()

    expect(moved).toEqual([[PAGE, { frame: HERO, index: 7, hash: HASH }, 2]])
  })

  it('stands Bring forward aside on the last sibling', () => {
    const { action, at } = setup()

    at(8)

    expect(action('element.forward').enabled?.()).toBe(false)
  })

  it('stands Send backward aside on the first sibling', () => {
    const { action, at } = setup()

    at(7)

    expect(action('element.backward').enabled?.()).toBe(false)
  })

  it('stays enabled while a panel button holds focus, as the Layers menu opens', () => {
    const { action, at } = setup({ boardFocused: () => false })

    at(7)

    expect(action('element.forward').enabled?.()).toBe(true)
  })

  it('is found in the palette by its name', async () => {
    const { actions, at } = setup({ boardFocused: () => false })
    at(7)
    cleanups.push(registerActions(actions))
    render(createElement(CommandPalette))
    act(() => openOverlay('commands'))
    cleanups.push(() => act(() => openOverlay(null)))

    await userEvent.type(await screen.findByRole('combobox'), 'bring forward')

    expect(
      await screen.findByRole('option', { name: 'Bring forward' }),
    ).toBeInTheDocument()
  })
})

describe.each([
  ['element.hide', 'hidden', '$mod+Shift+KeyH'],
  ['element.lock', 'locked', '$mod+Shift+KeyL'],
] as const)('%s', (id, flag, key) => {
  const both = [6, 9].map((index) => ({ frame: HERO, index, hash: HASH }))
  /** The tree with the flag on at these indexes. */
  const treeWith = (...indexes: number[]): ElementTree => ({
    ...TREE,
    elements: TREE.elements.map((row) =>
      indexes.includes(row.index) ? { ...row, [flag]: true } : row,
    ),
  })

  it("holds the frame row's own key", () => {
    expect(setup().action(id).keys).toEqual([key])
  })

  it('turns on for the selected element', () => {
    const { at, action, flags } = setup()
    at(7)

    action(id).run()

    expect(flags).toEqual([
      [PAGE, [{ frame: HERO, index: 7, hash: HASH }], flag, true],
    ])
  })

  it('turns off for one it is on for, which it reads as checked', () => {
    const { at, action, flags } = setup({ tree: treeWith(7) })
    at(7)

    expect(action(id).checked?.()).toBe(true)
    action(id).run()

    expect(flags).toMatchObject([[PAGE, [{ index: 7 }], flag, false]])
  })

  it('turns on for several while one of them is off', () => {
    const { selection, action, flags } = setup({ tree: treeWith(6) })
    selectElements(selection, PAGE, both)

    action(id).run()

    expect(flags).toEqual([[PAGE, both, flag, true]])
  })

  it('stands aside while the tab may not write', () => {
    const { at, action } = setup({ writable: false })
    at(7)

    expect(action(id).enabled?.()).toBe(false)
  })

  it('stands aside for the frame with no element selected', () => {
    const { selection, action } = setup()
    select(selection, PAGE, [HERO])

    expect(action(id).enabled?.()).toBe(false)
  })

  it('waits out a tree read from other bytes', () => {
    const { at, action } = setup({
      tree: { ...TREE, hash: 'b'.repeat(64) },
    })
    at(7)

    expect(action(id).enabled?.()).toBe(false)
  })
})

describe('nudging elements', () => {
  const BOX = { kind: 'box', inset: { width: 0, height: 0 } } as const
  const FREE: GroupMember[] = [
    {
      index: 7,
      box: { x: 0, y: 0, width: 10, height: 10 },
      placed: { left: 10, top: 20 },
      read: BOX,
    },
    {
      index: 8,
      box: { x: 0, y: 50, width: 10, height: 10 },
      placed: { left: 10, top: 70 },
      read: BOX,
    },
  ]
  const both = (selection: ReturnType<typeof setup>['selection']) =>
    selectElements(selection, PAGE, [
      { frame: HERO, index: 7, hash: HASH },
      { frame: HERO, index: 8, hash: HASH },
    ])

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('writes a run of presses on every free element once, after the rest', () => {
    const { selection, action, edits } = setup({ members: FREE })
    both(selection)

    action('element.nudgeRight').run()
    action('element.nudgeRight').run()
    action('element.nudgeDownFar').run()
    expect(edits[0]?.commits).toEqual([])
    vi.advanceTimersByTime(NUDGE_REST_MS)

    expect(edits).toHaveLength(1)
    expect(edits[0]?.commits).toEqual([
      [
        {
          index: 7,
          declarations: [
            { property: 'left', value: '12px' },
            { property: 'top', value: '30px' },
          ],
        },
        {
          index: 8,
          declarations: [
            { property: 'left', value: '12px' },
            { property: 'top', value: '80px' },
          ],
        },
      ],
    ])
  })

  it('moves one selected free element too', () => {
    const { action, at, edits } = setup({ members: FREE.slice(0, 1) })
    at(7)

    action('element.nudgeLeft').run()
    vi.advanceTimersByTime(NUDGE_REST_MS)

    expect(edits[0]?.commits[0]?.[0]?.declarations[0]).toEqual({
      property: 'left',
      value: '9px',
    })
  })

  it('stands aside for the frame while no selected element is free', () => {
    const { selection, action } = setup({
      members: FREE.map((member) => ({ ...member, placed: null })),
    })
    both(selection)

    expect(action('element.nudgeLeft').enabled?.()).toBe(false)
  })

  it('holds the press for a hidden element, so its frame never moves', () => {
    const { at, action, edits } = setup({ members: [] })
    at(7)

    expect(action('element.nudgeRight').enabled?.()).toBe(true)
    action('element.nudgeRight').run()
    vi.advanceTimersByTime(NUDGE_REST_MS)

    expect(edits[0]?.commits).toEqual([])
    expect(edits[0]?.cancelled).toBe(true)
  })

  it('stands aside while focus sits on a control', () => {
    const { selection, action } = setup({
      members: FREE,
      boardFocused: () => false,
    })
    both(selection)

    expect(action('element.nudgeLeft').enabled?.()).toBe(false)
  })

  it('writes nothing in a frame another session holds', () => {
    const { selection, action, edits } = setup({ members: FREE, held: true })
    both(selection)

    action('element.nudgeLeft').run()
    vi.advanceTimersByTime(NUDGE_REST_MS)

    expect(edits).toEqual([])
  })

  it('sends the run so far at a press on the board, so a drag starts where it left', () => {
    const { selection, action, pressBoard, edits } = setup({ members: FREE })
    both(selection)
    action('element.nudgeRight').run()

    pressBoard()
    const sent = edits[0]?.commits.length
    vi.advanceTimersByTime(NUDGE_REST_MS)

    expect([sent, edits[0]?.commits.length]).toEqual([1, 1])
  })

  it('sends the run so far before a press on another selection starts its own', () => {
    const { selection, action, at, edits } = setup({ members: FREE })
    both(selection)

    action('element.nudgeRight').run()
    at(7)
    action('element.nudgeRight').run()

    expect(edits).toHaveLength(2)
    expect(edits[0]?.commits).toHaveLength(1)
  })
})

describe('arranging elements', () => {
  const BOX = { kind: 'box', inset: { width: 0, height: 0 } } as const
  const FREE: GroupMember[] = [
    {
      index: 7,
      box: { x: 0, y: 0, width: 10, height: 10 },
      placed: { left: 0, top: 0 },
      read: BOX,
    },
    {
      index: 8,
      box: { x: 40, y: 50, width: 10, height: 10 },
      placed: { left: 40, top: 50 },
      read: BOX,
    },
  ]
  const both = (selection: ReturnType<typeof setup>['selection']) =>
    selectElements(selection, PAGE, [
      { frame: HERO, index: 7, hash: HASH },
      { frame: HERO, index: 8, hash: HASH },
    ])

  it('aligns every free element as one write', () => {
    const { selection, action, edits } = setup({ members: FREE })
    both(selection)

    action('element.alignTop').run()

    expect(edits[0]?.commits).toEqual([
      [
        {
          index: 8,
          declarations: [
            { property: 'left', value: '40px' },
            { property: 'top', value: '0px' },
          ],
        },
      ],
    ])
  })

  it.each([
    ['an align', 'element.alignTop'],
    ['a distribute', 'element.distributeHorizontal'],
  ])('draws %s before it saves the same places', (_case, id) => {
    const { selection, action, edits } = setup({
      members: [
        ...FREE,
        {
          index: 9,
          box: { x: 60, y: 90, width: 10, height: 10 },
          placed: { left: 60, top: 90 },
          read: BOX,
        },
      ],
    })
    selectElements(
      selection,
      PAGE,
      [7, 8, 9].map((index) => ({ frame: HERO, index, hash: HASH })),
    )

    action(id).run()

    expect(edits[0]?.commits).toHaveLength(1)
    expect(edits[0]?.drawnAtCommit).toEqual(edits[0]?.commits)
  })

  it('raises no toast on an arrange that moves a shape', () => {
    const add = vi.spyOn(toast, 'add')
    const { selection, action } = setup({ members: FREE })
    both(selection)

    action('element.alignTop').run()

    expect(add).not.toHaveBeenCalled()
    add.mockRestore()
  })

  it('toasts that the shapes already line up when nothing would move', () => {
    const add = vi.spyOn(toast, 'add')
    const lined = FREE.map((member) => ({
      ...member,
      box: { ...member.box, y: 0 },
      placed: { left: member.placed?.left ?? 0, top: 0 },
    }))
    const { selection, action, edits } = setup({ members: lined })
    both(selection)

    action('element.alignTop').run()

    expect(edits).toEqual([])
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Nothing moved',
        description: 'These shapes already line up.',
      }),
    )
    add.mockRestore()
  })

  it('toasts the error when the write rejects', async () => {
    const add = vi.spyOn(toast, 'add')
    const { selection, action } = setup({
      members: FREE,
      write: () => Promise.reject(new Error('The board server stopped.')),
    })
    both(selection)

    action('element.alignTop').run()

    await vi.waitFor(() =>
      expect(add).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Nothing moved',
          description: 'The board server stopped.',
        }),
      ),
    )
    add.mockRestore()
  })

  it('leaves a refused write to the one toast its write raises', async () => {
    const add = vi.spyOn(toast, 'add')
    const { selection, action, edits } = setup({
      members: FREE,
      write: async () => false,
    })
    both(selection)

    action('element.alignTop').run()

    await vi.waitFor(() => expect(edits[0]?.commits).toHaveLength(1))
    // A macrotask drains every microtask the settled write could still queue a toast on.
    await new Promise((settle) => setTimeout(settle, 0))
    expect(add).not.toHaveBeenCalled()
    add.mockRestore()
  })

  it('stands disabled with one element left beside a hidden one', () => {
    const { selection, action } = setup({ members: FREE.slice(0, 1) })
    both(selection)

    expect(action('element.alignTop').enabled?.()).toBe(false)
  })

  it('stands disabled while one element is locked', () => {
    const { selection, action } = setup({
      members: FREE.map((member) => ({ ...member, locked: true })),
    })
    both(selection)

    expect(action('element.alignTop').enabled?.()).toBe(false)
  })

  it('stands disabled while one element sits in the flow', () => {
    const { selection, action } = setup({
      members: [
        FREE[0] as GroupMember,
        { ...(FREE[1] as GroupMember), placed: null },
      ],
    })
    both(selection)

    expect(action('element.alignTop').enabled?.()).toBe(false)
  })

  it('distributes only from a third element on', () => {
    const { selection, action } = setup({ members: FREE })
    both(selection)

    expect(action('element.distributeHorizontal').enabled?.()).toBe(false)
  })
})

describe('wrapping elements', () => {
  const BOX = { kind: 'box', inset: { width: 0, height: 0 } } as const
  const FREE: GroupMember[] = [
    {
      index: 7,
      box: { x: 10, y: 20, width: 40, height: 18 },
      placed: { left: 10, top: 20 },
      read: BOX,
    },
    {
      index: 8,
      box: { x: 98, y: 20, width: 50, height: 18 },
      placed: { left: 98, top: 24 },
      read: BOX,
    },
  ]
  const select = (
    selection: ReturnType<typeof setup>['selection'],
    indexes: number[],
  ) =>
    selectElements(
      selection,
      PAGE,
      indexes.map((index) => ({ frame: HERO, index, hash: HASH })),
    )

  it('wraps two free siblings in a row with their spacing, placed where the group sat', () => {
    const { selection, action, wraps } = setup({ members: FREE })
    select(selection, [7, 8])

    action('element.wrap').run()

    expect(wraps).toEqual([
      [
        PAGE,
        [
          { frame: HERO, index: 7, hash: HASH },
          { frame: HERO, index: 8, hash: HASH },
        ],
        {
          flow: { direction: 'row', gap: 48 },
          spot: { left: 10, top: 20 },
        },
      ],
    ])
  })

  it('keeps the container in the flow while a member sits there', () => {
    const { selection, action, wraps } = setup({
      members: [
        FREE[0] as GroupMember,
        { ...(FREE[1] as GroupMember), placed: null },
      ],
    })
    select(selection, [7, 8])

    action('element.wrap').run()

    expect(wraps[0]?.[2]).toMatchObject({ spot: null })
  })

  it('wraps one element on its own', () => {
    const { action, at } = setup({ members: FREE.slice(0, 1) })
    at(7)

    expect(action('element.wrap').enabled?.()).toBe(true)
  })

  it('stands disabled for elements of different parents', () => {
    // The main at 6 and its own h1 at 7.
    const { selection, action } = setup({ members: FREE })
    select(selection, [6, 7])

    expect(action('element.wrap').enabled?.()).toBe(false)
  })

  it('stands disabled while the tree reads other bytes', () => {
    const { selection, action } = setup({
      members: FREE,
      tree: { ...TREE, hash: 'f'.repeat(64) },
    })
    select(selection, [7, 8])

    expect(action('element.wrap').enabled?.()).toBe(false)
  })
})

describe('Resize to fit', () => {
  it('fits every selected element in one ask', () => {
    const { selection, action, fits } = setup()
    const keys = [7, 8].map((index) => ({ frame: HERO, index, hash: HASH }))
    selectElements(selection, PAGE, keys)

    action('element.fit').run()

    expect(fits).toEqual([[PAGE, keys]])
  })

  it('stands disabled with a frame alone selected', () => {
    const { selection, action } = setup()
    select(selection, PAGE, [HERO])

    expect(action('element.fit').enabled?.()).toBe(false)
  })

  it('stands disabled while the tab may not write', () => {
    const { action, at } = setup({ writable: false })
    at(7)

    expect(action('element.fit').enabled?.()).toBe(false)
  })
})

describe('removing a container', () => {
  const MAIN = { frame: HERO, index: 6, hash: HASH }

  /** The tree with the main and its children under a component copy at 5. */
  const inCopy = (copyTag: string): ElementTree => ({
    ...TREE,
    elements: [
      {
        index: 5,
        parent: null,
        tag: copyTag,
        name: copyTag,
        textOnly: false,
        layout: 'block',
        round: false,
        placed: false,
      },
      ...TREE.elements.map((row) =>
        row.index === 6 ? { ...row, parent: 5 } : row,
      ),
    ],
  })

  it('binds Figma ungroup keys, printing the first', () => {
    const { action } = setup()

    expect(action('element.unwrap').keys).toEqual([
      '$mod+Shift+KeyG',
      '$mod+Backspace',
    ])
  })

  it('removes the selected element holding children', () => {
    const { action, at, unwraps } = setup()
    at(6)

    action('element.unwrap').run()

    expect(unwraps).toEqual([[PAGE, MAIN]])
  })

  it('stands disabled on an element holding no child', () => {
    const { action, at } = setup()
    at(7)

    expect(action('element.unwrap').enabled?.()).toBe(false)
  })

  it('stands disabled with several elements selected', () => {
    const { selection, action } = setup()
    selectElements(selection, PAGE, [MAIN, { ...MAIN, index: 9 }])

    expect(action('element.unwrap').enabled?.()).toBe(false)
  })

  it('stands disabled on a component copy', () => {
    const { action, at } = setup({ tree: inCopy('x-card') })
    at(5)

    expect(action('element.unwrap').enabled?.()).toBe(false)
  })

  it('stands disabled inside a component copy', () => {
    const { action, at } = setup({ tree: inCopy('x-card') })
    at(6)

    expect(action('element.unwrap').enabled?.()).toBe(false)
  })

  it('stands disabled in a tab that cannot write', () => {
    const { action, at } = setup({ writable: false })
    at(6)

    expect(action('element.unwrap').enabled?.()).toBe(false)
  })

  it('stands disabled while the tree reads other bytes', () => {
    const { action, at } = setup({ tree: { ...TREE, hash: 'f'.repeat(64) } })
    at(6)

    expect(action('element.unwrap').enabled?.()).toBe(false)
  })
})

describe('cutToClipboard', () => {
  it('names the cut element as it stood before the cut took it out', async () => {
    render(createElement(Toaster))
    let tree: ElementTree | null = TREE
    const clipboard = createClipboardStore()

    await cutToClipboard(PAGE, [{ frame: HERO, index: 8, hash: HASH }], {
      clipboard,
      read: () => tree,
      cut: async () => {
        tree = null
        return { held: 1, kind: 'elements' }
      },
    })

    expect(await screen.findByText('Cut x')).toBeVisible()
    expect(clipboard.getState()).toEqual({ held: 1, kind: 'elements' })
  })
})
