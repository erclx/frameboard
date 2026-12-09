import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Action } from '@/client/actions/registry'
import type { ElementTree, TreeElement } from '@/shared/records/elements'

import { createModeStore } from '../mode'
import {
  createSelectionStore,
  select,
  selectElement,
  selectElements,
} from '../selection'
import {
  componentActions,
  CREATE_ACTION,
  createDialogStore,
  EDIT_MAIN_ACTION,
  enterMain,
  leaveMain,
  useMainOnPage,
} from './actions'

const PAGE = 'site/home'
const SETTINGS = 'site/home/settings'
const HASH = 'a'.repeat(64)

function row(
  index: number,
  tag: string,
  name: string,
  parent: number | null = null,
): TreeElement {
  return {
    index,
    parent,
    tag,
    name,
    textOnly: true,
    layout: 'block',
    round: false,
    placed: false,
  }
}

// <h1 4/><fb-button 5/>
const TREE: ElementTree = {
  ref: SETTINGS,
  hash: HASH,
  elements: [row(4, 'h1', 'Settings'), row(5, 'fb-button', 'Save changes')],
}

function setup({ writable = true } = {}) {
  const selection = createSelectionStore()
  const mode = createModeStore(1280)
  const editMain = vi.fn()
  const actions = componentActions({
    selection,
    mode,
    treeOf: () => TREE,
    writable: () => writable,
    editMain,
  })
  const action = (id: string): Action => {
    const found = actions.find((each) => each.id === id)
    if (!found) throw new Error(`No action ${id}`)
    return found
  }
  return { selection, mode, editMain, action }
}

afterEach(() => {
  createDialogStore.setState({ target: null })
})

describe('component.create', () => {
  it('binds Ctrl Alt K', () => {
    expect(setup().action(CREATE_ACTION).keys).toEqual(['$mod+Alt+KeyK'])
  })

  it('opens the name dialog on the one selected element, with its name', () => {
    const { selection, action } = setup()
    selectElement(selection, PAGE, { frame: SETTINGS, index: 4, hash: HASH })

    action(CREATE_ACTION).run()

    expect(createDialogStore.getState().target).toEqual({
      page: PAGE,
      key: { frame: SETTINGS, index: 4, hash: HASH },
      label: 'Settings',
    })
  })

  it('stays off with a frame selected rather than an element', () => {
    const { selection, action } = setup()
    select(selection, PAGE, [SETTINGS])

    expect(action(CREATE_ACTION).enabled?.()).toBe(false)
  })

  it('stays off with several elements selected', () => {
    const { selection, action } = setup()
    selectElements(selection, PAGE, [
      { frame: SETTINGS, index: 4, hash: HASH },
      { frame: SETTINGS, index: 5, hash: HASH },
    ])

    expect(action(CREATE_ACTION).enabled?.()).toBe(false)
  })

  it('stays off in a read-only tab', () => {
    const { selection, action } = setup({ writable: false })
    selectElement(selection, PAGE, { frame: SETTINGS, index: 4, hash: HASH })

    expect(action(CREATE_ACTION).enabled?.()).toBe(false)
  })

  it('stays off in Play', () => {
    const { selection, mode, action } = setup()
    selectElement(selection, PAGE, { frame: SETTINGS, index: 4, hash: HASH })
    mode.setState({ mode: 'play' })

    expect(action(CREATE_ACTION).enabled?.()).toBe(false)
  })

  it('stays off for a selection read at another hash than the tree', () => {
    const { selection, action } = setup()
    selectElement(selection, PAGE, {
      frame: SETTINGS,
      index: 4,
      hash: 'b'.repeat(64),
    })

    expect(action(CREATE_ACTION).enabled?.()).toBe(false)
  })
})

describe('component.edit-main', () => {
  it("opens the selected copy's main from its frame", () => {
    const { selection, action, editMain } = setup()
    selectElement(selection, PAGE, { frame: SETTINGS, index: 5, hash: HASH })

    action(EDIT_MAIN_ACTION).run()

    expect(editMain).toHaveBeenCalledWith('site', 'fb-button', SETTINGS)
  })

  it('stays off for an element that is no copy', () => {
    const { selection, action } = setup()
    selectElement(selection, PAGE, { frame: SETTINGS, index: 4, hash: HASH })

    expect(action(EDIT_MAIN_ACTION).enabled?.()).toBe(false)
  })
})

describe('useMainOnPage', () => {
  it('closes the main view once the board shows another page', () => {
    const mode = createModeStore(1280)
    enterMain('site', 'fb-button', SETTINGS, {
      mode,
      selection: createSelectionStore(),
    })
    const { rerender } = renderHook(({ page }) => useMainOnPage(page, mode), {
      initialProps: { page: PAGE },
    })
    expect(mode.getState().main).not.toBeNull()

    rerender({ page: 'site/pricing' })

    expect(mode.getState().main).toBeNull()
  })

  it('closes a main view opened from a frame of another page', () => {
    const mode = createModeStore(1280)
    renderHook(() => useMainOnPage('other/home', mode))

    act(() =>
      enterMain('site', 'fb-button', SETTINGS, {
        mode,
        selection: createSelectionStore(),
      }),
    )

    expect(mode.getState().main).toBeNull()
  })
})

describe('enterMain in a narrow window', () => {
  it('closes the sheet it was opened from, so the main view takes the screen', () => {
    const mode = createModeStore(360)
    mode.setState({ sheet: 'right' })

    enterMain('site', 'fb-button', SETTINGS, {
      mode,
      selection: createSelectionStore(),
    })

    expect(mode.getState().sheet).toBeNull()
  })
})

describe('enterMain and leaveMain', () => {
  it('opens the main view with the selection cleared, and Done selects the frame again', () => {
    const mode = createModeStore(1280)
    const selection = createSelectionStore()
    selectElement(selection, PAGE, { frame: SETTINGS, index: 5, hash: HASH })

    enterMain('site', 'fb-button', SETTINGS, { mode, selection })

    expect(mode.getState().main).toEqual({
      project: 'site',
      name: 'fb-button',
      frame: SETTINGS,
    })
    expect(selection.getState().frames).toEqual([])

    leaveMain({ mode, selection })

    expect(mode.getState().main).toBeNull()
    expect(selection.getState()).toMatchObject({
      page: PAGE,
      frames: [SETTINGS],
    })
  })
})
