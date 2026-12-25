import { toast } from '@/client/components/ui/toast'
import { BoardWriteError, trackTurn, writeBoard } from '@/client/live/write'
import type { EditResult } from '@/shared/records/edit'

import { shownHashOf } from '../../bridge/shown'
import { WaitDropped, whenFree } from '../../claims/waiting'
import { keepNewText } from '../../element/new-text'
import { catchUpTree, trees } from '../../element/tree'
import { liveIframe, stampRenderedHash } from '../../frame-dom'
import { noteTextSize } from '../../place/tool'
import {
  awaitHash,
  type ElementKey,
  lastWritten,
  rememberHash,
  rememberInPlace,
  rememberLiveHash,
  selectedElements,
  selectElement,
  selectElements,
  type SelectionStore,
  selectionStore,
  settleLanded,
  settleRefused,
  sharesIndices,
} from '../../selection'
import type { NumberChange } from '../number-field'
import { keepPreviews } from './styles'

/**
 * The key an element read earlier holds now, at the bytes the board's own
 * in-place writes left since, once its page shows them. A page still on the
 * key's own keeps it, since an outside revert may have put those back.
 */
export function landedKey(key: ElementKey): ElementKey {
  const shown = shownHash(key.frame)
  return shown !== null &&
    shown === lastWritten(key.frame) &&
    sharesIndices(key.frame, key.hash, shown)
    ? { ...key, hash: shown }
    : key
}

/** One change to the selected element, as `POST /api/frames/edit` takes it. */
export type ElementChange =
  | { kind: 'style'; property: string; value: string }
  | { kind: 'attribute'; name: string; value: string }
  /** Drops the attribute, since an empty value still states a boolean one. */
  | { kind: 'attribute'; name: string; remove: true }
  /** Turns one class on or off, keeping every other the element carries. */
  | { kind: 'class'; name: string; on: boolean }
  /** A `run` writes one text node among the element's text-node children, the rest kept. */
  | { kind: 'text'; value: string; run?: number }
  /** Several declarations written as one edit, which one undo puts back. */
  | {
      kind: 'styles'
      declarations: readonly { property: string; value: string }[]
    }

/** Tells the Text tool the font size a landed change wrote, which only text is offered. */
function noteSize(change: ElementEdit['change'] | undefined): void {
  const written =
    change?.kind === 'style'
      ? [change]
      : change?.kind === 'styles'
        ? change.declarations
        : []
  const size = written.find(({ property }) => property === 'font-size')
  if (size) noteTextSize(size.value)
}

/** One element's change in a batch, all of one frame at one hash. */
export interface ElementEdit {
  key: ElementKey
  /** A hide or a show leaves what it writes to the server, which reads the frame's sheets. */
  change: ElementChange | { kind: 'hidden'; value: boolean }
}

/** The key a write found its element under, by the key it left it at, whether or not the index moved. */
const carried = new Map<string, ElementKey>()

function carriedKey({ frame, index, hash }: ElementKey): string {
  return `${frame}\n${index}\n${hash}`
}

/** Records that a write landed the element held at `from` at `to`, so what was drawn and named for it holds. */
export function carryKey(from: ElementKey, to: ElementKey): void {
  carried.set(carriedKey(to), from)
}

/** The key the element had before a write landed it at this one, null where no write recorded one. */
export function carriedFrom(key: ElementKey): ElementKey | null {
  return carried.get(carriedKey(key)) ?? null
}

/** Sends one change for the selected element and answers whether it was written. */
export type WriteElement = (change: ElementChange) => Promise<boolean>

/** A refused edit as the toast shows it, with the typed text to copy when a text edit was refused. */
export interface Refusal {
  title: string
  description: string
  copy?: string
}

export interface WriteDeps {
  selection?: SelectionStore
  send?: typeof fetch
  /** Shows a refusal, the kit's toast by default. */
  notify?: (refusal: Refusal) => void
  /** Brings the frame's element tree up to the bytes an edit answered, `catchUpHeldTree` by default. */
  catchUp?: (ref: string, hash: string) => Promise<void>
  /**
   * Whether the live page already previews every declaration written, so an
   * answer landing where it was sent skips the reload.
   */
  previewed?: boolean
}

/**
 * Whether a live edit of `frame` is sent from the bytes its page shows, so
 * its answer names bytes the page then shows too.
 */
