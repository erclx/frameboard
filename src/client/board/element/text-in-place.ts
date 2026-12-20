import { createStore } from 'zustand/vanilla'

import { type FramePoint, isTextEditEnd } from '@/shared/frame-bridge/messages'
import { pageBox } from '@/shared/frame-device'
import type { FrameRecord } from '@/shared/records/list'

import { request, subscribe } from '../bridge/channel'
import { shownHashOf, subscribeShown } from '../bridge/shown'
import { selectedElementBox } from '../geometry/hit'
import type { ElementChange } from '../inspector/element/write'
import { modeStore } from '../mode'
import type { BoardPoint } from '../notes/pick'
import { type ElementKey, type SelectionStore, whenSettled } from '../selection'
import { endNewText, isNewText, newTextStore } from './new-text'

/**
 * Sends the changes one edit makes to the element at `key` as one write and
 * one undo step, answering whether they were written.
 */
export type WriteText = (
  changes: readonly ElementChange[],
  key: ElementKey,
) => Promise<boolean>

/** An in-place text edit the board can end or move the caret of, open or still waiting on its frame. */
export interface TextEditing {
  /** Ends the edit with nothing written, the old text shown again. */
  cancel: () => void
  /** Whether the frame holds the edit open now, read at once so a press can be kept from the board. */
  isOpen: () => boolean
  /** Moves the caret to a frame point, answering whether the point fell in the text being edited. */
  caretAt: (at: FramePoint) => Promise<boolean>
}

/** Where an in-place text edit opens, and whether an element with no text may. */
export interface TextEditOptions {
  /** A frame point picking the run of text beside child elements. */
  at?: FramePoint
  /** Opens an element holding no text, as only a placed Text is, holding a caret. */
  empty?: boolean
  /** Takes an end leaving no text, in place of a write, `gone` when its page went rather than its caret. */
  blank?: (gone: boolean) => void
}

/** An in-place text edit the board asked a frame to open. */
export interface TextEdit extends TextEditing {
  /** Whether the frame opened it, false for an element holding anything but text. */
  opened: Promise<boolean>
}

/** The text open for typing in its frame, which the overlay rings in place of its selection outline. */
export const editingTextStore = createStore<{ key: ElementKey | null }>()(
  () => ({ key: null }),
)

/** A frame's live iframe on the board, or null for a placeholder. */
function shownFrame(
  container: ParentNode,
  ref: string,
): HTMLIFrameElement | null {
  return container.querySelector<HTMLIFrameElement>(
    `[data-frame="${CSS.escape(ref)}"] iframe`,
  )
}

/**
 * Calls `gone` once the page an iframe shows goes away, by a reload or with
 * the iframe itself, until the answer is called. The page's own last word
 * cannot be waited on, since it posts with no window the board can check.
 */
function oncePageGone(iframe: HTMLIFrameElement, gone: () => void): () => void {
  const stopShown = subscribeShown((changed) => {
    if (changed === iframe && shownHashOf(iframe) === null) leave()
  })
  const removal = new MutationObserver(() => {
    if (!iframe.isConnected) leave()
  })
  removal.observe(iframe.ownerDocument, { childList: true, subtree: true })
  const stop = () => {
    stopShown()
    removal.disconnect()
  }
  function leave() {
    stop()
    gone()
  }
  return stop
}

/**
 * Opens an element's text for typing in the frame showing the key's bytes,
 * and writes what the frame commits. A frame-local `at` opens the run of text
 * under it beside child elements, and its page going ends it with nothing sent.
 */
