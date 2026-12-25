import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'

import { type LiveStore, movedRef } from '@/client/live/store'
import type { ListResult } from '@/shared/records/list'

import type { ModeStore } from './mode'

/**
 * One element inside a selected frame, in the edit address's terms: its
 * file index and the hash of the bytes the frame rendered when it was picked.
 */
export interface ElementKey {
  /** The frame ref, always the one selected frame. */
  frame: string
  index: number
  hash: string
}

/**
 * The frames selected on one page, by ref. Later rows extend it with
 * optional keys and keep `frames` as it is.
 */
export interface SelectionState {
  /** The page the frames sit on, null with nothing selected. */
  page: string | null
  frames: readonly string[]
  /**
   * An element inside the one selected frame, absent or null when the frame
   * itself is selected. With several selected, the last one picked.
   */
  element?: ElementKey | null
  /**
   * Every selected element, `element` last and holding it too, all in that one
   * frame at one hash. Absent when no element is selected.
   */
  elements?: readonly ElementKey[]
  /**
   * The color these elements were selected through, as Selection colors names
   * it. Every setter but a rename drops it, a hand edit's rekeying included,
   * since the elements may no longer hold it.
   */
  using?: string
  /**
   * The sections selected on `page`, by name, the last picked last, with no
   * frame. Every other setter leaves it absent, so a selection never mixes the
   * two, and it is never empty.
   */
  sections?: readonly string[]
}

export type SelectionStore = StoreApi<SelectionState>

export function createSelectionStore(): SelectionStore {
  return createStore<SelectionState>()(() => ({ page: null, frames: [] }))
}

/** Replaces the selection with these frames on `page`. */
export function select(
  store: SelectionStore,
  page: string,
  frames: readonly string[],
): void {
  store.setState({
    page,
    frames: [...new Set(frames)],
    element: null,
    elements: undefined,
    using: undefined,
    sections: undefined,
  })
}

/** Selects one section on `page`, and no frame with it. */
export function selectSection(
  store: SelectionStore,
  page: string,
  section: string,
): void {
  selectSections(store, page, [section])
}

/** Selects these sections on `page`, and no frame with them, or nothing for none. */
export function selectSections(
  store: SelectionStore,
  page: string,
  sections: readonly string[],
): void {
  if (sections.length === 0) {
    clear(store)
    return
  }
  store.setState({
    page,
    frames: [],
    element: null,
    elements: undefined,
    using: undefined,
    sections: [...new Set(sections)],
  })
}

/** Adds a section to the selected ones or takes it out, starting over from frames or on another page. */
export function toggleSection(
  store: SelectionStore,
  page: string,
  section: string,
): void {
  const held = sectionsOn(store.getState(), page)
  selectSections(
    store,
    page,
    held.includes(section)
      ? held.filter((name) => name !== section)
      : [...held, section],
  )
}

/** What a right-click on a section selects: it alone, unless it is one of those already selected. */
export function keepOrSelectSection(
  store: SelectionStore,
  page: string,
  section: string,
): void {
  if (sectionsOn(store.getState(), page).includes(section)) return
  selectSection(store, page, section)
}

const NO_SECTIONS: readonly string[] = []

/** The sections selected on `page`, the last picked last, none while another page holds the selection. */
export function sectionsOn(
  { page: current, sections }: SelectionState,
  page: string,
): readonly string[] {
  return (current === page && sections) || NO_SECTIONS
}

/** Selects one element, and with it its frame alone, on `page`. */
export function selectElement(
  store: SelectionStore,
  page: string,
  element: ElementKey,
): void {
  store.setState({
    page,
    frames: [element.frame],
    element,
    elements: [element],
    using: undefined,
    sections: undefined,
  })
}

/**
 * Selects these elements, and with them their frame alone, on `page`. The
 * last is the one picked, and only those at its frame and hash are kept, once
 * each, since one write addresses one frame's bytes.
 */
export function selectElements(
  store: SelectionStore,
  page: string,
  keys: readonly ElementKey[],
  using?: string,
): void {
  const element = keys.at(-1)
  if (!element) return
  const held = keys.filter(
    (key, at) =>
      key.frame === element.frame &&
      key.hash === element.hash &&
      keys.findIndex(({ index }) => index === key.index) === at,
  )
  store.setState({
    page,
    frames: [element.frame],
    element,
    elements: held.some((key) => key === element)
      ? held
      : [...held.filter((key) => key.index !== element.index), element],
    using,
    sections: undefined,
  })
}

/**
 * Adds an element to the selected ones or takes it out, leaving its frame
 * selected once none is left. An element in another frame, or at other bytes
 * than the held ones, starts a new selection of it alone.
 */
export function toggleElement(
  store: SelectionStore,
  page: string,
  key: ElementKey,
): void {
  const state = store.getState()
  const held = selectedElements(state)
  const [first] = held
  if (
    state.page !== page ||
    first?.frame !== key.frame ||
    first.hash !== key.hash
  ) {
    selectElement(store, page, key)
    return
  }
  const kept = held.filter(({ index }) => index !== key.index)
  if (kept.length === held.length) selectElements(store, page, [...held, key])
  else if (kept.length > 0) selectElements(store, page, kept)
  else select(store, page, [key.frame])
}

