import { Component } from 'lucide-react'
import { useEffect } from 'react'
import { createStore } from 'zustand/vanilla'

import {
  type Action,
  refreshActions,
  registerActions,
} from '@/client/actions/registry'
import { liveStore } from '@/client/live/store'
import { isComponentName } from '@/shared/components'
import type { ElementTree } from '@/shared/records/elements'

import { treeOf, trees } from '../element/tree'
import { type ModeStore, modeStore } from '../mode'
import {
  clear,
  type ElementKey,
  select,
  selectedElements,
  type SelectionStore,
  selectionStore,
} from '../selection'

/** Create component's dialog, open on the element it makes a main of. */
export interface CreateTarget {
  page: string
  key: ElementKey
  /** The element's name in its frame's tree, which the dialog's name grows from. */
  label: string
}

/** The element Create component's dialog is open on, null while it is closed. */
export const createDialogStore = createStore<{ target: CreateTarget | null }>()(
  () => ({ target: null }),
)

/** The document's own wrappers, which no main can be made of. */
const ROOTS = new Set(['html', 'head', 'body'])

/** Create component's action, bound to Ctrl Alt K beside Wrap in container. */
export const CREATE_ACTION = 'component.create'

/** Edit main's action, which opens the selected copy's main in the main view. */
export const EDIT_MAIN_ACTION = 'component.edit-main'

export interface ComponentContext {
  selection: SelectionStore
  mode: ModeStore
  treeOf: (ref: string) => ElementTree | null
  writable: () => boolean
  /** Opens the main view on a copy's main, returning to its frame on Done. */
  editMain: (project: string, name: string, frame: string) => void
}

/** The one selected element and its tree row, null for none, several, or a row the tree lacks. */
function oneElement({ selection, treeOf: read }: ComponentContext) {
  const state = selection.getState()
  const held = selectedElements(state)
  const element = state.element
  if (!element || held.length > 1 || state.page === null) return null
  const tree = read(element.frame)
  if (!tree || tree.hash !== element.hash) return null
  const row = tree.elements.find((entry) => entry.index === element.index)
  return row ? { page: state.page, key: element, row } : null
}

/** The actions making a main of the selected element and opening a copy's main. */
export function componentActions(context: ComponentContext): Action[] {
  const editing = () => context.mode.getState().mode === 'edit'
  const makeable = () => {
    const found = oneElement(context)
    if (!found || !editing() || !context.writable()) return null
    return ROOTS.has(found.row.tag) ? null : found
  }
  const copy = () => {
    const found = oneElement(context)
    return found && editing() && isComponentName(found.row.tag) ? found : null
  }
  return [
    {
      id: CREATE_ACTION,
      label: 'Create component',
      group: 'selection',
      command: {
        label: 'Create component',
        icon: Component,
        keywords: ['component', 'main', 'reuse', 'symbol'],
      },
      keys: ['$mod+Alt+KeyK'],
      enabled: () => makeable() !== null,
      run: () => {
        const found = makeable()
        if (!found) return
        createDialogStore.setState({
          target: { page: found.page, key: found.key, label: found.row.name },
        })
      },
    },
    {
      id: EDIT_MAIN_ACTION,
      label: 'Edit main',
      group: 'selection',
      command: {
        label: 'Edit main component',
        icon: Component,
        keywords: ['component', 'main', 'isolate'],
      },
      enabled: () => copy() !== null,
      run: () => {
        const found = copy()
        if (!found) return
        const [project = ''] = found.key.frame.split('/')
        context.editMain(project, found.row.tag, found.key.frame)
      },
    },
  ]
}

/**
 * Opens the main view on `name`'s main from the frame `frame`, clearing the
 * selection so no canvas key acts on what the view covers.
 */
export function enterMain(
  project: string,
  name: string,
  frame: string,
  { mode = modeStore, selection = selectionStore } = {},
): void {
  clear(selection)
  mode.setState({ main: { project, name, frame }, sheet: null })
}

/** Leaves the main view, selecting the frame it was opened from again. */
export function leaveMain({
  mode = modeStore,
  selection = selectionStore,
} = {}): void {
  const { main } = mode.getState()
  mode.setState({ main: null })
  if (!main) return
  const page = main.frame.split('/').slice(0, 2).join('/')
  select(selection, page, [main.frame])
}

/**
 * Closes the main view once the board shows another page than the frame it
 * was opened from, so it never covers a canvas it was not opened over.
 */
export function closeMainOff(
  page: string | undefined,
  mode: ModeStore = modeStore,
): void {
  const { main } = mode.getState()
  if (!main) return
  if (main.frame.split('/').slice(0, 2).join('/') !== page) {
    mode.setState({ main: null })
  }
}

/** Closes the main view whenever the shown page moves off its frame's page, `page` being `<project>/<page>`. */
export function useMainOnPage(
  page: string | undefined,
  mode: ModeStore = modeStore,
): void {
  useEffect(() => {
    closeMainOff(page, mode)
    return mode.subscribe(() => closeMainOff(page, mode))
  }, [page, mode])
}

/** Registers the component actions while a canvas shows a page, rereading them as the selection, mode, or trees change. */
export function useComponentActions(): void {
  useEffect(() => {
    const unregister = registerActions(
      componentActions({
        selection: selectionStore,
        mode: modeStore,
        treeOf,
        writable: () => liveStore.getState().canWrite,
        editMain: (project, name, frame) => enterMain(project, name, frame),
      }),
    )
    const unsubscribe = [
      selectionStore.subscribe(refreshActions),
      modeStore.subscribe(refreshActions),
      trees.store.subscribe(refreshActions),
    ]
    return () => {
      for (const stop of unsubscribe) stop()
      unregister()
    }
  }, [])
}
