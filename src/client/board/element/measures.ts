import { useEffect, useSyncExternalStore } from 'react'

import type {
  CarriedAs,
  FrameOverflow,
  MemberMeasure,
  ShownMeasure,
} from '@/shared/frame-bridge/live-element'
import type { PreviewDeclaration } from '@/shared/frame-bridge/messages'

import { follow, onBoardClock, request } from '../bridge/channel'
import { followFrame, shownHashOf } from '../bridge/shown'
import { liveIframe } from '../frame-dom'
import type { ElementKey } from '../selection'

// What the frame pushes about the selection and the page's ghosts, held so a
// press reads it at once. A push lands after the frame lays out, so the held
// copy trails the page by a frame, except where a drag step answers its own.

/** The selection's members as measured, under the key they were measured for. */
interface HeldSelection {
  frame: string
  hash: string
  members: readonly MemberMeasure[]
}

let selection: HeldSelection | null = null
const ghosts = new Map<string, FrameOverflow>()
const listeners = new Set<() => void>()

function changed(): void {
  for (const listener of listeners) listener()
}

function listen(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** How a drag carries the element, null until it is measured and for one its siblings make room for. */
export function heldCarriedAs(key: ElementKey): CarriedAs | null {
  return heldMeasures([key])?.[0]?.carriedAs ?? null
}

/** Whether the page draws a measured element, as it does not one with display none. */
export function hasBox({ unboxed }: Pick<MemberMeasure, 'unboxed'>): boolean {
  return !unboxed
}

/** The measures held for the named elements, all of one frame at one hash, or null while any is unmeasured. */
export function heldMeasures(
  keys: readonly ElementKey[],
): MemberMeasure[] | null {
  const [first] = keys
  if (!first || !selection) return null
  const { frame, hash, members } = selection
  if (first.frame !== frame || first.hash !== hash) return null
  const found = keys.flatMap(({ index, frame: ref }) => {
    const member = members.find((candidate) => candidate.index === index)
    return member && ref === frame ? [member] : []
  })
  return found.length === keys.length ? found : null
}

/**
 * Shows one drag step's declarations on the element's live node in place of
 * the last step's, or puts that back on none, answering where the frame draws
 * it, which the outline moves to in the paint that shows it.
 */
export async function previewStep(
  key: ElementKey,
  declarations: PreviewDeclaration[],
): Promise<ShownMeasure | null> {
  const iframe = liveIframe(key.frame)
  if (!iframe) return null
  const shown = await request(iframe, 'preview-styles', {
    index: key.index,
    declarations,
  })
  if (shown) void holdAtPaint(key.frame, iframe, shown)
  return shown
}

/** How long the board waits on a paint at most, since a hidden tab paints none. */
const PAINT_WAIT_MS = 100

/** Resolves in the first paint at or past `at`, which a frame's own page shows the step in too. */
function paintAt(at: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, PAINT_WAIT_MS)
    const tick = (time: number) => {
      if (time < at) {
        requestAnimationFrame(tick)
        return
      }
      clearTimeout(timer)
      resolve()
    }
    requestAnimationFrame(tick)
  })
}

/** How many drag steps the frames have answered. */
let answered = 0

/** The newest of those steps held on each element, by its frame and index. */
const newestHeld = new Map<string, number>()

/**
 * Holds a drag step's measure from the paint its frame shows the step in. A
 * reorder names no paint and holds at once, so an older step still waiting is
 * dropped rather than drawn over it.
 */
export async function holdAtPaint(
  frame: string,
  iframe: HTMLIFrameElement,
  shown: ShownMeasure,
): Promise<void> {
  const step = ++answered
  const element = `${frame}:${shown.measure.index}`
  if (shown.at !== undefined) await paintAt(onBoardClock(iframe, shown.at))
  if (step < (newestHeld.get(element) ?? 0)) return
  newestHeld.set(element, step)
  holdMeasure(frame, shown)
}

/** Takes one member's newer measure into the held selection, dropping one of another element or other bytes. */
function holdMeasure(frame: string, { hash, measure }: ShownMeasure): void {
  if (selection?.frame !== frame || selection.hash !== hash) return
  if (!selection.members.some(({ index }) => index === measure.index)) return
  const { nested: _alone, ...own } = measure
  selection = {
    ...selection,
    members: selection.members.map((member) =>
      member.index === measure.index ? { ...member, ...own } : member,
    ),
  }
  changed()
}

/** The ghost held for the element `key` names, past its frame's edge, or null for none. */
export function heldGhost(
  key: ElementKey,
): FrameOverflow['ghosts'][number] | null {
  const held = ghosts.get(key.frame)
  if (held?.hash !== key.hash) return null
  return held.ghosts.find(({ index }) => index === key.index) ?? null
}

/**
 * Measures the named elements, all of one frame at one hash, for as long as
 * the caller is mounted, answering the measures held for them. Null while
 * the frame shows other bytes or misses one.
 */
export function useMeasures(
  container: HTMLElement | null,
  keys: readonly ElementKey[],
): readonly MemberMeasure[] | null {
  const frame = keys[0]?.frame
  const hash = keys[0]?.hash
  const indexes = keys.map(({ index }) => index).join(',')
  useEffect(() => {
    if (!container || frame === undefined || hash === undefined) return
    const wanted = indexes.split(',').map(Number)
    const hold = (members: readonly MemberMeasure[] | null) => {
      selection = members ? { frame, hash, members } : null
      changed()
    }
    const stop = followFrame(
      container,
      frame,
      (iframe) => {
        if (shownHashOf(iframe) !== hash) return null
        return follow(iframe, 'measure', { hash, indexes: wanted }, hold)
      },
      () => hold(null),
    )
    return () => {
      stop()
      if (selection?.frame === frame && selection.hash === hash) hold(null)
    }
  }, [container, frame, hash, indexes])
  return useSyncExternalStore(
    listen,
    () => heldOf(frame, hash, indexes),
    () => null,
  )
}

/** The held members' array for one key, the same array while nothing changed, so a render reads it stably. */
function heldOf(
  frame: string | undefined,
  hash: string | undefined,
  indexes: string,
): readonly MemberMeasure[] | null {
  if (!selection || selection.frame !== frame || selection.hash !== hash) {
    return null
  }
  const held = selection.members.map(({ index }) => index).join(',')
  return held === indexes ? selection.members : null
}

/**
 * Follows one frame's elements past its viewport for as long as the caller is
 * mounted, answering them as held. One caller follows a frame at a time.
 */
export function useGhosts(
  container: HTMLElement | null,
  ref: string,
): FrameOverflow | null {
  useEffect(() => {
    if (!container) return
    const hold = (overflow: FrameOverflow | null) => {
      if (overflow) ghosts.set(ref, overflow)
      else ghosts.delete(ref)
      changed()
    }
    const stop = followFrame(
      container,
      ref,
      (iframe) => follow(iframe, 'overflow', {}, hold),
      () => hold(null),
    )
    return () => {
      stop()
      hold(null)
    }
  }, [container, ref])
  const overflowNow = () => ghosts.get(ref) ?? null
  return useSyncExternalStore(listen, overflowNow, overflowNow)
}