/** Every selected element, for a state a setter wrote or one holding `element` alone. */
export function selectedElements({
  element,
  elements,
}: SelectionState): readonly ElementKey[] {
  return elements ?? (element ? [element] : [])
}

/** Adds a frame to the selection or takes it out, starting over on another page. */
export function toggle(store: SelectionStore, page: string, ref: string): void {
  const { page: current, frames } = store.getState()
  if (current !== page) {
    select(store, page, [ref])
    return
  }
  const next = frames.includes(ref)
    ? frames.filter((frame) => frame !== ref)
    : [...frames, ref]
  store.setState({
    page: next.length === 0 ? null : page,
    frames: next,
    element: null,
    elements: undefined,
    using: undefined,
    sections: undefined,
  })
}

export function clear(store: SelectionStore): void {
  const { page, frames, element, sections } = store.getState()
  if (page === null && frames.length === 0 && !element && !sections) return
  store.setState({
    page: null,
    frames: [],
    element: null,
    elements: undefined,
    using: undefined,
    sections: undefined,
  })
}

/**
 * Moves the selection under a renamed project or page to its new refs. It
 * runs ahead of the renamed board, whose prune drops any ref it does not hold.
 */
export function renameSelection(
  store: SelectionStore,
  before: string,
  after: string,
): void {
  const { page, frames, element, elements } = store.getState()
  if (page === null) return
  const move = (ref: string) => movedRef(ref, before, after)
  const moved = elements?.map((key) => ({ ...key, frame: move(key.frame) }))
  store.setState({
    page: move(page),
    frames: frames.map(move),
    element: element
      ? (moved?.at(-1) ?? { ...element, frame: move(element.frame) })
      : element,
    elements: moved,
  })
}

/**
 * Keeps only the selected frames or sections the board still shows on the
 * selected page, so a deleted, hidden, or moved one never stays selected.
 */
export function pruneSelection(store: SelectionStore, board: ListResult): void {
  const { page, frames, sections } = store.getState()
  if (page === null) return
  const shownPage = board.projects
    .flatMap((project) => project.pages)
    .find((candidate) => candidate.ref === page)
  if (sections) {
    const kept = sections.filter((name) =>
      shownPage?.sections.some((held) => held.name === name),
    )
    if (kept.length < sections.length) selectSections(store, page, kept)
    return
  }
  const shown = new Set(
    shownPage?.frames
      .filter((frame) => !frame.hidden)
      .map((frame) => frame.ref),
  )
  const kept = frames.filter((frame) => shown.has(frame))
  if (kept.length === frames.length) return
  if (kept.length === 0) clear(store)
  else {
    store.setState({
      frames: kept,
      element: null,
      elements: undefined,
      using: undefined,
    })
  }
}

/**
 * Ties the selection to the page a canvas shows while it is mounted:
 * another page's selection clears, Play clears it, and every board the
 * server sends prunes it. Returns the function that stops following.
 */
export function followSelection(
  store: SelectionStore,
  page: string,
  live: LiveStore,
  mode: ModeStore,
): () => void {
  if (store.getState().page !== page) clear(store)
  const board = live.getState().board
  if (board) pruneSelection(store, board)
  const unsubscribeLive = live.subscribe((state, previous) => {
    if (state.board && state.board !== previous.board) {
      pruneSelection(store, state.board)
    }
  })
  const unsubscribeMode = mode.subscribe((state) => {
    if (state.mode === 'play') clear(store)
  })
  return () => {
    unsubscribeMode()
    unsubscribeLive()
  }
}

/** Writes in flight that will answer a frame's new hash, by frame ref, or under null for any frame. */
const awaiting = new Map<string | null, number>()

/**
 * Marks a write in flight, so a reload landing before its answer leaves the
 * hash check to the write. Only a `live` write keeps the frame's live hashes,
 * so no reload of bytes shown before another write is skipped.
 */
export function awaitHash(ref: string | null, live = false): () => void {
  if (!live) forgetLiveHashes(ref)
  awaiting.set(ref, (awaiting.get(ref) ?? 0) + 1)
  let done = false
  return () => {
    if (done) return
    done = true
    awaiting.set(ref, (awaiting.get(ref) ?? 1) - 1)
    for (const waiter of settling) {
      if (!awaitingHash(waiter.ref)) {
        settling.delete(waiter)
        waiter.resolve()
      }
    }
  }
}

/** Reloads waiting for a frame's writes to settle. */
const settling = new Set<{ ref: string; resolve: () => void }>()

/** Resolves once no write that will answer `ref`'s hash is in flight, at once when none is. */
export function whenSettled(ref: string): Promise<void> {
  if (!awaitingHash(ref)) return Promise.resolve()
  return new Promise((resolve) => settling.add({ ref, resolve }))
}

