import { renderedHash } from '@/shared/frame-bridge/elements'
import {
  BRIDGE_TAG,
  type BridgeMessage,
  type BridgeOp,
  type BridgeOps,
  type FramePoint,
  readBridgeMessage,
  REFUSED,
  requestArgs,
} from '@/shared/frame-bridge/messages'

import { answersParent } from './board-origin'
import { carryHandlers } from './carry'
import { chromeHandlers } from './chrome'
import { controlHandlers } from './controls'
import { drawnRect } from './drawn-box'
import { gapHandlers } from './gap'
import { addressed, type Handler, type Handlers, onceParsed } from './handler'
import { keyHandlers } from './keys'
import { liveElementHandlers, watchClasses } from './live-element'
import { measureHandlers } from './measure'
import { mediaHandlers } from './media'
import { modelHandlers } from './model'
import { motionHandlers } from './motion'
import { pinchHandlers } from './pinch'
import { presentHandlers } from './present'
import { previewHandlers } from './preview'
import { reachHandlers } from './reach'
import { showPending, withPending } from './shared-paint'
import { stepHandlers } from './steps'
import { holdStill } from './still'
import { openTextEdit } from './text-edit'
import { hintIn } from './text-hint'

// The frame route injects this as a script, which leaves no element behind,
// since another would shift every live index the board reads.
document.currentScript?.remove()

const board = window.parent
// The document's origin, since a srcdoc frame's location names none.
const ownOrigin = window.origin

const page = crypto.randomUUID()

/** The ops that draw a drag's steps, each holding its own back until its paint. */
const DRAWS: ReadonlySet<BridgeOp> = new Set(['preview-styles', 'preview-move'])

/** The ops a drag asks between its steps, which read the newest one and leave it waiting. */
const READS: ReadonlySet<BridgeOp> = new Set(['gap-at', 'lift-at'])

/** What runs once the board closes a request, by its id. */
const closers = new Map<string, () => void>()

/** The committed text edits awaiting the board's write, each answering how to show the old text. */
const committed = new Map<string, () => void>()

/** The open text edits by their request id, each moving its caret to a point. */
const carets = new Map<string, (at: FramePoint) => boolean>()

/** Set once the board holds the page as a picture of itself, which hears nothing after. */
let still = false

const handlers: Handlers = {
  ...carryHandlers,
  ...chromeHandlers,
  ...controlHandlers,
  ...gapHandlers,
  ...keyHandlers,
  ...liveElementHandlers,
  ...measureHandlers,
  ...mediaHandlers,
  ...modelHandlers,
  ...motionHandlers,
  ...pinchHandlers,
  ...presentHandlers,
  ...reachHandlers,
  ...stepHandlers,
  'element-box': (address) => {
    const element = addressed(address)
    if (!element) return null
    const { left, top, right, bottom } = drawnRect(element)
    return { left, top, right, bottom }
  },
  'hold-still': () => {
    holdStill(document)
    still = true
    return true
  },
  'text-edit': (args, { id, push, onClose }) => {
    const element = addressed(args)
    let ended = false
    const edit =
      element &&
      openTextEdit(
        element,
        (end, restore) => {
          ended = true
          carets.delete(id)
          if (end.kind === 'commit') committed.set(id, restore)
          push(end)
        },
        args.at,
        args.empty,
      )
    if (!edit) return false
    carets.set(id, edit.caretAt)
    onClose(() => {
      carets.delete(id)
      if (!ended) edit.cancel()
    })
    return true
  },
  'text-hint': (address, { onClose }) => {
    const element = addressed(address)
    if (!(element instanceof HTMLElement)) return null
    if ((element.textContent ?? '').trim() !== '') return false
    onClose(hintIn(element).end)
    return true
  },
  'text-caret': ({ edit, at }) => carets.get(edit)?.(at) ?? false,
  'text-written': ({ edit, written }) => {
    const restore = committed.get(edit)
    committed.delete(edit)
    if (!written) restore?.()
    return null
  },
  ...previewHandlers(() => announce()),
}

/** Posts to the board at `origin`, the one its request came from. */
function send(message: BridgeMessage, origin: string): void {
  // The board reads the gap between the two clocks off it, ahead of any drag.
  board.postMessage({ ...message, sent: performance.now() }, origin)
}

/**
 * Tells the board which bytes the page shows, which it holds for every read a
 * press takes at once. Posted to any origin, since it carries a page id and a
 * content hash alone, and the frame's own scripts can read both anyway.
 */
function announce(hash = renderedHash(document)): void {
  send({ tag: BRIDGE_TAG, kind: 'shown', page, hash }, '*')
}

/** Runs the request's handler on arguments its schema read, answering the value it returns. */
function answer<O extends BridgeOp>(
  op: O,
  args: unknown,
  id: string,
  origin: string,
): unknown {
  const handler = handlers[op] as Handler<O> | undefined
  if (!handler) throw new Error(`no handler for ${op}`)
  const read = requestArgs(op, args)
  if (read === REFUSED) throw new Error(`not the arguments ${op} takes`)
  const context = {
    id,
    push: (value: BridgeOps[O]['push']) =>
      send({ tag: BRIDGE_TAG, kind: 'push', id, value }, origin),
    onClose: (stop: () => void) => closers.set(id, stop),
  }
  if (DRAWS.has(op)) return handler(read, context)
  if (READS.has(op)) return withPending(() => handler(read, context))
  showPending()
  return handler(read, context)
}

// A frame shown on its own, as capture and the phone link show one, has no board.
if (board !== window) {
  watchClasses()
  // Every reader the first word wakes reads the body, so it waits for the body to parse.
  onceParsed(document, () => announce())
  window.addEventListener('pagehide', () => announce(null))
  window.addEventListener('message', (event) => {
    if (still || event.source !== board) return
    const { origin } = event
    if (!answersParent(origin, ownOrigin)) return
    const message = readBridgeMessage(event, origin)
    if (message?.kind === 'close') {
      closers.get(message.id)?.()
      closers.delete(message.id)
    }
    if (message?.kind !== 'request') return
    const { id } = message
    try {
      const value = answer(message.op, message.args, id, origin)
      send({ tag: BRIDGE_TAG, kind: 'reply', id, ok: true, value }, origin)
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      send(
        { tag: BRIDGE_TAG, kind: 'reply', id, ok: false, error: text },
        origin,
      )
    }
  })
}