export function editTextInPlace(
  container: ParentNode,
  key: ElementKey,
  write: WriteText,
  { at, empty = false, blank }: TextEditOptions = {},
): TextEdit {
  const iframe = shownFrame(container, key.frame)
  if (!iframe) {
    return {
      opened: Promise.resolve(false),
      cancel: () => {},
      isOpen: () => false,
      caretAt: () => Promise.resolve(false),
    }
  }
  const focused = document.activeElement
  let open = false
  const unmark = () => {
    if (editingTextStore.getState().key === key)
      editingTextStore.setState({ key: null })
  }
  // Focus goes back where it was, from the new page too, which a reload hands it to first.
  const giveBack = () => {
    const held = document.activeElement
    if (held !== iframe && held !== shownFrame(container, key.frame)) return
    if (held instanceof HTMLElement) held.blur()
    if (focused instanceof HTMLElement) focused.focus()
  }
  // A frame on another origin cannot take focus itself, so the board hands it over.
  iframe.focus()
  const edit = subscribe(
    iframe,
    'text-edit',
    {
      index: key.index,
      hash: key.hash,
      ...(at ? { at } : {}),
      ...(empty ? { empty } : {}),
    },
    (end) => {
      if (!isTextEditEnd(end)) return
      over()
      giveBack()
      if (end.kind === 'closed') {
        blank?.(false)
        return
      }
      if (blank && end.text.trim() === '') {
        blank(false)
        void request(iframe, 'text-written', { edit: edit.id, written: false })
        return
      }
      const changes: ElementChange[] = [
        end.run === undefined
          ? { kind: 'text', value: end.text }
          : { kind: 'text', value: end.text, run: end.run },
      ]
      if (end.breaks) {
        changes.push({
          kind: 'style',
          property: 'white-space',
          value: 'pre-line',
        })
      }
      void write(changes, key).then((written) =>
        request(iframe, 'text-written', { edit: edit.id, written }),
      )
    },
  )
  const stopWatching = oncePageGone(iframe, () => {
    const typing = open
    // An edit still waiting answers unopened, which hands focus back itself.
    over()
    if (!typing) return
    giveBack()
    blank?.(true)
  })
  function over() {
    open = false
    stopWatching()
    edit.close()
    unmark()
  }
  const opened = edit.opened.then((value) => {
    if (value === true) {
      open = true
      editingTextStore.setState({ key })
      return true
    }
    stopWatching()
    giveBack()
    return false
  })
  return {
    opened,
    cancel: over,
    isOpen: () => open && iframe.isConnected,
    caretAt: async (at) =>
      open &&
      (await request(iframe, 'text-caret', { edit: edit.id, at })) === true,
  }
}

/**
 * The point in the edited element's frame a board point falls on, when it
 * falls inside the outline the selection draws for `key`, else null. Read
 * from the drawn outline, so a press decides at once, a frame behind typing.
 */
export function pressInEdit(
  layer: ParentNode,
  frames: readonly FrameRecord[],
  key: ElementKey,
  at: BoardPoint,
): FramePoint | null {
  const box = selectedElementBox(layer)
  if (
    !box ||
    at.x < box.x ||
    at.x > box.x + box.width ||
    at.y < box.y ||
    at.y > box.y + box.height
  ) {
    return null
  }
  return framePoint(frames, key.frame, at)
}

/** A board point in the viewport of the frame `ref` names, or null for a frame not drawn. */
export function framePoint(
  frames: readonly FrameRecord[],
  ref: string,
  at: BoardPoint,
): FramePoint | null {
  const frame = frames.find((candidate) => candidate.ref === ref)
  if (!frame) return null
  const page = pageBox(frame.box, frame.device, frame.turn)
  return { x: at.x - page.x, y: at.y - page.y }
}

/** What a menu, a popover, or a picker draws in, outside the panel that opened it. */
const PORTAL = '[data-base-ui-portal]'

/**
 * Whether a press went to the inspector, or to a menu or a picker, which
 * nothing but the inspector opens while a Text waits.
 */
function inInspector(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(`[data-inspector], ${PORTAL}`) !== null
  )
}

/** Whether a press went to the toolbar's Undo, which answers for itself what it undoes. */
function onUndo(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('[data-action="edit.undo"]') !== null
  )
}

/** Whether a key pressed here belongs to a control rather than the board. */
function inControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      `button, a, input, select, textarea, [contenteditable], [role], ${PORTAL}`,
    ) !== null
  )
}

/** Runs `run` once the control the event is on has had its turn with it. */
function afterEvent(run: () => void): void {
  setTimeout(run)
}

/** What a placed Text still to be used shows, a caret to type at or the hint alone while the inspector styles it. */
type Showing = 'caret' | 'hint'