/**
 * The hashes live writes answered by frame, oldest first, since the frame's
 * last write of any other kind or last real reload. The page shows each the
 * moment its answer lands, since the preview already drew every declaration.
 */
const liveWritten = new Map<string, string[]>()

/** Notes bytes a live write left a frame at, which its page already shows. */
export function rememberLiveHash(ref: string, hash: string): void {
  const held = (liveWritten.get(ref) ?? []).filter((known) => known !== hash)
  liveWritten.set(ref, [...held, hash].slice(-WRITTEN_CAP))
}

/**
 * Whether a reload of `ref` into the bytes `hash` names can be skipped, being
 * bytes a live write left it at, and forgets the live hashes older than it,
 * since a later reload of those would put back bytes the file has moved past.
 */
export function takeLiveHash(ref: string, hash: string): boolean {
  const held = liveWritten.get(ref) ?? []
  const at = held.indexOf(hash)
  if (at === -1) return false
  liveWritten.set(ref, held.slice(at))
  return true
}

/** Forgets a frame's live hashes, or every frame's under null. */
export function forgetLiveHashes(ref: string | null): void {
  if (ref === null) liveWritten.clear()
  else liveWritten.delete(ref)
}

/** The hashes of bytes the board's own writes left each frame at, newest last. */
const written = new Map<string, string[]>()

/** How many of a frame's own hashes are kept, past which the oldest is forgotten. */
const WRITTEN_CAP = 100

/** Notes bytes a write of the board's own left a frame at, so a late reload of them keeps the element. */
export function rememberHash(ref: string, hash: string): void {
  const held = (written.get(ref) ?? []).filter((known) => known !== hash)
  written.set(ref, [...held, hash].slice(-WRITTEN_CAP))
}

/** The hashes of one frame's bytes whose elements hold the same indices, by each hash, as writes that moved none left them. */
const sameIndices = new Map<string, Set<string>>()

/** Notes a write of the board's own that left every element at its index, so a key read before it names the same one after. */
export function rememberInPlace(ref: string, from: string, to: string): void {
  const at = (hash: string) => `${ref}\n${hash}`
  const shared = new Set([
    ...(sameIndices.get(at(from)) ?? [from]),
    ...(sameIndices.get(at(to)) ?? [to]),
  ])
  for (const hash of shared) sameIndices.set(at(hash), shared)
}

/** Whether every element holds the same index in both bytes of a frame, as far as the board's own writes tell. */
export function sharesIndices(ref: string, a: string, b: string): boolean {
  return a === b || (sameIndices.get(`${ref}\n${a}`)?.has(b) ?? false)
}

/** The bytes the board's own writes last left a frame at, or null for a frame it never wrote. */
export function lastWritten(ref: string): string | null {
  return written.get(ref)?.at(-1) ?? null
}

/**
 * Moves the selected elements onto the bytes their frame shows, when those are
 * the last the board wrote and no write on the way moved an index, as for an
 * element picked while another's edit was still landing. Answers whether it did.
 */
export function followInPlace(
  store: SelectionStore,
  shown: string | null,
): boolean {
  const state = store.getState()
  const { page, element } = state
  if (!page || !element || shown === null || shown === element.hash) {
    return false
  }
  if (lastWritten(element.frame) !== shown) return false
  if (!sharesIndices(element.frame, element.hash, shown)) return false
  selectElements(
    store,
    page,
    selectedElements(state).map((key) => ({ ...key, hash: shown })),
  )
  return true
}

/**
 * Whether a frame on other bytes may keep its element, because a write in
 * flight will answer it or the board's own write left those bytes.
 */
export function awaitingHash(ref: string, hash?: string | null): boolean {
  if ((awaiting.get(ref) ?? 0) > 0 || (awaiting.get(null) ?? 0) > 0) {
    return true
  }
  return hash != null && (written.get(ref)?.includes(hash) ?? false)
}

/**
 * The skipped hash check, run after a refusal, which means the file holds
 * other bytes, so a frame already showing them drops its element to the frame.
 */
export function settleRefused(
  store: SelectionStore,
  shown: (ref: string) => string | null,
): void {
  const { page, element } = store.getState()
  if (!page || !element || awaitingHash(element.frame)) return
  const hash = shown(element.frame)
  if (hash !== null && hash !== element.hash)
    select(store, page, [element.frame])
}

/**
 * The skipped hash check, run after a landing. Bytes the board's own writes
 * left keep the element, and any other bytes are another writer's, so it drops.
 */
export function settleLanded(
  store: SelectionStore,
  shown: (ref: string) => string | null,
): void {
  const { page, element } = store.getState()
  if (!page || !element || awaitingHash(element.frame)) return
  const hash = shown(element.frame)
  if (followInPlace(store, hash)) return
  if (
    hash !== null &&
    hash !== element.hash &&
    !awaitingHash(element.frame, hash)
  ) {
    select(store, page, [element.frame])
  }
}

/** The board's one selection, which this row writes and later rows read and extend. */
export const selectionStore = createSelectionStore()

export function useSelection<T>(selector: (state: SelectionState) => T): T {
  return useStore(selectionStore, selector)
}
