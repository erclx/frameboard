import { describe, expect, it } from 'vitest'

import { createLiveStore, receiveBoard } from '@/client/live/store'
import { boardOf, frameOf, pageOf } from '@/test/board'

import { createModeStore } from './mode'
import {
  awaitHash,
  awaitingHash,
  clear,
  createSelectionStore,
  followSelection,
  pruneSelection,
  rememberHash,
  rememberInPlace,
  renameSelection,
  select,
  selectedElements,
  selectElement,
  selectElements,
  type SelectionStore,
  selectSection,
  selectSections,
  settleLanded,
  settleRefused,
  toggle,
  toggleElement,
  toggleSection,
} from './selection'

const HERO = 'studio/home/hero'
const ABOUT = 'studio/home/about'

describe('select', () => {
  it('replaces the selection with the frames named on the page', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO])

    select(store, 'studio/home', [ABOUT])

    expect(store.getState()).toEqual({
      page: 'studio/home',
      frames: [ABOUT],
      element: null,
    })
  })
})

describe('selectSection', () => {
  it('selects the section alone, with no frame', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO])

    selectSection(store, 'studio/home', 'onboarding')

    expect(store.getState()).toEqual({
      page: 'studio/home',
      frames: [],
      element: null,
      sections: ['onboarding'],
    })
  })

  it('drops the section once a frame is selected', () => {
    const store = createSelectionStore()
    selectSection(store, 'studio/home', 'onboarding')

    select(store, 'studio/home', [HERO])

    expect(store.getState().sections).toBeUndefined()
  })

  it('drops the section once a frame is toggled in', () => {
    const store = createSelectionStore()
    selectSection(store, 'studio/home', 'onboarding')

    toggle(store, 'studio/home', HERO)

    expect(store.getState().sections).toBeUndefined()
  })

  it('clears a selected section', () => {
    const store = createSelectionStore()
    selectSection(store, 'studio/home', 'onboarding')

    clear(store)

    expect(store.getState()).toEqual({ page: null, frames: [], element: null })
  })

  it('keeps a section the next board still holds', () => {
    const store = createSelectionStore()
    selectSection(store, 'studio/home', 'onboarding')
    const page = {
      ...pageOf([frameOf('hero')]),
      sections: [
        {
          name: 'onboarding',
          box: { x: 0, y: 0, width: 800, height: 800 },
          order: 0,
          tone: null,
          frames: ['hero'],
        },
      ],
    }

    pruneSelection(store, boardOf(page))

    expect(store.getState().sections).toEqual(['onboarding'])
  })

  it('clears a section the next board no longer holds', () => {
    const store = createSelectionStore()
    selectSection(store, 'studio/home', 'onboarding')

    pruneSelection(store, boardOf(pageOf([frameOf('hero')])))

    expect(store.getState().page).toBeNull()
  })
})

describe('several sections', () => {
  const PAGE = 'studio/home'

  it('adds a section to the selected one and takes it out again', () => {
    const store = createSelectionStore()
    selectSection(store, PAGE, 'intro')

    toggleSection(store, PAGE, 'signup')
    const both = store.getState().sections
    toggleSection(store, PAGE, 'intro')

    expect([both, store.getState().sections]).toEqual([
      ['intro', 'signup'],
      ['signup'],
    ])
  })

  it('selects nothing once the last section is taken out', () => {
    const store = createSelectionStore()
    selectSection(store, PAGE, 'intro')

    toggleSection(store, PAGE, 'intro')

    expect(store.getState()).toEqual({ page: null, frames: [], element: null })
  })

  it('drops the frames a section is added beside', () => {
    const store = createSelectionStore()
    select(store, PAGE, [HERO, ABOUT])

    toggleSection(store, PAGE, 'intro')

    expect(store.getState()).toMatchObject({ frames: [], sections: ['intro'] })
  })

  it('starts over when a section of another page is added', () => {
    const store = createSelectionStore()
    selectSection(store, PAGE, 'intro')

    toggleSection(store, 'studio/docs', 'intro')

    expect(store.getState()).toMatchObject({
      page: 'studio/docs',
      sections: ['intro'],
    })
  })

  it('keeps the rest when the board loses one of them', () => {
    const store = createSelectionStore()
    selectSections(store, PAGE, ['intro', 'gone', 'signup'])
    const sections = ['signup', 'intro', 'other'].map((name, order) => ({
      name,
      box: { x: 0, y: 0, width: 800, height: 800 },
      order,
      tone: null,
      frames: [],
    }))

    pruneSelection(store, boardOf({ ...pageOf([]), sections }))

    expect(store.getState().sections).toEqual(['intro', 'signup'])
  })
})

const HEADLINE = { frame: HERO, index: 6, hash: 'a'.repeat(64) }

