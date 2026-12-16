import {
  ArrowDown,
  ArrowUp,
  BringToFront,
  ClipboardPaste,
  Copy,
  CopyPlus,
  EyeOff,
  Lock,
  Scissors,
  SendToBack,
  Trash2,
} from 'lucide-react'
import { type RefObject, useEffect } from 'react'

import {
  type Action,
  refreshActions,
  registerActions,
} from '@/client/actions/registry'
import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { structure } from '@/client/live/structure'
import { align, distribute } from '@/shared/arrange'
import { isComponentName } from '@/shared/components'
import type { ElementTree } from '@/shared/records/elements'

import { ALIGNMENTS, DISTRIBUTIONS, NUDGE_REST_MS } from '../geometry/actions'
import type { Box } from '../geometry/box'
import { fitElements } from '../inspector/element/fit'
import { reportRefusal } from '../left-panel/page-actions'
import { type ModeStore, modeStore } from '../mode'
import { notesUi } from '../notes/tool'
import { guessFlow } from '../place/flow-guess'
import { unwrapElement } from '../place/unwrap'
import {
  cutElements,
  deleteElements,
  type DuplicatedElement,
  duplicateElements,
  moveElementTo,
  pasteHeldElements,
  type WrapRequest,
  wrapSelection,
} from '../place/write'
import {
  type ElementKey,
  select,
  selectedElements,
  selectElement,
  type SelectionStore,
  selectionStore,
} from '../selection'
import {
  type ClipboardStore,
  clipboardStore,
  holds,
  showHeld,
} from '../structure/actions'
import { type ElementFlag, flagElements } from './flags'
import { arrangeMembers, type GroupMember, moveMembers } from './group'
import { type GroupEdit, shownGroup, startGroupEdit } from './resize'
import { requestTree, treeOf, trees } from './tree'
import { down, sibling, siblingPlace, up } from './walk'

/** What a restack row is found by beside its label. */
const STACK_WORDS = ['layer', 'stack', 'order'] as const

/** The wrap's action, which the Layout section's header button runs. */
export const WRAP_ACTION = 'element.wrap'

/** The action hugging the selection's content on both axes, which the Resizing row's button runs. */
export const FIT_ACTION = 'element.fit'
/** Remove container's action, the inverse of the wrap. */
export const UNWRAP_ACTION = 'element.unwrap'

/** The document's own wrappers, which a wrap never moves. */
const ROOTS = new Set(['html', 'head', 'body'])

const NUDGES = [
  { name: 'Left', key: 'ArrowLeft', dx: -1, dy: 0 },
  { name: 'Right', key: 'ArrowRight', dx: 1, dy: 0 },
  { name: 'Up', key: 'ArrowUp', dx: 0, dy: -1 },
  { name: 'Down', key: 'ArrowDown', dx: 0, dy: 1 },
] as const