function showsSent(previewed: boolean, frame: string, hash: string): boolean {
  return previewed && shownHash(frame) === hash
}

/**
 * Adopts a live edit's answer on the page already showing it, before the
 * selection moves to the answered hash, so the outline measures at once.
 */
function adoptLive(frame: string, hash: string): void {
  rememberLiveHash(frame, hash)
  // Previews first, so a reader the stamp wakes sees no stale original.
  keepPreviews(frame)
  const iframe = liveIframe(frame)
  if (iframe) stampRenderedHash(iframe, hash)
}

/**
 * Brings a frame's element tree up to `hash` when the board holds one, since
 * a Layers row keys a write off that tree. A frame whose tree nobody asked
 * for is left alone.
 */
function catchUpHeldTree(ref: string, hash: string): Promise<void> {
  return trees.store.getState().byRef[ref]
    ? catchUpTree(ref, hash)
    : Promise.resolve()
}

/**
 * Where an edit chain's elements now sit. Past `shifted`, an index the chain
 * never edited may name another element, and `moves` keys each middle hash,
 * since a key pressed between two moves names one.
 */
export type Landed = {
  from: readonly string[]
  to: string
  at: ReadonlyMap<number, number>
  shifted: boolean
  moves?: ReadonlyMap<string, number>
} | null

/** Each frame's latest element edit, which the next edit of that frame goes behind. */
const queues = new Map<string, Promise<Landed>>()

/** Typed text an agent's write refused, by frame and element index, which the Text field shows again as a draft. */
const keptTexts = new Map<string, string>()

function textKey({ frame, index }: Pick<ElementKey, 'frame' | 'index'>) {
  return `${frame}\n${index}`
}

/** The text a refused text edit of this element typed, or null when none is kept. */
export function keptText(
  at: Pick<ElementKey, 'frame' | 'index'>,
): string | null {
  return keptTexts.get(textKey(at)) ?? null
}

/** Drops the text kept for this element, once it is applied again or cancelled. */
export function forgetText(at: Pick<ElementKey, 'frame' | 'index'>): void {
  keptTexts.delete(textKey(at))
}

/**
 * Writes one change from the hash the frame rendered, in the frame's turn and
 * waiting on another session's claim. The server refuses it as stale once an
 * agent changed the bytes it reads, and a refusal drops the edits behind it.
 */
export function writeElement(
  page: string,
  key: ElementKey,
  change: ElementChange,
  deps: WriteDeps = {},
): Promise<boolean> {
  if (change.kind === 'text' && change.value.trim() !== '') keepNewText(key)
  return sendElement(
    page,
    key,
    { path: '/api/frames/edit', body: { change }, change },
    deps,
  )
}

/** A write of one element, sent with the element's `ref`, `index`, and `hash` beside its body. */
export interface ElementRequest {
  path: string
  body: Readonly<Record<string, unknown>>
  /** The element's own change, whose typed text a refusal keeps. */
  change?: ElementChange
}

/**
 * Sends one write of an element through any route answering `EditResult`, in
 * the frame's turn as `writeElement` does, a new index carrying the selection.
 */
export function sendElement(
  page: string,
  key: ElementKey,
  request: ElementRequest,
  deps: WriteDeps = {},
): Promise<boolean> {
  return inFrameTurn(key.frame, (prior) =>
    editInTurn(prior, page, key, request, deps),
  ).then((landed) => landed !== null)
}

/**
 * Writes changes to one frame's elements as one write and one undo step. An
 * element the batch left alone drops from the selection once the others moved,
 * since its index may then name another element.
 */
export function writeElements(
  page: string,
  edits: readonly ElementEdit[],
  deps: WriteDeps = {},
): Promise<boolean> {
  const [first] = edits
  if (!first) return Promise.resolve(false)
  return inFrameTurn(first.key.frame, (prior) =>
    batchInTurn(prior, page, first.key, edits, deps),
  ).then((landed) => landed !== null)
}

/**
 * Runs one write of `frame`'s file behind those already queued, sent from the
 * hash the one before answered. An element edit settles only once the element
 * tree holds its bytes, so a Layers move pressed before then queues behind it.
 */
export function inFrameTurn(
  frame: string,
  write: (prior: Promise<Landed> | undefined) => Promise<Landed>,
): Promise<Landed> {
  const turn = write(queues.get(frame))
  queues.set(frame, turn)
  trackTurn(frame, turn)
  return turn.finally(() => {
    if (queues.get(frame) === turn) queues.delete(frame)
  })
}