describe('selectElement', () => {
  it('selects the element and its frame alone', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO, ABOUT])

    selectElement(store, 'studio/home', HEADLINE)

    expect(store.getState()).toEqual({
      page: 'studio/home',
      frames: [HERO],
      element: HEADLINE,
      elements: [HEADLINE],
    })
  })

  it.each([
    ['select', (store: SelectionStore) => select(store, 'studio/home', [HERO])],
    ['toggle', (store: SelectionStore) => toggle(store, 'studio/home', ABOUT)],
    ['clear', (store: SelectionStore) => clear(store)],
  ])('is reset by %s', (_case, act) => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', HEADLINE)

    act(store)

    expect(store.getState().element).toBeNull()
  })

  it.each([
    ['leaves the board', boardOf(pageOf([frameOf('about')]))],
    [
      'is hidden',
      boardOf(pageOf([frameOf('hero', { hidden: true }), frameOf('about')])),
    ],
  ])('is pruned when its frame %s', (_case, board) => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', HEADLINE)

    pruneSelection(store, board)

    expect(store.getState()).toEqual({ page: null, frames: [], element: null })
  })

  it('stays when the next board still shows its frame', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', HEADLINE)

    pruneSelection(store, boardOf(pageOf([frameOf('hero')])))

    expect(store.getState().element).toEqual(HEADLINE)
  })
})

describe('toggle', () => {
  it('adds a frame not yet selected', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO])

    toggle(store, 'studio/home', ABOUT)

    expect(store.getState().frames).toEqual([HERO, ABOUT])
  })

  it('takes out a selected frame and leaves no page once empty', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO])

    toggle(store, 'studio/home', HERO)

    expect(store.getState()).toEqual({ page: null, frames: [], element: null })
  })

  it('starts over on a frame from another page', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO])

    toggle(store, 'studio/pricing', 'studio/pricing/plans')

    expect(store.getState()).toEqual({
      page: 'studio/pricing',
      frames: ['studio/pricing/plans'],
      element: null,
    })
  })
})

describe('clear', () => {
  it('empties the selection', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO, ABOUT])

    clear(store)

    expect(store.getState()).toEqual({ page: null, frames: [], element: null })
  })
})

describe('pruneSelection', () => {
  it('drops a frame the next board no longer holds', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO, ABOUT])

    pruneSelection(store, boardOf(pageOf([frameOf('hero')])))

    expect(store.getState().frames).toEqual([HERO])
  })

  it('drops a frame the next board hides', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO, ABOUT])

    pruneSelection(
      store,
      boardOf(pageOf([frameOf('hero'), frameOf('about', { hidden: true })])),
    )

    expect(store.getState().frames).toEqual([HERO])
  })

  it('clears once the selected page is gone', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO])

    pruneSelection(store, boardOf(pageOf([frameOf('hero')], 'pricing')))

    expect(store.getState()).toEqual({ page: null, frames: [], element: null })
  })
})

describe('renameSelection', () => {
  it('keeps a selected frame selected under the new page ref', () => {
    const store = createSelectionStore()
    select(store, 'studio/home', [HERO, ABOUT])

    renameSelection(store, 'studio/home', 'studio/start')

    expect(store.getState()).toEqual({
      page: 'studio/start',
      frames: ['studio/start/hero', 'studio/start/about'],
      element: null,
    })
  })

  it('keeps a selected element selected under the new project ref', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', { frame: HERO, index: 3, hash: 'h1' })

    renameSelection(store, 'studio', 'atelier')

    expect(store.getState()).toEqual({
      page: 'atelier/home',
      frames: ['atelier/home/hero'],
      element: { frame: 'atelier/home/hero', index: 3, hash: 'h1' },
      elements: [{ frame: 'atelier/home/hero', index: 3, hash: 'h1' }],
    })
  })

  it('leaves a selection on another page alone', () => {
    const store = createSelectionStore()
    select(store, 'studio/pricing', ['studio/pricing/plans'])

    renameSelection(store, 'studio/home', 'studio/start')

    expect(store.getState().page).toBe('studio/pricing')
  })
})

describe('followSelection', () => {
  function setup() {
    const store = createSelectionStore()
    const live = createLiveStore()
    const mode = createModeStore(1280)
    receiveBoard(live, boardOf(pageOf([frameOf('hero'), frameOf('about')])))
    return { store, live, mode }
  }

  it('clears a selection from another page when a canvas mounts', () => {
    const { store, live, mode } = setup()
    select(store, 'studio/pricing', ['studio/pricing/plans'])

    const stop = followSelection(store, 'studio/home', live, mode)

    expect(store.getState().frames).toEqual([])
    stop()
  })

  it('keeps a selection on the page the canvas shows', () => {
    const { store, live, mode } = setup()
    select(store, 'studio/home', [HERO])

    const stop = followSelection(store, 'studio/home', live, mode)

    expect(store.getState().frames).toEqual([HERO])
    stop()
  })

  it('clears when Play starts', () => {
    const { store, live, mode } = setup()
    const stop = followSelection(store, 'studio/home', live, mode)
    select(store, 'studio/home', [HERO])

    mode.setState({ mode: 'play' })

    expect(store.getState().frames).toEqual([])
    stop()
  })

  it('prunes on each board the server sends', () => {
    const { store, live, mode } = setup()
    const stop = followSelection(store, 'studio/home', live, mode)
    select(store, 'studio/home', [HERO, ABOUT])

    receiveBoard(live, boardOf(pageOf([frameOf('about')])))

    expect(store.getState().frames).toEqual([ABOUT])
    stop()
  })
})