export interface ElementContext {
  /** The page the canvas shows. */
  page: () => string
  selection: SelectionStore
  mode: ModeStore
  /** A frame's tree as the server last answered it, null until it has. */
  treeOf: (ref: string) => ElementTree | null
  /** True while a note card is open, which takes Esc first. */
  noteOpen: () => boolean
  /** True while focus sits on the canvas or nowhere, so a focused control keeps Tab and Enter. */
  boardFocused: () => boolean
  /** True while this tab may write. */
  writable: () => boolean
  /** Runs `settle` at each press on the board, before the press reads where anything sits. */
  onPress: (settle: () => void) => void
  /** Deletes the selected elements, which `deleteElements` does on the board. */
  remove: (page: string, keys: readonly ElementKey[]) => void
  /** Lands a copy of each element beside its original, which `duplicateElements` does on the board. */
  duplicate: (page: string, elements: readonly DuplicatedElement[]) => void
  /** Holds the elements on the board clipboard, which `copyElements` does on the board. */
  copy: (page: string, keys: readonly ElementKey[]) => void
  /** Holds the elements and takes them out of their frame, which `cutElements` does on the board. */
  cut: (page: string, keys: readonly ElementKey[]) => void
  /** Lands the held elements right after `element`, or last in the frame with none, which `pasteHeldElements` does on the board. */
  paste: (
    page: string,
    target: { frame: string; element: ElementKey | null },
  ) => void
  /** True while the board clipboard holds elements rather than frames or nothing. */
  holdsElements: () => boolean
  /** Moves an element to the place `to` maps its own to among its siblings, which `moveElementTo` does on the board. */
  move: (
    page: string,
    key: ElementKey,
    to: (place: number, count: number) => number,
  ) => void
  /** The selected elements their live frame draws, fewer than named where one is hidden, which `shownGroup` reads on the board. */
  group: (keys: readonly ElementKey[]) => readonly GroupMember[] | null
  /** Starts a previewed edit of the selected elements, null when their frame is held, which `startGroupEdit` does on the board. */
  editGroup: (page: string, keys: readonly ElementKey[]) => GroupEdit | null
  /** Wraps the selected elements in one flow container, which `wrapSelection` does on the board. */
  wrap: (
    page: string,
    keys: readonly ElementKey[],
    request: WrapRequest,
  ) => void
  /** Hugs the elements' content on both axes, which `fitElements` does on the board. */
  fit: (page: string, keys: readonly ElementKey[]) => void
  /** Opens a selected text for typing, which the canvas's in-place edit does on the board. */
  openText: (key: ElementKey) => void
  /** Puts a container's children in its place and drops it, which `unwrapElement` does on the board. */
  unwrap: (page: string, key: ElementKey) => void
  /** Hides, shows, locks, or unlocks the elements, which `flagElements` does on the board. */
  flag: (
    page: string,
    keys: readonly ElementKey[],
    flag: ElementFlag,
    on: boolean,
  ) => void
}

/**
 * Whether focus sits on the page or the canvas. A note pin, its card, a media
 * bar, and a label's buttons sit in the canvas but are controls, so focus on
 * them keeps Enter and Tab for them.
 */
export function focusOnBoard(): boolean {
  const focused = document.activeElement
  return (
    !focused ||
    focused === document.body ||
    (focused.closest('[data-canvas]') !== null &&
      focused.closest(
        '[data-note-marker], [data-note-card], [data-media-bar], [data-label-control]',
      ) === null)
  )
}

/**
 * The keys walking a frame's elements, each enabled only with somewhere to move
 * so Esc at a frame falls through to clearing. Registered ahead of the
 * geometry actions, since the first enabled action holding a key runs.
 */