function showRefusal({ copy, ...refusal }: Refusal): void {
  // It leaves after Base UI's 5 s default, which hover or focus pauses.
  toast.add({
    ...refusal,
    type: 'warning',
    ...(copy === undefined
      ? {}
      : {
          actionProps: {
            children: 'Copy text',
            onClick: () => void navigator.clipboard.writeText(copy),
          },
        }),
  })
}

async function batchInTurn(
  prior: Promise<Landed> | undefined,
  page: string,
  first: ElementKey,
  edits: readonly ElementEdit[],
  {
    selection = selectionStore,
    send = fetch,
    notify = showRefusal,
    catchUp = catchUpHeldTree,
    previewed = false,
  }: WriteDeps,
): Promise<Landed> {
  const { frame, hash: read } = first
  const before = prior ? await prior : undefined
  if (before === null) {
    settleRefused(selection, shownHash)
    return null
  }
  const follows = before !== undefined && before.from.includes(read)
  const rebased =
    follows &&
    (!before.shifted || edits.every(({ key }) => before.at.has(key.index)))
  const hash = rebased ? before.to : landedKey(first).hash
  const sent = edits.map(({ key, change }) => ({
    index: rebased ? (before.at.get(key.index) ?? key.index) : key.index,
    change,
  }))
  let done = () => {}
  let showing = false
  try {
    const answer = await whenFree([frame], 'edit', async () => {
      showing = showsSent(previewed, frame, hash)
      done = awaitHash(frame, showing)
      rememberHash(frame, hash)
      try {
        return await writeBoard<EditResult>(
          '/api/frames/edit',
          { ref: frame, hash, edits: sent },
          'POST',
          send,
        )
      } catch (error) {
        done()
        throw error
      }
    })
    for (const { change } of edits) noteSize(change)
    const relocated = answer.from !== undefined && answer.from !== hash
    if (relocated && answer.from) rememberHash(frame, answer.from)
    rememberHash(frame, answer.hash)
    if (!relocated) rememberInPlace(frame, hash, answer.hash)
    if (showing && !relocated) adoptLive(frame, answer.hash)
    const landedAt = new Map(
      edits.map(({ key }, at) => [
        key.index,
        answer.indexes?.[at] ?? sent[at]?.index ?? key.index,
      ]),
    )
    const state = selection.getState()
    if (state.page === page && state.frames.includes(frame)) {
      const held = selectedElements(state)
      const named = held.length > 0 ? held : edits.map(({ key }) => key)
      if (held.length > 0 || relocated) {
        selectElements(
          selection,
          page,
          named.flatMap((key) => {
            const index = landedAt.get(key.index)
            if (index === undefined && relocated) return []
            return [{ frame, index: index ?? key.index, hash: answer.hash }]
          }),
        )
      }
    }
    done()
    settleLanded(selection, shownHash)
    // The edit already landed, so a failed tree read only leaves the Layers keys to the reload.
    await catchUp(frame, answer.hash).catch(() => {})
    const at = new Map(follows ? before.at : [])
    for (const [from, to] of landedAt) at.set(from, to)
    return {
      from: follows ? [...before.from, hash] : [read, hash],
      to: answer.hash,
      at,
      shifted: (follows && before.shifted) || relocated,
    }
  } catch (error) {
    if (!(error instanceof WaitDropped)) {
      notify({
        title: 'Edit not saved',
        description:
          error instanceof BoardWriteError
            ? sentence(error.message)
            : 'The board could not be reached, so nothing was written.',
      })
    }
    done()
    settleRefused(selection, shownHash)
    return null
  }
}

