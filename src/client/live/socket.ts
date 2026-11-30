import { liveIframe, stampRenderedAt } from '@/client/board/frame-dom'
import { renameLeftTab } from '@/client/board/left-panel/tab-store'
import {
  awaitingHash,
  forgetLiveHashes,
  renameSelection,
  type SelectionStore,
  selectionStore,
  takeLiveHash,
  whenSettled,
} from '@/client/board/selection'
import { movePin } from '@/client/home/pins'
import {
  renameFlipped,
  type ThemeStore,
  themeStore,
} from '@/client/theme/store'
import { applyPatch } from '@/shared/board-sync/patch'
import { takesRename } from '@/shared/board-sync/rename'
import { FACES, FACES_URL } from '@/shared/faces'
import {
  type ClientMessage,
  LIVE_PATH,
  type ServerMessage,
} from '@/shared/live-messages'
import { SNAPSHOT_PATH } from '@/shared/publish'
import type { ListResult } from '@/shared/records/list'
import type { PublishedSnapshot } from '@/shared/records/publish'

import { otherLoopback, PUBLISHED_FRAME_HOST } from './frame-url'
import { isPublishedCopy } from './published'
import {
  type LiveStore,
  receiveAccess,
  receiveBoard,
  receiveClaims,
  receiveDisconnect,
  receiveFindings,
  receiveFrames,
  receiveHistory,
  receiveListeners,
  receiveNotes,
  receiveReload,
  receiveRename,
  receiveThumbnails,
} from './store'
import {
  pruneUnseen,
  receiveChanges,
  renameUnseen,
  type UnseenStore,
  unseenStore,
} from './unseen'

/**
 * This tab's id, which its hello and its selection reports carry, so the
 * server forgets a report once the tab that made it closes.
 */
export const TAB_ID = crypto.randomUUID()

/** How long a closed socket waits before trying again. */
const RECONNECT_MS = 500

/** How long the other loopback name has to answer before frames keep the tab's own. */
const REACH_MS = 1000

/** A small file the frame port always serves, named with no release so a tab older than the server still reads it. */
const REACH_PATH = `${FACES_URL}/${FACES[0].folder}/index.css`

export interface LiveHandlers {
  /** A `show` message, which the router turns into a navigation. */
  onShow?: (ref: string) => void
  /** The socket closing, which ends anything waiting on a message from it. */
  onDisconnect?: () => void
  /** Where an agent's changes go, the app's own store unless a test stands in. */
  unseen?: UnseenStore
  /** The selection a rename moves, the app's own unless a test stands in. */
  selection?: SelectionStore
  /** The flipped frames a rename moves, the app's own unless a test stands in. */
  theme?: ThemeStore
}

/**
 * Holds the board's live socket open, saying hello on every open and trying
 * again every 500 ms while closed, so a restarted server finds its tab again.
 * Returns the function that closes it for good.
 */
export function connectLive(
  store: LiveStore,
  {
    onShow,
    onDisconnect,
    unseen = unseenStore,
    selection = selectionStore,
    theme = themeStore,
  }: LiveHandlers = {},
): () => void {
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let hellos = 0
  // Whether the board in hand is the one this socket's patches start from.
  let synced = false

  const settleFrames = async (port: number) => {
    hellos += 1
    const hello = hellos
    // A dropped socket hands back the same port, whose frames a slow answer would reload.
    if (store.getState().framePort === port) return
    const host = await frameHostFor(port)
    if (hello === hellos && !stopped) receiveFrames(store, port, host)
  }

  const say = (message: ClientMessage) => socket?.send(JSON.stringify(message))

  const takeBoard = (board: ListResult) => {
    receiveBoard(store, board)
    pruneUnseen(unseen, board)
  }

  if (isPublishedCopy()) {
    void readSnapshot(store, takeBoard)
    // A snapshot is read once and never pushes, so nothing stays open to close.
    return () => {}
  }

  const open = () => {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    socket = new WebSocket(`${scheme}://${location.host}${LIVE_PATH}`)
    socket.addEventListener('open', () => {
      say({ type: 'hello', role: 'board', tab: TAB_ID, patches: true })
      store.setState({ connected: true })
    })
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as ServerMessage
      if (message.type === 'frames') {
        void settleFrames(message.port)
      } else if (message.type === 'board') {
        synced = true
        takeBoard(message.data)
      } else if (message.type === 'patch') {
        const { board } = store.getState()
        // One sent ahead of the board this socket asked for starts from another.
        if (!synced || !board) return
        const next = applyPatch(board, message.data)
        if (next) {
          takeBoard(next)
        } else {
          synced = false
          say({ type: 'resync' })
        }
      } else if (message.type === 'changes') {
        receiveChanges(unseen, message.changes)
        const { board } = store.getState()
        // A replayed change can name a frame the board already lost.
        if (board) pruneUnseen(unseen, board)
      } else if (message.type === 'access') {
        receiveAccess(
          store,
          message.write,
          message.dispatch,
          message.editButton,
        )
      } else if (message.type === 'reload') {
        receiveLiveReload(store, message.refs, message.hashes)
      } else if (message.type === 'renamed') {
        const { before, after } = message
        // A page or frame ref names no pin and no panel, so its rename moves neither.
        movePin(before, after)
        renameLeftTab(before, after)
        const { board } = store.getState()
        // Moved first, since the renamed board prunes a selection it no longer holds.
        if (board && takesRename(board, before, after)) {
          renameSelection(selection, before, after)
          renameFlipped(before, after, theme)
          renameUnseen(unseen, before, after)
          receiveRename(store, before, after)
        }
      } else if (message.type === 'findings') {
        receiveFindings(store, message.findings)
      } else if (message.type === 'notes') {
        receiveNotes(store, message.page, message.notes)
      } else if (message.type === 'listeners') {
        receiveListeners(store, message.listeners)
      } else if (message.type === 'history') {
        receiveHistory(store, { undo: message.undo, redo: message.redo })
      } else if (message.type === 'claims') {
        receiveClaims(store, message.claims)
      } else if (message.type === 'thumbnails') {
        receiveThumbnails(store, message.theme, message.stamps)
      } else if (message.type === 'show') onShow?.(message.ref)
    })
    socket.addEventListener('close', () => {
      synced = false
      receiveDisconnect(store)
      onDisconnect?.()
      if (!stopped) retry = setTimeout(open, RECONNECT_MS)
    })
  }

  open()
  return () => {
    stopped = true
    clearTimeout(retry)
    socket?.close()
  }
}