export function elementActions(context: ElementContext): Action[] {
  const { selection, mode } = context
  /** The one selected frame on this page, its element if any, and its tree when it agrees with that element's bytes. */
  const current = () => {
    const { page, frames, element } = selection.getState()
    const frame = frames[0]
    if (mode.getState().mode !== 'edit' || page !== context.page()) return null
    if (frames.length !== 1 || !frame) return null
    const tree = context.treeOf(frame)
    if (!tree || (element && element.hash !== tree.hash)) return null
    return { page, frame, at: element?.index ?? null, tree }
  }
  const go = (
    target: (
      tree: ElementTree['elements'],
      at: number | null,
    ) => number | null | undefined,
  ) => {
    const from = () => {
      const state = current()
      if (!state) return undefined
      const next = target(state.tree.elements, state.at)
      return next === undefined ? undefined : { ...state, next }
    }
    return {
      enabled: () => from() !== undefined,
      run: () => {
        const moved = from()
        if (!moved) return
        const { page, frame, next, tree } = moved
        if (next === null) select(selection, page, [frame])
        else {
          const key: ElementKey = { frame, index: next, hash: tree.hash }
          selectElement(selection, page, key)
        }
      },
    }
  }
  const fromElement =
    (
      step: (
        tree: ElementTree['elements'],
        at: number,
      ) => number | null | undefined,
    ) =>
    (tree: ElementTree['elements'], at: number | null) =>
      at === null ? undefined : step(tree, at)

  /** Enter and Tab also move focus or press a control, so they walk only while focus sits on the board. */
  const onBoard = (walk: ReturnType<typeof go>) => ({
    enabled: () => context.boardFocused() && walk.enabled(),
    run: walk.run,
  })
  const escape = go(fromElement(up))
  /** The selected element's row, for a key that reads what the element holds. */
  const selectedRow = () => {
    const state = current()
    if (!state || state.at === null) return null
    const { at, tree } = state
    const row = tree.elements.find((element) => element.index === at)
    return row ? { ...state, at, row } : null
  }
  // A copy stays closed to hand edits, so Enter steps into it no further than the copy.
  const intoChild = go((tree, at) => {
    const row = tree.find((element) => element.index === at)
    return row && isComponentName(row.tag) ? undefined : down(tree, at)
  })
  const typedText = () => {
    const selected = selectedRow()
    return selected?.row.textOnly && context.writable() ? selected : null
  }
  const elementSelected = () => {
    const { page, element } = selection.getState()
    return (
      mode.getState().mode === 'edit' &&
      page === context.page() &&
      Boolean(element)
    )
  }
  // Holds the press even at an end, so it never falls through to a frame's key.
  const shift = (step: 1 | -1) => ({
    enabled: () =>
      elementSelected() && context.writable() && context.boardFocused(),
    run: () => {
      const { page, element } = selection.getState()
      if (page && element) {
        context.move(page, element, (place) => place + step)
      }
    },
  })
  // Keyless, so it reads the tree with no focus test.
  const restack = (to: (place: number, count: number) => number) => {
    const moves = () => {
      const state = current()
      if (!state || state.at === null) return false
      const held = siblingPlace(state.tree.elements, state.at)
      if (!held) return false
      const place = to(held.place, held.count)
      return place !== held.place && place >= 0 && place < held.count
    }
    return {
      enabled: () => elementSelected() && context.writable() && moves(),
      run: () => {
        const { page, element } = selection.getState()
        if (page && element) context.move(page, element, to)
      },
    }
  }
  // With no free member the press falls through to the frame's nudge, unless one is hidden, whose frame would jump unseen.
  const nudged = () => {
    const state = selection.getState()
    if (!elementSelected() || !context.writable() || !context.boardFocused()) {
      return null
    }
    const keys = selectedElements(state)
    const members = context.group(keys)
    const holds =
      members &&
      (members.length < keys.length ||
        members.some(({ placed }) => placed !== null))
    return state.page && members && holds
      ? { page: state.page, keys, members }
      : null
  }
  // A nudge run keeps its elements, so its write names its start if the selection moves.
  let run: {
    keys: readonly ElementKey[]
    members: readonly GroupMember[]
    edit: GroupEdit
    dx: number
    dy: number
  } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    const done = run
    run = null
    if (!done) return
    const edits = moveMembers(done.members, done.dx, done.dy)
    if (edits.length > 0 && (done.dx !== 0 || done.dy !== 0)) {
      void done.edit.commit(edits)
    } else {
      done.edit.cancel()
    }
  }
  // A drag pressed while a run rests would start short of it, and the run's write would then undo the drag.
  context.onPress(flush)
  const nudge = (dx: number, dy: number) => ({
    enabled: () => nudged() !== null,
    run: () => {
      const keys = selectedElements(selection.getState())
      if (run && !sameKeys(run.keys, keys)) flush()
      if (!run) {
        const found = nudged()
        const edit = found ? context.editGroup(found.page, found.keys) : null
        if (!found || !edit) return
        run = { keys: found.keys, members: found.members, edit, dx: 0, dy: 0 }
      }
      run.dx += dx
      run.dy += dy
      run.edit.preview(moveMembers(run.members, run.dx, run.dy))
      clearTimeout(timer)
      timer = setTimeout(flush, NUDGE_REST_MS)
    },
  })
  const unmoved = (description: string) =>
    toast.add({ title: 'Nothing moved', description, type: 'warning' })
  // A flow member disables it, since its place is its container's alignment.
  const arrange = (
    least: number,
    arranged: (boxes: Record<string, Box>) => Record<string, Box>,
  ) => {
    const ready = () => {
      const state = selection.getState()
      if (!elementSelected() || !context.writable() || !state.page) return null
      const keys = selectedElements(state)
      const members = keys.length >= least ? context.group(keys) : null
      return members &&
        members.length >= least &&
        members.every(({ placed, locked }) => placed !== null && !locked)
        ? { page: state.page, keys, members }
        : null
    }
    return {
      enabled: () => ready() !== null,
      run: () => {
        const found = ready()
        if (!found) return
        const edits = arrangeMembers(found.members, arranged)
        // An enabled press is never silent: a refused write already toasts, so only these two cases are left to name.
        if (edits.length === 0) {
          unmoved('These shapes already line up.')
          return
        }
        const edit = context.editGroup(found.page, found.keys)
        if (!edit) return
        // The write lands with no reload, so the canvas and the next press read what is drawn here.
        edit.preview(edits)
        edit
          .commit(edits)
          .catch((error: unknown) =>
            unmoved(error instanceof Error ? error.message : String(error)),
          )
      },
    }
  }
  // Siblings alone, since moving an element between parents changes what it inherits.
  const wrappable = () => {
    const state = selection.getState()
    if (!elementSelected() || !context.writable() || !state.page) return null
    const keys = selectedElements(state)
    const [first] = keys
    const tree = first ? context.treeOf(first.frame) : null
    if (!first || !tree || tree.hash !== first.hash) return null
    const rows = keys.map(({ index }) =>
      tree.elements.find((row) => row.index === index),
    )
    const parent = rows[0]?.parent
    if (
      rows.some((row) => !row || row.parent !== parent || ROOTS.has(row.tag))
    ) {
      return null
    }
    const members = context.group(keys)
    return members?.length ? { page: state.page, keys, members } : null
  }
  // One element holding others, never a component copy or a part of one, which stay closed to hand edits.
  const unwrappable = () => {
    const state = selection.getState()
    if (!elementSelected() || !context.writable() || !state.page) return null
    const keys = selectedElements(state)
    const [key] = keys
    const tree = key ? context.treeOf(key.frame) : null
    if (keys.length !== 1 || !key || !tree || tree.hash !== key.hash) {
      return null
    }
    const rows = new Map(tree.elements.map((row) => [row.index, row]))
    const row = rows.get(key.index)
    if (!row || ROOTS.has(row.tag)) return null
    if (!tree.elements.some((child) => child.parent === key.index)) return null
    for (let at: typeof row | undefined = row; at;) {
      if (isComponentName(at.tag)) return null
      at = at.parent === null ? undefined : rows.get(at.parent)
    }
    return { page: state.page, key }
  }
  // The selected element, or the one selected frame, on the page the canvas shows.
  const pasteTarget = () => {
    const { page, frames, element } = selection.getState()
    const [frame] = frames
    if (
      mode.getState().mode !== 'edit' ||
      !context.writable() ||
      !context.holdsElements() ||
      page !== context.page() ||
      !page ||
      !frame ||
      (!element && frames.length !== 1)
    ) {
      return null
    }
    return element
      ? { page, frame: element.frame, element }
      : { page, frame, element: null }
  }
  // Each flag turns off only once every selected element holds it, as the frames' lock does.
  const flagged = (flag: ElementFlag) => {
    const held = () => {
      const state = selection.getState()
      if (!elementSelected() || !state.page) return null
      const keys = selectedElements(state)
      const tree = keys[0] ? context.treeOf(keys[0].frame) : null
      if (!tree || tree.hash !== keys[0]?.hash) return null
      const rows = keys.map(({ index }) =>
        tree.elements.find((row) => row.index === index),
      )
      return {
        page: state.page,
        keys,
        on: rows.every((row) => row?.[flag] === true),
      }
    }
    return {
      enabled: () => context.writable() && held() !== null,
      checked: () => held()?.on === true,
      run: () => {
        const found = held()
        if (found) context.flag(found.page, found.keys, flag, !found.on)
      },
    }
  }
  // No palette rows, since these keys need board focus the open palette holds.
  return [
    // Ahead of the frame's nudges, which hold the same keys.
    ...NUDGES.flatMap(({ name, key, dx, dy }): Action[] => [
      {
        id: `element.nudge${name}`,
        label: `Nudge ${name.toLowerCase()}`,
        group: 'selection',
        palette: false,
        keys: [key],
        repeat: true,
        ...nudge(dx, dy),
      },
      {
        id: `element.nudge${name}Far`,
        label: `Nudge ${name.toLowerCase()} 10 px`,
        group: 'selection',
        palette: false,
        keys: [`Shift+${key}`],
        repeat: true,
        ...nudge(dx * 10, dy * 10),
      },
    ]),
    // Ahead of the frames' aligns, which share their keys and palette names.
    ...ALIGNMENTS.map(({ id, label, alignment, key }): Action => ({
      id: elementArrangeId(id),
      label,
      group: 'arrange',
      palette: false,
      keys: [key],
      ...arrange(2, (boxes) => align(boxes, alignment)),
    })),
    ...DISTRIBUTIONS.map(({ id, label, axis, key }): Action => ({
      id: elementArrangeId(id),
      label,
      group: 'arrange',
      palette: false,
      keys: [key],
      ...arrange(3, (boxes) => distribute(boxes, axis)),
    })),
    {
      id: WRAP_ACTION,
      label: 'Use auto layout',
      group: 'selection',
      command: {
        label: 'Use auto layout',
        keywords: ['wrap', 'flex', 'container', 'group'],
      },
      keys: ['Shift+KeyA'],
      enabled: () => wrappable() !== null,
      run: () => {
        const found = wrappable()
        if (!found) return
        const placed = found.members.flatMap(({ placed }) =>
          placed ? [placed] : [],
        )
        context.wrap(found.page, found.keys, {
          flow: guessFlow(
            found.members.map(({ box }) => box),
            found.members.map(({ margin }) => margin),
          ),
          // A member in the flow keeps the container there too.
          spot:
            placed.length === found.members.length
              ? {
                  left: Math.min(...placed.map(({ left }) => left)),
                  top: Math.min(...placed.map(({ top }) => top)),
                }
              : null,
        })
      },
    },
    {
      id: FIT_ACTION,
      label: 'Resize to fit',
      group: 'selection',
      command: {
        label: 'Resize to fit',
        keywords: ['hug', 'shrink', 'size', 'content'],
      },
      keys: ['$mod+Alt+Shift+KeyR'],
      enabled: () => elementSelected() && context.writable(),
      run: () => {
        const state = selection.getState()
        const keys = selectedElements(state)
        if (state.page && keys.length > 0) context.fit(state.page, keys)
      },
    },
    {
      id: UNWRAP_ACTION,
      label: 'Remove container',
      group: 'selection',
      command: {
        label: 'Remove container',
        keywords: ['unwrap', 'ungroup', 'container', 'flatten'],
      },
      // Figma's two ungroup keys, the first printing in the menu and the palette.
      keys: ['$mod+Shift+KeyG', '$mod+Backspace'],
      enabled: () => unwrappable() !== null,
      run: () => {
        const found = unwrappable()
        if (found) context.unwrap(found.page, found.key)
      },
    },
    {
      id: 'element.down',
      label: 'Select child',
      group: 'selection',
      palette: false,
      keys: ['Enter'],
      ...onBoard(intoChild),
    },
    {
      id: 'element.type',
      label: 'Edit text',
      group: 'selection',
      palette: false,
      keys: ['Enter'],
      ...onBoard({
        enabled: () => typedText() !== null,
        run: () => {
          const typed = typedText()
          if (typed) {
            context.openText({
              frame: typed.frame,
              index: typed.at,
              hash: typed.tree.hash,
            })
          }
        },
      }),
    },
    {
      id: 'element.parent',
      label: 'Select parent',
      group: 'selection',
      palette: false,
      keys: ['Shift+Enter'],
      ...onBoard(escape),
    },
    {
      id: 'element.up',
      label: 'Select parent',
      group: 'selection',
      palette: false,
      keys: ['Escape'],
      // Holds Esc for an open note card or an armed tool before clearing the selection.
      enabled: () =>
        elementSelected() &&
        (context.noteOpen() ||
          (mode.getState().tool === 'move' && escape.enabled())),
      run: () => {
        if (!context.noteOpen()) escape.run()
      },
    },
    {
      id: 'element.delete',
      label: 'Delete',
      group: 'selection',
      command: { label: 'Delete element', icon: Trash2, keywords: ['remove'] },
      // The frame delete holds the same keys and stands aside while an element is selected.
      keys: ['Backspace', 'Delete'],
      enabled: () => elementSelected() && context.writable(),
      run: () => {
        const state = selection.getState()
        const keys = selectedElements(state)
        if (state.page && keys.length > 0) context.remove(state.page, keys)
      },
    },
    {
      id: 'element.duplicate',
      label: 'Duplicate',
      group: 'selection',
      command: { label: 'Duplicate element', icon: CopyPlus },
      // The frame duplicate holds the same key and stands aside while an element is selected.
      keys: ['$mod+KeyD'],
      enabled: () => elementSelected() && context.writable(),
      run: () => {
        const state = selection.getState()
        const keys = selectedElements(state)
        if (!state.page || keys.length === 0) return
        const members = context.group(keys)
        context.duplicate(
          state.page,
          keys.map((key) => ({
            key,
            placed:
              members?.find((member) => member.index === key.index)?.placed ??
              null,
          })),
        )
      },
    },
    // The frame copy, cut, and paste hold the same keys, standing aside while an element is selected or elements are held.
    {
      id: 'element.copy',
      label: 'Copy',
      group: 'selection',
      command: { label: 'Copy element', icon: Copy },
      keys: ['$mod+KeyC'],
      enabled: () => elementSelected() && context.writable(),
      run: () => {
        const state = selection.getState()
        const keys = selectedElements(state)
        if (state.page && keys.length > 0) context.copy(state.page, keys)
      },
    },
    {
      id: 'element.cut',
      label: 'Cut',
      group: 'selection',
      command: { label: 'Cut element', icon: Scissors },
      keys: ['$mod+KeyX'],
      enabled: () => elementSelected() && context.writable(),
      run: () => {
        const state = selection.getState()
        const keys = selectedElements(state)
        if (state.page && keys.length > 0) context.cut(state.page, keys)
      },
    },
    {
      id: 'element.paste',
      label: 'Paste',
      group: 'selection',
      command: { label: 'Paste elements', icon: ClipboardPaste },
      keys: ['$mod+KeyV'],
      enabled: () => pasteTarget() !== null,
      run: () => {
        const target = pasteTarget()
        if (!target) return
        const { page, ...into } = target
        context.paste(page, into)
      },
    },
    // Ahead of the frame's own, which hold the same keys.
    {
      id: 'element.hide',
      label: 'Hide',
      group: 'selection',
      command: { label: 'Hide or show element', icon: EyeOff },
      keys: ['$mod+Shift+KeyH'],
      ...flagged('hidden'),
    },
    {
      id: 'element.lock',
      label: 'Lock',
      group: 'selection',
      command: { label: 'Lock or unlock element', icon: Lock },
      keys: ['$mod+Shift+KeyL'],
      ...flagged('locked'),
    },
    {
      id: 'element.moveUp',
      label: 'Move up among siblings',
      group: 'selection',
      palette: false,
      // Alt+ArrowUp alone goes to all projects.
      keys: ['Alt+Shift+ArrowUp'],
      ...shift(-1),
    },
    {
      id: 'element.moveDown',
      label: 'Move down among siblings',
      group: 'selection',
      palette: false,
      keys: ['Alt+Shift+ArrowDown'],
      ...shift(1),
    },
    {
      id: 'element.toFront',
      label: 'Bring to front',
      group: 'selection',
      command: {
        label: 'Bring to front',
        icon: BringToFront,
        keywords: STACK_WORDS,
      },
      ...restack((_place, count) => count - 1),
    },
    // The menu's rows, since the move keys need board focus.
    {
      id: 'element.forward',
      label: 'Bring forward',
      group: 'selection',
      command: { label: 'Bring forward', icon: ArrowUp, keywords: STACK_WORDS },
      ...restack((place) => place + 1),
    },
    {
      id: 'element.backward',
      label: 'Send backward',
      group: 'selection',
      command: {
        label: 'Send backward',
        icon: ArrowDown,
        keywords: STACK_WORDS,
      },
      ...restack((place) => place - 1),
    },
    {
      id: 'element.toBack',
      label: 'Send to back',
      group: 'selection',
      command: {
        label: 'Send to back',
        icon: SendToBack,
        keywords: STACK_WORDS,
      },
      ...restack(() => 0),
    },
    {
      id: 'element.next',
      label: 'Select next sibling',
      group: 'selection',
      palette: false,
      keys: ['Tab'],
      ...onBoard(go(fromElement((tree, at) => sibling(tree, at, 1)))),
    },
    {
      id: 'element.previous',
      label: 'Select previous sibling',
      group: 'selection',
      palette: false,
      keys: ['Shift+Tab'],
      ...onBoard(go(fromElement((tree, at) => sibling(tree, at, -1)))),
    },
  ]
}