async function editInTurn(
  prior: Promise<Landed> | undefined,
  page: string,
  key: ElementKey,
  { path, body, change }: ElementRequest,
  {
    selection = selectionStore,
    send = fetch,
    notify = showRefusal,
    catchUp = catchUpHeldTree,
    previewed = false,
  }: WriteDeps,
): Promise<Landed> {
  const before = prior ? await prior : undefined
  // The refused edit's toast speaks for the ones queued behind it.
  if (before === null) {
    settleRefused(selection, shownHash)
    return null
  }
  const follows = before !== undefined && before.from.includes(key.hash)
  const moved = follows ? before.at.get(key.index) : undefined
  const rebased = follows && (!before.shifted || moved !== undefined)
  const hash = rebased ? before.to : landedKey(key).hash
  const index = rebased ? (moved ?? key.index) : key.index
  let done = () => {}
  let showing = false
  try {
    const answer = await whenFree([key.frame], 'edit', async () => {
      showing = showsSent(previewed, key.frame, hash)
      // Held from the send, so a wait of minutes never skips the frame's hash check.
      done = awaitHash(key.frame, showing)
      // The frame still shows these bytes when the answer lands, its reload to come.
      rememberHash(key.frame, hash)
      try {
        return await writeBoard<EditResult>(
          path,
          { ref: key.frame, index, hash, ...body },
          'POST',
          send,
        )
      } catch (error) {
        done()
        throw error
      }
    })
    noteSize(change)
    const relocated = answer.from !== undefined && answer.from !== hash
    // The frame shows the agent's bytes the edit landed over until its reload.
    if (relocated && answer.from) rememberHash(key.frame, answer.from)
    rememberHash(key.frame, answer.hash)
    if (!relocated && answer.index === index) {
      rememberInPlace(key.frame, hash, answer.hash)
    }
    if (showing && !relocated) adoptLive(key.frame, answer.hash)
    const { page: shownPage, frames, element: held } = selection.getState()
    // The agent's reload during the wait drops the element to its frame.
    const dropped =
      !held &&
      shownPage === page &&
      frames.length === 1 &&
      frames[0] === key.frame
    if (
      (held?.frame === key.frame &&
        (held.index === key.index || held.index === index)) ||
      (relocated && dropped)
    ) {
      const landed = {
        frame: key.frame,
        index: answer.index,
        hash: answer.hash,
      }
      if (held) carryKey(held, landed)
      selectElement(selection, page, landed)
    }
    done()
    settleLanded(selection, shownHash)
    // The edit already landed, so a failed tree read only leaves the Layers keys to the reload.
    await catchUp(key.frame, answer.hash).catch(() => {})
    const at = new Map(follows ? before.at : [])
    at.set(key.index, answer.index)
    return {
      from: follows ? [...before.from, hash] : [key.hash, hash],
      to: answer.hash,
      at,
      shifted:
        (follows && before.shifted) || relocated || answer.index !== index,
    }
  } catch (error) {
    if (!(error instanceof WaitDropped)) {
      const text = change?.kind === 'text' ? change.value : undefined
      const stale =
        error instanceof BoardWriteError && error.code === 'stale-address'
      // A kept count leaves the index on this element, and the Text field applies whole texts alone.
      const kept =
        stale &&
        text !== undefined &&
        change?.kind === 'text' &&
        change.run === undefined &&
        error.details.moved === false
      if (kept) keptTexts.set(textKey(key), text)
      notify({
        title: 'Edit not saved',
        description:
          error instanceof BoardWriteError
            ? sentence(error.message) +
              (kept ? ' Press Enter to apply your text anyway.' : '')
            : 'The board could not be reached, so nothing was written.',
        ...(stale && text !== undefined ? { copy: text } : {}),
      })
    }
    done()
    settleRefused(selection, shownHash)
    return null
  }
}

/** The hash of the bytes a frame's live iframe shows, null while none does. */
export function shownHash(ref: string): string | null {
  const iframe = liveIframe(ref)
  return iframe ? shownHashOf(iframe) : null
}

/**
 * The writer's detail, which starts lowercase for the CLI's line, as a
 * sentence. A leading file name keeps its case, as it is spelled on disk.
 */
export function sentence(detail: string): string {
  const fileFirst = /^\S+\.html\b/.test(detail)
  const text = fileFirst
    ? detail
    : detail.charAt(0).toUpperCase() + detail.slice(1)
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/** Shows one declaration on the selected element before it is written, or puts back the one it replaced on null. */
export type PreviewStyle = (property: string, value: string | null) => void

/**
 * A number field's preview and write for one declaration of the selected
 * element, from the value it shows, `css` giving the declaration's value for
 * a number.
 */
export function styleNumber(
  property: string,
  from: number,
  css: (value: number) => string,
  write: WriteElement,
  preview?: PreviewStyle,
): {
  onPreview: (change: NumberChange | null) => void
  onCommit: (change: NumberChange) => Promise<boolean>
} {
  return {
    onPreview: (change) =>
      preview?.(property, change ? css(change(from)) : null),
    onCommit: (change) =>
      write({ kind: 'style', property, value: css(change(from)) }),
  }
}