describe('awaitHash', () => {
  it('holds one frame’s check while its write is in flight', () => {
    const done = awaitHash(HERO)

    expect([awaitingHash(HERO), awaitingHash(ABOUT)]).toEqual([true, false])
    done()
    expect(awaitingHash(HERO)).toBe(false)
  })

  it('holds every frame’s check for a write that may answer any', () => {
    const done = awaitHash(null)

    expect([awaitingHash(HERO), awaitingHash(ABOUT)]).toEqual([true, true])
    done()
    expect(awaitingHash(ABOUT)).toBe(false)
  })

  it('ends a hold once however often its end is called', () => {
    const first = awaitHash(HERO)
    const second = awaitHash(HERO)

    first()
    first()

    expect(awaitingHash(HERO)).toBe(true)
    second()
    expect(awaitingHash(HERO)).toBe(false)
  })
})

describe('awaitingHash for bytes the board wrote', () => {
  it('keeps a frame showing bytes one of its own writes left it at', () => {
    rememberHash('studio/home/kept', 'd'.repeat(64))

    expect(awaitingHash('studio/home/kept', 'd'.repeat(64))).toBe(true)
  })

  it('drops a frame showing bytes no write of its own left', () => {
    rememberHash('studio/home/kept', 'd'.repeat(64))

    expect(awaitingHash('studio/home/kept', 'e'.repeat(64))).toBe(false)
  })
})

describe('settleRefused', () => {
  const KEY = { frame: HERO, index: 3, hash: 'a'.repeat(64) }

  it('drops the element once its frame shows other bytes', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', KEY)

    settleRefused(store, () => 'b'.repeat(64))

    expect(store.getState()).toMatchObject({ frames: [HERO], element: null })
  })

  it('keeps the element while its frame still shows the bytes it names', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', KEY)

    settleRefused(store, () => KEY.hash)

    expect(store.getState().element).toEqual(KEY)
  })

  it('keeps the element while no live frame shows it', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', KEY)

    settleRefused(store, () => null)

    expect(store.getState().element).toEqual(KEY)
  })
})

describe('settleLanded', () => {
  const KEY = { frame: 'studio/home/landed', index: 3, hash: 'a'.repeat(64) }

  it('drops the element once its frame shows bytes another writer left', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', KEY)

    settleLanded(store, () => 'b'.repeat(64))

    expect(store.getState()).toMatchObject({
      frames: [KEY.frame],
      element: null,
    })
  })

  it('keeps the element while its frame lags on bytes the board wrote', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', KEY)
    rememberHash(KEY.frame, 'c'.repeat(64))

    settleLanded(store, () => 'c'.repeat(64))

    expect(store.getState().element).toEqual(KEY)
  })

  it('moves an element picked before the write onto the bytes it left, where every index stays', () => {
    const store = createSelectionStore()
    const frame = 'studio/home/in-place'
    selectElement(store, 'studio/home', { ...KEY, frame })
    rememberHash(frame, 'd'.repeat(64))
    rememberInPlace(frame, KEY.hash, 'd'.repeat(64))

    settleLanded(store, () => 'd'.repeat(64))

    expect(store.getState().elements).toEqual([
      { ...KEY, frame, hash: 'd'.repeat(64) },
    ])
  })

  it('never moves an element back onto the bytes its frame still shows', () => {
    const store = createSelectionStore()
    const frame = 'studio/home/lagging'
    const landed = { ...KEY, frame, hash: 'd'.repeat(64) }
    selectElement(store, 'studio/home', landed)
    rememberHash(frame, KEY.hash)
    rememberHash(frame, landed.hash)
    rememberInPlace(frame, KEY.hash, landed.hash)

    settleLanded(store, () => KEY.hash)

    expect(store.getState().element).toEqual(landed)
  })

  it('keeps the element once its frame shows the bytes it names', () => {
    const store = createSelectionStore()
    selectElement(store, 'studio/home', KEY)

    settleLanded(store, () => KEY.hash)

    expect(store.getState().element).toEqual(KEY)
  })
})

