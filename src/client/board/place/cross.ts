import { toast } from '@/client/components/ui/toast'
import { type LiveStore, liveStore } from '@/client/live/store'
import { BoardWriteError, writeBoard } from '@/client/live/write'
import { isComponentName } from '@/shared/components'
import { placesFree } from '@/shared/frame-bridge/gap'
import { pageBox } from '@/shared/frame-device'
import type { MoveResult } from '@/shared/records/edit'
import type { FrameRecord } from '@/shared/records/list'

import { catchUpTree, treeOf } from '../element/tree'
import type { Box } from '../geometry/box'
import { inFrameTurn, type Landed, sentence } from '../inspector/element/write'
import type { BoardPoint } from '../notes/pick'
import {
  awaitHash,
  type ElementKey,
  rememberHash,
  selectElements,
  type SelectionStore,
  selectionStore,
} from '../selection'
import {
  type FrameGap,
  type FreeLanding,
  gapUnder,
  landingAt,
  spotIn,
} from './gap'

/**
 * An element a drag takes to another frame, with the canvas box it was let go
 * at when it is out of the flow, or where one carried out of it lands.
 */
export interface CrossingElement {
  key: ElementKey
  box: Box | null
  landing?: FreeLanding | null
}

export interface CrossDeps {
  selection?: SelectionStore
  live?: LiveStore
  send?: typeof fetch
  /** Shows a refusal, the kit's toast by default. */
  notify?: (refusal: { title: string; description: string }) => void
}

const NOT_MOVED = 'Nothing moved'

/**
 * Moves elements of one frame into the other frame under a canvas point, as
 * one write and one undo step, and selects them there. Null with nothing
 * written where no live page under the point answers or the move is refused.
 */
export async function crossElements(
  container: ParentNode,
  page: string,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  elements: readonly CrossingElement[],
  deps: CrossDeps = {},
): Promise<ElementKey[] | null> {
  const under = await gapUnder(container, frames, at)
  if (!under) {
    const { notify = showRefusal } = deps
    notify({
      title: NOT_MOVED,
      description: 'The frame there is still loading, so nothing was written.',
    })
    return null
  }
  // A placed copy can draw past the corner its offsets name, which its frame alone knows.
  const landings = await Promise.all(
    elements.map(async (element) => {
      const { box, key } = element
      if (!box || !isCopyRow(key)) return element
      const landing = await landingAt(container, frames, key, { x: 0, y: 0 })
      return landing ? { ...element, landing } : element
    }),
  )
  return crossInto(under, page, landings, deps)
}

/** Whether the element is a component's copy, by the tag its frame's tree lists. */
function isCopyRow({ frame, index, hash }: ElementKey): boolean {
  const tree = treeOf(frame)
  const row =
    tree?.hash === hash
      ? tree.elements.find((element) => element.index === index)
      : undefined
  return row !== undefined && isComponentName(row.tag)
}

/** Moves elements of one frame into a gap read in another, in both frames' turns. */
export async function crossInto(
  under: FrameGap,
  page: string,
  elements: readonly CrossingElement[],
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = showRefusal,
  }: CrossDeps = {},
): Promise<ElementKey[] | null> {
  const [first] = elements
  if (!first) return null
  const { frame: ref, hash } = first.key
  const into = under.frame.ref
  const { claims } = live.getState()
  const holder = claims[ref] ?? claims[into]
  if (holder) {
    const held = claims[ref] ? ref : into
    notify({
      title: NOT_MOVED,
      description: `${holder.tag} is editing ${held.split('/').at(-1) ?? held}, so nothing was written.`,
    })
    return null
  }

  let landed: ElementKey[] | null = null
  await inBothTurns(ref, into, async (left, joined) => {
    if (left === null || joined === null) return null
    const from = rebased(left, hash)
    const to = rebased(joined, under.hash)
    const done = [awaitHash(ref), awaitHash(into)]
    rememberHash(ref, from)
    rememberHash(into, to)
    try {
      const { to: target, ...source } = await writeBoard<MoveResult>(
        '/api/frames/move',
        movedBody(under, elements, from, to),
        'POST',
        send,
      )
      if (!target) throw new Error('the board answered no target frame')
      rememberHash(ref, source.hash)
      rememberHash(into, target.hash)
      void catchUpTree(ref, source.hash)
      void catchUpTree(into, target.hash)
      landed = target.indexes.map((index) => ({
        frame: into,
        index,
        hash: target.hash,
      }))
      selectElements(selection, page, landed)
      // Every index past the gap moved in each, so no edit queued behind keeps its own.
      const shifted = (was: string, now: string): Landed => ({
        from: [was],
        to: now,
        at: new Map(),
        shifted: true,
      })
      return [shifted(from, source.hash), shifted(to, target.hash)]
    } catch (error) {
      notify({
        title: NOT_MOVED,
        description:
          error instanceof BoardWriteError
            ? sentence(error.message)
            : 'The board could not be reached, so nothing was written.',
      })
      return null
    } finally {
      for (const each of done) each()
    }
  })
  return landed
}

/** What the move route takes, one element naming its own index and several their items. */
function movedBody(
  under: FrameGap,
  elements: readonly CrossingElement[],
  from: string,
  to: string,
) {
  const { frame, gap } = under
  const page = pageBox(frame.box, frame.device, frame.turn)
  const round = (value: number) => Math.round(value * 100) / 100
  const free = placesFree(gap)
  const spotOf = ({ box, landing }: CrossingElement) =>
    landing
      ? spotIn(under, landing)
      : box && {
          left: round(box.x - page.x - gap.origin.x),
          top: round(box.y - page.y - gap.origin.y),
        }
  const items = elements.map((element) => {
    const spot = free ? spotOf(element) : null
    return {
      index: element.key.index,
      // The gap chose a free spot on its own, so a parent that cannot take it joins the flow instead.
      ...(spot ? { at: { ...spot, orFlow: true } } : {}),
    }
  })
  const shared = {
    ref: elements[0]?.key.frame,
    hash: from,
    parent: gap.parent,
    before: gap.before,
  }
  const [only, ...rest] = items
  return only && rest.length === 0
    ? {
        ...shared,
        index: only.index,
        to: {
          ref: frame.ref,
          hash: to,
          ...('at' in only ? { at: only.at } : {}),
        },
      }
    : { ...shared, items, to: { ref: frame.ref, hash: to } }
}

/** The hash a write goes from: the one an in-place edit ahead answered, else its own. */
function rebased(before: Landed | undefined, hash: string): string {
  return before && before.from.includes(hash) && !before.shifted
    ? before.to
    : hash
}

/**
 * Runs one write of two frames' files behind what each has queued, what it
 * answers for each being what the next edit of that frame goes from.
 */
async function inBothTurns(
  one: string,
  other: string,
  write: (
    one: Landed | undefined,
    other: Landed | undefined,
  ) => Promise<[Landed, Landed] | null>,
): Promise<void> {
  let written: Promise<[Landed, Landed] | null> = Promise.resolve(null)
  // Both are queued before either waits, so two moves the other way about never wait on each other.
  await inFrameTurn(one, (priorOne) => {
    void inFrameTurn(other, (priorOther) => {
      written = Promise.all([priorOne, priorOther]).then((prior) =>
        write(...prior),
      )
      return written.then((landed) => landed?.[1] ?? null)
    })
    return written.then((landed) => landed?.[0] ?? null)
  })
}

function showRefusal(refusal: { title: string; description: string }): void {
  toast.add({ ...refusal, type: 'warning' })
}