/**
 * Feeds the store a published copy's snapshot as a reading tab whose frames
 * load beside it, in place of the socket's messages. A snapshot that does not
 * load leaves the tab disconnected, as a board with no server would.
 */
async function readSnapshot(
  store: LiveStore,
  takeBoard: (board: ListResult) => void,
): Promise<void> {
  let snapshot: PublishedSnapshot
  try {
    const response = await fetch(SNAPSHOT_PATH)
    if (!response.ok) return
    snapshot = (await response.json()) as PublishedSnapshot
  } catch {
    return
  }
  store.setState({ connected: true })
  receiveAccess(store, false)
  receiveFrames(store, 0, PUBLISHED_FRAME_HOST)
  receiveThumbnails(store, 'light', snapshot.thumbnails.light)
  receiveThumbnails(store, 'dark', snapshot.thumbnails.dark)
  takeBoard(snapshot.board)
}

/**
 * The hostname to load frames from on `port`, being the other loopback name
 * where it answers, and the tab's own where it does not or there is none.
 */
async function frameHostFor(port: number): Promise<string> {
  const own = location.hostname
  const other = otherLoopback(own)
  if (other === null) return own
  try {
    const response = await fetch(`http://${other}:${port}${REACH_PATH}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(REACH_MS),
    })
    return response.ok ? other : own
  } catch {
    return own
  }
}

/**
 * Reloads the named frames, skipping one already showing this tab's own write,
 * a write in flight decided once it settles, and any doubt reloading.
 */
export function receiveLiveReload(
  store: LiveStore,
  refs: readonly string[],
  hashes: Readonly<Record<string, string>> = {},
): void {
  const waiting = refs.filter((ref) => ref in hashes && awaitingHash(ref))
  const now = refs.filter((ref) => !waiting.includes(ref))
  settleReload(store, now, hashes)
  for (const ref of waiting) {
    void whenSettled(ref).then(() => settleReload(store, [ref], hashes))
  }
}

function settleReload(
  store: LiveStore,
  refs: readonly string[],
  hashes: Readonly<Record<string, string>>,
): void {
  if (refs.length === 0) return
  const kept = refs.filter((ref) => {
    const hash = hashes[ref]
    if (hash !== undefined && takeLiveHash(ref, hash)) return true
    // The page now shows the file, so no earlier live bytes may be skipped to.
    forgetLiveHashes(ref)
    return false
  })
  // A drag begun since keeps its own previews for Esc to put back.
  for (const ref of kept) {
    const iframe = liveIframe(ref)
    const modifiedAt = frameOf(store.getState().board, ref)?.modifiedAt
    if (iframe && modifiedAt) stampRenderedAt(iframe, modifiedAt)
  }
  receiveReload(store, refs, kept)
}

function frameOf(board: ListResult | null, ref: string) {
  return board?.projects
    .flatMap((project) => project.pages)
    .flatMap((page) => page.frames)
    .find((frame) => frame.ref === ref)
}