/**
 * Registers the element keys for the page a canvas shows, rereading them as
 * the selection, mode, notes, or trees change. `openText` holds the canvas's
 * in-place text edit, which Enter on a selected text opens.
 */
export function useElementActions(
  page: string,
  openText?: RefObject<((key: ElementKey) => void) | null>,
): void {
  useEffect(() => {
    const presses = new AbortController()
    const unregister = registerActions(
      elementActions({
        page: () => page,
        selection: selectionStore,
        mode: modeStore,
        treeOf,
        noteOpen: () => notesUi.getState().open !== null,
        boardFocused: focusOnBoard,
        writable: () => liveStore.getState().canWrite,
        onPress: (settle) =>
          addEventListener('pointerdown', settle, {
            capture: true,
            signal: presses.signal,
          }),
        remove: (at, keys) => void deleteElements(at, keys),
        duplicate: (at, elements) => void duplicateElements(at, elements),
        copy: (_at, keys) => copyElements(keys),
        cut: (at, keys) => void cutToClipboard(at, keys),
        paste: (at, target) => void pasteHeldElements(at, target),
        holdsElements: () => holds(clipboardStore, 'elements'),
        move: (at, key, to) => void moveElementTo(at, key, to),
        group: (keys) => shownGroup(document, keys),
        editGroup: startGroupEdit,
        wrap: (at, keys, request) => void wrapSelection(at, keys, request),
        fit: (at, keys) => void fitElements(at, keys),
        unwrap: (at, key) => void unwrapElement(at, key),
        flag: (at, keys, flag, on) => void flagElements(at, keys, flag, on),
        openText: (key) => openText?.current?.(key),
      }),
    )
    // Fetched on selection and on each reload, since the keys walk this tree.
    const fetchSelected = () => {
      const { frames } = selectionStore.getState()
      if (frames.length === 1 && frames[0]) requestTree(frames[0])
    }
    fetchSelected()
    const unsubscribe = [
      selectionStore.subscribe(fetchSelected),
      liveStore.subscribe((state, previous) => {
        if (state.reloads !== previous.reloads) fetchSelected()
      }),
      selectionStore.subscribe(refreshActions),
      modeStore.subscribe(refreshActions),
      liveStore.subscribe((state, previous) => {
        if (state.canWrite !== previous.canWrite) refreshActions()
      }),
      notesUi.subscribe(refreshActions),
      trees.store.subscribe(refreshActions),
      clipboardStore.subscribe(refreshActions),
    ]
    return () => {
      for (const stop of unsubscribe) stop()
      presses.abort()
      unregister()
    }
  }, [page, openText])
}

