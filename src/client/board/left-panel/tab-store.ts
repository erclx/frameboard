import type { Layout } from 'react-resizable-panels'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

export type LeftTab = 'design' | 'theme' | 'assets'

const NONE: ReadonlySet<string> = new Set()

/**
 * The tab the left panel shows, held here so a palette action can open one,
 * and never saved, so a reload opens on Design. Another project opens on
 * Design too, which `project` tracks. The Layers rows each page has open and
 * the pages and layers split live here too, so a tab switch that remounts the
 * list reads them back.
 */
export const leftTabStore = createStore<{
  tab: LeftTab
  /** The project the panel last showed, null before it first mounts. */
  project: string | null
  /** By page ref, the frame refs and element row keys whose rows are open. */
  open: Readonly<Record<string, ReadonlySet<string>>>
  /** By split id, the pages and layers layout as it last settled. */
  splits: Readonly<Record<string, Layout>>
}>()(() => ({
  tab: 'design',
  project: null,
  open: {},
  splits: {},
}))

/** Follows a rename of the project the panel last showed, so it keeps its tab. */
export function renameLeftTab(before: string, after: string): void {
  if (leftTabStore.getState().project === before) {
    leftTabStore.setState({ project: after })
  }
}

/** The key an element's row is open under, beside its frame's, which is the frame ref. */
export function elementRowKey(frame: string, index: number): string {
  return `${frame}#${index}`
}

/** The rows open on a page, read reactively. */
export function useOpenRows(page: string): ReadonlySet<string> {
  return useStore(leftTabStore, (state) => state.open[page] ?? NONE)
}

/** Changes the rows open on a page, keeping the set when the change returns it. */
export function changeOpenRows(
  page: string,
  change: (open: ReadonlySet<string>) => ReadonlySet<string>,
): void {
  const before = leftTabStore.getState().open[page] ?? NONE
  const after = change(before)
  if (after === before) return
  leftTabStore.setState((state) => ({
    open: { ...state.open, [page]: after },
  }))
}

/** Opens these rows on a page, as a reveal or a wrap asks. */
export function openRows(page: string, keys: readonly string[]): void {
  changeOpenRows(page, (open) =>
    keys.every((key) => open.has(key)) ? open : new Set([...open, ...keys]),
  )
}

/** Holds the split's layout as it settled, which a remount restores. */
export function holdSplit(id: string, layout: Layout): void {
  leftTabStore.setState((state) => ({
    splits: { ...state.splits, [id]: layout },
  }))
}