/**
 * Opens a placed Text once its frame shows it, waiting under its hint through
 * a press in the inspector. It ends written, or blank and handed to `remove`
 * once at the key it then holds, marked as `leaving` with the page.
 */
export function editTextWhenShown(
  container: HTMLElement,
  placed: ElementKey,
  write: WriteText,
  selection: SelectionStore,
  remove: (leaving: boolean, key: ElementKey) => void,
): TextEditing {
  const board = container.ownerDocument.defaultView ?? window
  /** The Text at the bytes its last write left, which its selection follows. */
  let key = placed
  let showing: Showing = 'caret'
  /** The edit asked of the bytes its frame shows, opening or open. */
  let caret: TextEdit | null = null
  /** Takes the hint off the page, set while it waits with no caret. */
  let unhint: (() => void) | null = null
  /** Whether the press that took the caret landed in the inspector. */
  let styling = false
  /** Whether that press was on Undo, whose click then takes the Text out alone. */
  let undoing = false
  /** Answers an undo that came before the frame said whether its caret held words. */
  let answerUndo: ((taken: boolean) => void) | null = null
  let ended = false

  const drop = () => {
    const held = caret
    caret = null
    held?.cancel()
    unhint?.()
    unhint = null
  }
  const end = (blank: boolean, leaving = false) => {
    if (ended) return
    ended = true
    for (const stop of stops) stop()
    drop()
    if (isNewText(newTextStore.getState(), key)) endNewText()
    if (!blank) return
    remove(leaving, key)
    answerUndo?.(true)
  }
  const ring = () =>
    newTextStore.setState(({ drawn }) => ({ drawn: drawn + 1 }))

  /** Shows the caret or the hint once the frame shows the Text's bytes, which each reload asks again. */
  const show = () => {
    if (ended) return
    const iframe = shownFrame(container, key.frame)
    if (!iframe || shownHashOf(iframe) !== key.hash) return
    if (showing === 'caret') openCaret()
    else hint(iframe)
  }
  const openCaret = () => {
    if (caret) return
    unhint?.()
    unhint = null
    const written: WriteText = async (changes, at) => {
      end(false)
      const landed = await write(changes, at)
      answerUndo?.(false)
      return landed
    }
    const edit = editTextInPlace(container, key, written, {
      empty: true,
      blank: (gone) => {
        if (caret !== edit) return
        caret = null
        if (gone) return reloaded()
        // An undo already asked is answered by the Text going.
        if (answerUndo || !(styling || undoing)) return end(true)
        wait()
      },
    })
    caret = edit
    void edit.opened.then((opened) => {
      if (caret !== edit) return
      if (opened) {
        ring()
        return
      }
      caret = null
      // A frame gone to other bytes is asked again there, and one still on these has had its turn.
      const iframe = shownFrame(container, key.frame)
      if (iframe && shownHashOf(iframe) === key.hash) end(true)
    })
  }
  const hint = (iframe: HTMLIFrameElement) => {
    if (unhint) return
    const { opened, close } = subscribe(
      iframe,
      'text-hint',
      { index: key.index, hash: key.hash },
      () => {},
    )
    unhint = close
    void opened.then((hinted) => {
      if (unhint !== close) return
      if (hinted) ring()
      // Words reached it without its caret, so it is in use.
      if (hinted === false) end(false)
    })
  }
  /** Follows a page reloading under the Text, which its own write does, or ends with a frame that left. */
  const reloaded = () => {
    unhint = null
    // Its own style write can reload it before its caret's end is heard.
    if (styling) showing = 'hint'
    if (!shownFrame(container, key.frame)) end(true)
    else show()
  }
  const wait = () => {
    showing = 'hint'
    drop()
    show()
  }
  /** Brings the caret back, once a write the field just left has landed, since its reload would take it. */
  const reopen = async () => {
    showing = 'caret'
    styling = false
    const { activeElement } = document
    if (activeElement instanceof HTMLElement) activeElement.blur()
    await new Promise<void>((resolve) => {
      afterEvent(resolve)
    })
    await whenSettled(key.frame)
    if (showing === 'caret') show()
  }

  const takeOut = async (): Promise<boolean> => {
    // Ctrl+Z over a Text given a style undoes the style, where a press on Undo is a press away from it.
    if (showing === 'hint' && !undoing && key.hash !== placed.hash) return false
    if (showing === 'hint' || !caret?.isOpen()) {
      end(true)
      return true
    }
    const answer = new Promise<boolean>((resolve) => {
      answerUndo = resolve
    })
    const { activeElement } = document
    if (activeElement instanceof HTMLElement) activeElement.blur()
    return answer
  }

  const pointerdown = ({ target }: PointerEvent) => {
    undoing = onUndo(target)
    if (undoing) return
    styling = inInspector(target)
    if (styling) {
      // An open caret may hold words, which the frame commits as the press takes its focus.
      if (showing === 'caret' && !caret?.isOpen()) wait()
      return
    }
    if (showing === 'caret') return
    // The canvas brings the caret back on a press on the Text itself.
    afterEvent(() => {
      if (showing === 'hint') end(true)
    })
  }
  const keydown = (event: KeyboardEvent) => {
    if (showing === 'caret') return
    const { key: pressed, target } = event
    const free = !inControl(target)
    const take = (run: () => void) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      run()
    }
    if (pressed === 'Enter') {
      if (free) return take(() => void reopen())
      const field = target instanceof Element && target.matches('input')
      if (field && target.closest('[data-inspector]')) {
        afterEvent(() => {
          if (!ended) void reopen()
        })
      }
      return
    }
    if (pressed === 'Escape') {
      if (free) return take(() => end(true))
      // A menu or a picker closes on its own first.
      if (target instanceof Element && !target.closest(PORTAL)) {
        afterEvent(() => end(true))
      }
      return
    }
    if (!free) return
    const letter = pressed.toLowerCase()
    const mod = event.ctrlKey || event.metaKey
    const unplaces =
      letter === 'z' && mod && !event.shiftKey && key.hash === placed.hash
    if (pressed === 'Delete' || pressed === 'Backspace' || unplaces) {
      take(() => end(true))
      return
    }
    // A copy or a wrap of no words would stay behind as a box nobody can see.
    const copies = mod && ['c', 'x', 'd'].includes(letter)
    const wraps = !mod && event.shiftKey && letter === 'a'
    if (copies || wraps) take(() => {})
  }
  const pagehide = () => end(true, true)
  const removal = new MutationObserver(() => {
    if (!shownFrame(container, key.frame)) end(true)
  })

  newTextStore.setState({ key, drawn: 0, takeOut })
  board.addEventListener('pointerdown', pointerdown, true)
  board.addEventListener('keydown', keydown, true)
  board.addEventListener('pagehide', pagehide)
  // A load does not bubble, so a frame reloading is caught on the way down.
  container.addEventListener('load', show, true)
  removal.observe(container, { childList: true, subtree: true })
  const stops = [
    () => removal.disconnect(),
    () => board.removeEventListener('pointerdown', pointerdown, true),
    () => board.removeEventListener('keydown', keydown, true),
    () => board.removeEventListener('pagehide', pagehide),
    () => container.removeEventListener('load', show, true),
    selection.subscribe(({ element }) => {
      if (element?.frame !== key.frame || element.index !== key.index) {
        end(true)
        return
      }
      key = element
      show()
    }),
    subscribeShown((changed) => {
      // A reload shows the new page beside the one it replaces, whose going is heard.
      const live = shownFrame(container, key.frame)
      if (changed.parentElement !== live?.parentElement) return
      if (shownHashOf(changed) === null) reloaded()
      else show()
    }),
    newTextStore.subscribe((state) => {
      if (!isNewText(state, key)) end(false)
    }),
    modeStore.subscribe(({ mode, tool }) => {
      if (mode !== 'edit' || tool !== 'move') end(true)
    }),
  ]
  show()
  return {
    cancel: () => end(true),
    isOpen: () => !ended && (showing === 'hint' || caret?.isOpen() === true),
    caretAt: async (at) => {
      if (showing === 'hint') {
        await reopen()
        return true
      }
      return (await caret?.caretAt(at)) ?? false
    },
  }
}