/** One element by the name its Layers row shows, or how many. */
function named(
  keys: readonly ElementKey[],
  read: typeof treeOf = treeOf,
): string {
  const [key] = keys
  if (keys.length !== 1 || !key) return `${keys.length} elements`
  const row = read(key.frame)?.elements.find(
    (element) => element.index === key.index,
  )
  return row?.name ?? 'the element'
}

/**
 * Cuts the elements onto the board clipboard and toasts what it holds, named
 * from the tree before the cut, whose reload no longer holds them.
 */
export async function cutToClipboard(
  page: string,
  keys: readonly ElementKey[],
  {
    cut = cutElements,
    clipboard = clipboardStore,
    read = treeOf,
  }: {
    cut?: typeof cutElements
    clipboard?: ClipboardStore
    read?: typeof treeOf
  } = {},
): Promise<void> {
  const title = `Cut ${named(keys, read)}`
  const held = await cut(page, keys)
  if (held) showHeld(clipboard, held, title)
}

/** Holds the elements on the board clipboard, toasting what it holds, since nothing on the canvas shows it. */
function copyElements(keys: readonly ElementKey[]): void {
  structure
    .copyElements(
      keys.map(({ frame, hash, index }) => ({ ref: frame, hash, index })),
    )
    .then(
      (held) => showHeld(clipboardStore, held, `Copied ${named(keys)}`),
      reportRefusal(`Couldn't copy ${named(keys)}`),
    )
}

/** The id an element's align or distribute takes beside the frames' `arrange.<name>`. */
export function elementArrangeId(frameId: string): string {
  return `element.${frameId.replace(/^arrange\./, '')}`
}

function sameKeys(a: readonly ElementKey[], b: readonly ElementKey[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (key, at) =>
        key.frame === b[at]?.frame &&
        key.index === b[at]?.index &&
        key.hash === b[at]?.hash,
    )
  )
}