describe('toggleElement', () => {
  const PAGE = 'studio/home'
  const HASH = 'a'.repeat(64)
  const one = { frame: HERO, index: 3, hash: HASH }
  const two = { frame: HERO, index: 5, hash: HASH }
  const three = { frame: HERO, index: 7, hash: HASH }

  it('adds an element and keeps the one last picked as `element`', () => {
    const store = createSelectionStore()
    selectElement(store, PAGE, one)

    toggleElement(store, PAGE, two)

    expect(store.getState()).toMatchObject({
      frames: [HERO],
      element: two,
      elements: [one, two],
    })
  })

  it('takes a held element out, the last one left becoming `element`', () => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two, three])

    toggleElement(store, PAGE, three)

    expect(store.getState()).toMatchObject({
      element: two,
      elements: [one, two],
    })
  })

  it('leaves the frame selected once the last element is taken out', () => {
    const store = createSelectionStore()
    selectElement(store, PAGE, one)

    toggleElement(store, PAGE, one)

    expect(store.getState()).toMatchObject({ frames: [HERO], element: null })
    expect(selectedElements(store.getState())).toEqual([])
  })

  it('starts over in another frame with the element alone', () => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two])
    const elsewhere = { frame: ABOUT, index: 3, hash: HASH }

    toggleElement(store, PAGE, elsewhere)

    expect(store.getState()).toMatchObject({
      frames: [ABOUT],
      element: elsewhere,
      elements: [elsewhere],
    })
  })

  it('starts over on bytes other than the ones held', () => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two])
    const moved = { frame: HERO, index: 7, hash: 'b'.repeat(64) }

    toggleElement(store, PAGE, moved)

    expect(store.getState()).toMatchObject({ elements: [moved] })
  })

  it('selects the element from the frame with no element held', () => {
    const store = createSelectionStore()
    select(store, PAGE, [HERO])

    toggleElement(store, PAGE, one)

    expect(store.getState()).toMatchObject({ element: one, elements: [one] })
  })
})

describe('selectElements', () => {
  const PAGE = 'studio/home'
  const HASH = 'a'.repeat(64)
  const one = { frame: HERO, index: 3, hash: HASH }
  const two = { frame: HERO, index: 5, hash: HASH }

  it("keeps only the last key's frame and hash, each element once", () => {
    const store = createSelectionStore()

    selectElements(store, PAGE, [
      { frame: ABOUT, index: 1, hash: HASH },
      { frame: HERO, index: 1, hash: 'b'.repeat(64) },
      one,
      one,
      two,
    ])

    expect(store.getState()).toMatchObject({
      frames: [HERO],
      element: two,
      elements: [one, two],
    })
  })

  it('moves the elements under a renamed project', () => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two])

    renameSelection(store, 'studio', 'atelier')

    expect(store.getState().elements?.map(({ frame }) => frame)).toEqual([
      'atelier/home/hero',
      'atelier/home/hero',
    ])
    expect(store.getState().element?.frame).toBe('atelier/home/hero')
  })

  it.each([
    [
      'select',
      (store: SelectionStore) => select(store, PAGE, [ABOUT]),
      undefined,
    ],
    [
      'toggle',
      (store: SelectionStore) => toggle(store, PAGE, ABOUT),
      undefined,
    ],
    ['clear', (store: SelectionStore) => clear(store), undefined],
    [
      'selectElement',
      (store: SelectionStore) => selectElement(store, PAGE, two),
      [two],
    ],
  ])('is replaced by %s', (_name, act, expected) => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two])

    act(store)

    expect(store.getState().elements).toEqual(expected)
  })

  it('holds the color it selected through', () => {
    const store = createSelectionStore()

    selectElements(store, PAGE, [one, two], '4f46e5')

    expect(store.getState().using).toBe('4f46e5')
  })

  it.each([
    ['select', (store: SelectionStore) => select(store, PAGE, [ABOUT])],
    ['toggle', (store: SelectionStore) => toggle(store, PAGE, ABOUT)],
    ['clear', (store: SelectionStore) => clear(store)],
    [
      'selectElement',
      (store: SelectionStore) => selectElement(store, PAGE, two),
    ],
    [
      'selectSection',
      (store: SelectionStore) => selectSection(store, PAGE, 'Intro'),
    ],
    [
      'selecting elements with no color',
      (store: SelectionStore) => selectElements(store, PAGE, [one, two]),
    ],
    [
      'toggling an element',
      (store: SelectionStore) => toggleElement(store, PAGE, one),
    ],
  ])('forgets that color under %s', (_name, act) => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two], '4f46e5')

    act(store)

    expect(store.getState().using).toBeUndefined()
  })

  it('keeps that color through a rename', () => {
    const store = createSelectionStore()
    selectElements(store, PAGE, [one, two], '4f46e5')

    renameSelection(store, 'studio', 'atelier')

    expect(store.getState().using).toBe('4f46e5')
  })
})
