import { createStore } from 'zustand/vanilla'

import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import type {
  ElementSize,
  Offsets,
  ResizeRead,
  Rotation,
  ShownMeasure,
} from '@/shared/frame-bridge/live-element'

import { request } from '../bridge/channel'
import { liveIframe } from '../frame-dom'
import type { Box } from '../geometry/box'
import {
  anchorBox,
  type Crossed,
  flipResizeBox,
  type Handle,
} from '../geometry/resize'
import { flippedScale, rotationLock } from '../inspector/element/rotation-value'
import {
  type Axis,
  sizeDeclarations,
} from '../inspector/element/size-declarations'
import { previewStyle } from '../inspector/element/styles'
import { writeElement, writeElements } from '../inspector/element/write'
import { type ElementKey, lastWritten, sharesIndices } from '../selection'
import type { GroupMember, MemberEdit } from './group'
import { holdThrough } from './held'
import { hasBox, heldGhost, heldMeasures, previewStep } from './measures'
import { offsetDeclarations, redrawnAt } from './offsets'
import { newTextStore } from './text-in-place'

/** What a corner drag's write reads off the element it resizes. */
export type ResizeTarget = Pick<ResizeRead, 'kind' | 'inset'> &
  Partial<Pick<ResizeRead, 'sizing'>>

/** Whether a canvas layer draws the frame `ref` as a live page. */
function drawsLive(container: ParentNode, ref: string): boolean {
  return (
    container.querySelector(`[data-frame="${CSS.escape(ref)}"] iframe`) !== null
  )
}

/**
 * What the frame pushed for the element `key` names at the key's bytes, or
 * null for one locked, not measured, or a placed Text still open for typing.
 */
function heldHandles(container: ParentNode, key: ElementKey) {
  const typing = newTextStore.getState().key
  if (
    typing?.frame === key.frame &&
    typing.index === key.index &&
    typing.hash === key.hash
  ) {
    return null
  }
  if (!drawsLive(container, key.frame)) return null
  const member = heldMeasures([key])?.[0]
  return member && !member.locked ? member : null
}

/** How the element `key` names takes a corner resize, or null for one that takes none or holds no handles. */
export function shownResize(
  container: ParentNode,
  key: ElementKey,
): ResizeRead | null {
  return heldHandles(container, key)?.read ?? null
}

/**
 * Whether the element `key` names takes a canvas turn, a rotated one
 * included, though it takes no resize, and inline text never, which no
 * `rotate` turns.
 */
export function shownTurn(container: ParentNode, key: ElementKey): boolean {
  return heldHandles(container, key)?.turns === true
}

/** The size a corner or edge drag makes, and each axis it carried past the side it pins. */
export interface DragSize extends ElementSize {
  crossed: Crossed
}

/**
 * The size a corner or edge drag makes, at least 1 px a side, flipping past
 * the opposite side or the center. `keepRatio` scales to `ratio` by the axis
 * the pointer moved further, and `fromCenter` grows both sides by the drag.
 */
export function cornerSize(
  start: Box,
  handle: Handle,
  dx: number,
  dy: number,
  keepRatio: boolean,
  ratio: ElementSize = start,
  fromCenter = false,
): DragSize {
  const {
    box: { width, height },
    crossed,
  } = flipResizeBox(start, handle, dx, dy, fromCenter)
  // A side drawn at 0 px has no ratio to keep.
  if (!keepRatio || ratio.width <= 0 || ratio.height <= 0) {
    return { width, height, crossed }
  }
  const across = width / ratio.width
  const down = height / ratio.height
  const leads =
    handle === 'e' || handle === 'w'
      ? 'x'
      : handle === 'n' || handle === 's'
        ? 'y'
        : Math.abs(dx) > Math.abs(dy)
          ? 'x'
          : Math.abs(dy) > Math.abs(dx)
            ? 'y'
            : null
  const scale =
    leads === 'x' ? across : leads === 'y' ? down : Math.max(across, down)
  return {
    width: Math.max(1, Math.round(ratio.width * scale)),
    height: Math.max(1, Math.round(ratio.height * scale)),
    crossed,
  }
}

/**
 * The size a corner or edge drag of the element `read` describes makes. Text
 * takes the horizontal drag alone, which keeps a vertical drag from reading
 * as a change, and media holds the ratio it decodes to.
 */
export function dragSize(
  read: ResizeRead,
  start: Box,
  handle: Handle,
  dx: number,
  dy: number,
  keepRatio: boolean,
  fromCenter = false,
): DragSize {
  return read.kind === 'text'
    ? cornerSize(start, handle, dx, 0, false, start, fromCenter)
    : cornerSize(
        start,
        handle,
        dx,
        dy,
        keepRatio,
        read.natural ?? start,
        fromCenter,
      )
}

/**
 * The offsets keeping the side opposite `handle`, or the center, where it
 * drew once a drag gave a placed element `size`, past that side on an axis
 * `crossed` names, or null when they stay as they were.
 */
export function resizedOffsets(
  placed: PlacedOffsets,
  start: Box,
  handle: Handle,
  size: ElementSize,
  fromCenter: boolean,
  crossed?: Crossed,
): PlacedOffsets | null {
  const box = anchorBox(start, handle, size, fromCenter, crossed)
  const [x, y] = [Math.round(start.x), Math.round(start.y)]
  const drew = {
    x,
    y,
    width: Math.round(start.x + start.width) - x,
    height: Math.round(start.y + start.height) - y,
  }
  const moved = redrawnAt(placed, drew, box)
  return moved.left === placed.left && moved.top === placed.top ? null : moved
}

/**
 * The element a resize drag is sizing and the size it draws, which the
 * inspector shows in place of the last reading until the drag ends.
 */
export const resizingStore = createStore<{
  key: ElementKey
  size: ElementSize
} | null>()(() => null)

/**
 * The declarations a corner drag writes. A container writes only the sides
 * the drag moved, as Fixed, so a side the drag left keeps its mode.
 */
export function resizeDeclarations(
  { kind, inset, sizing }: ResizeTarget,
  { width, height }: ElementSize,
): { property: string; value: string }[] {
  const px = (drawn: number, held: number) =>
    Math.max(0, Math.round(drawn - held))
  if (kind === 'container') {
    if (!sizing) return []
    const { layout, fills } = sizing
    const drawn: Record<Axis, number> = { width, height }
    return (['width', 'height'] as const).flatMap((axis) =>
      Math.abs(drawn[axis] - layout[axis]) < 1
        ? []
        : sizeDeclarations(
            layout,
            axis,
            fills ? 'fill' : null,
            'fixed',
            px(drawn[axis], inset[axis]),
          ),
    )
  }
  const wide = { property: 'width', value: `${px(width, inset.width)}px` }
  return kind === 'text'
    ? [wide]
    : [wide, { property: 'height', value: `${px(height, inset.height)}px` }]
}

/**
 * The `scale` a drag past the opposite side writes to mirror each axis it
 * crossed, read against the element's turn as the Flip buttons write it, or
 * none where those buttons are off, nothing crossed, or no turn was read.
 */
export function flipDeclarations(
  rotation: Rotation | null,
  crossed: Crossed | undefined,
): { property: string; value: string }[] {
  if (!rotation || !crossed || (!crossed.x && !crossed.y)) return []
  if (rotationLock(rotation)) return []
  return [
    {
      property: 'scale',
      value: flippedScale(
        rotation.scale ?? { x: 1, y: 1 },
        crossed,
        rotation.own,
      ),
    },
  ]
}

/** The element's turn and flips as its live frame computes them, null where it does not answer. */
export async function readRotation(key: ElementKey): Promise<Rotation | null> {
  const iframe = liveIframe(key.frame)
  if (!iframe) return null
  const live = await request(iframe, 'live-element', {
    hash: key.hash,
    indexes: [key.index],
  }).catch(() => null)
  return live?.[0]?.rotation ?? null
}

/** A corner or edge drag of one element, previewed on its live node and written once on release. */
export interface ElementResize {
  /**
   * Shows the size, and on a placed element the offsets that keep its pinned
   * side, on the live node, mirrored on each axis the size names as crossed.
   */
  preview: (
    size: ElementSize & { crossed?: Crossed },
    offsets?: PlacedOffsets | null,
  ) => void
  /** Writes the size, any offsets, and any flip as one edit, putting the preview back when it is refused. */
  commit: (
    size: ElementSize & { crossed?: Crossed },
    offsets?: PlacedOffsets | null,
  ) => Promise<boolean>
  /** Puts the preview back with nothing written. */
  cancel: () => void
}

/**
 * Starts a resize of the element `key` names, or answers null for a frame
 * another session holds, refused with the claim's toast before anything
 * previews, since the write would be refused once the drag ends.
 */
export function startElementResize(
  page: string,
  key: ElementKey,
  read: ResizeTarget,
): ElementResize | null {
  const holder = liveStore.getState().claims[key.frame]
  if (holder) {
    toast.add({
      title: 'Nothing resized',
      description: `${holder.tag} is editing ${key.frame.split('/').at(-1)}, so nothing was written.`,
      type: 'warning',
    })
    return null
  }
  // Read once at the start, so a drag past the opposite side flips against the turn it began with.
  let rotation: Rotation | null = null
  const turn = readRotation(key).then((read) => {
    rotation = read
    return read
  })
  // The last step's answer, which the release holds the outline at.
  let drawn: Promise<ShownMeasure | null> = Promise.resolve(null)
  const putBack = () => void previewStep(key, [])
  const declarations = (
    size: ElementSize & { crossed?: Crossed },
    offsets: PlacedOffsets | null | undefined,
    turned: Rotation | null,
  ) => [
    ...resizeDeclarations(read, size),
    ...flipDeclarations(turned, size.crossed),
    ...(offsets ? offsetDeclarations(offsets) : []),
  ]
  const done = () => {
    if (resizingStore.getState()?.key === key) resizingStore.setState(null)
  }
  return {
    preview: (size, offsets) => {
      drawn = previewStep(key, declarations(size, offsets, rotation))
      resizingStore.setState({
        key,
        size: { width: size.width, height: size.height },
      })
    },
    commit: async (size, offsets) => {
      const settle = holdDrop(key, offsets ?? placedOffsets(document, key))
      const turned = await turn
      // The last preview drew this size, so the frame keeps its page.
      const landing = writeElement(
        page,
        key,
        { kind: 'styles', declarations: declarations(size, offsets, turned) },
        { previewed: true },
      )
      holdThrough(key, drawn, landing)
      const written = await landing
      done()
      settle(written)
      // A landed write leaves the frame at the size, so only a refusal puts it back.
      if (!written) putBack()
      return written
    },
    cancel: () => {
      done()
      putBack()
    },
  }
}

/** A placed element's `left` and `top` in its frame's CSS pixels. */
export type PlacedOffsets = Offsets

/** Where a release left a placed element, and the bytes that holds at. */
interface Dropped {
  offsets: PlacedOffsets
  /** The bytes the release was made at, then the bytes its write left. */
  hash: string
  landed: boolean
}

/** Each element's last release, by frame and index, since a move resizes nothing and so pushes no measure. */
const drops = new Map<string, Dropped>()

const dropAt = ({ frame, index }: ElementKey) => `${frame}\n${index}`

/** Holds where a release leaves a placed element, answering how to say whether its write landed. */
function holdDrop(
  key: ElementKey,
  offsets: PlacedOffsets | null,
): (written: boolean) => void {
  if (!offsets) return () => {}
  const drop: Dropped = { offsets, hash: key.hash, landed: false }
  drops.set(dropAt(key), drop)
  return (written) => {
    // A later release of the element holds its own.
    if (drops.get(dropAt(key)) !== drop) return
    const hash = written ? lastWritten(key.frame) : null
    if (hash === null) drops.delete(dropAt(key))
    else Object.assign(drop, { hash, landed: true })
  }
}

/**
 * The offsets a release left an element at while no measure shows them, being
 * until its write lands and the frame then measures it at the bytes it left.
 */
function droppedOffsets(key: ElementKey): PlacedOffsets | null {
  const drop = drops.get(dropAt(key))
  if (!drop) return null
  const holds = drop.landed
    ? key.hash === drop.hash && heldMeasures([key]) === null
    : sharesIndices(key.frame, key.hash, drop.hash)
  return holds ? drop.offsets : null
}

/**
 * The offsets a placed element holds, being where the last release left it or
 * what its frame pushed for the selection or its ghost at the key's bytes.
 * Null for a locked one or one in the flow, whose drag carries it instead.
 */
export function placedOffsets(
  container: ParentNode,
  key: ElementKey,
): PlacedOffsets | null {
  if (!drawsLive(container, key.frame)) return null
  const dropped = droppedOffsets(key)
  if (dropped) return dropped
  const member = heldMeasures([key])?.[0]
  if (member?.locked) return null
  return member ? member.placed : (heldGhost(key)?.placed ?? null)
}

/** A drag of one placed element, previewed on its live node and written once on release. */
export interface PlacedMove {
  preview: (offsets: PlacedOffsets) => void
  /** Holds the outline where the last preview drew it through a write other than `commit`'s, such as one into another frame. */
  holdFor: (landing: Promise<boolean>) => void
  /** Writes the offsets as one edit, putting the preview back when it is refused. */
  commit: (offsets: PlacedOffsets) => Promise<boolean>
  /** Puts the preview back with nothing written. */
  cancel: () => void
}

/**
 * Starts a placed element's drag, null under another session's claim. It
 * writes `left` and `top` on the element alone, since its parent already
 * anchors it.
 */
export function startPlacedMove(
  page: string,
  key: ElementKey,
): PlacedMove | null {
  const holder = liveStore.getState().claims[key.frame]
  if (holder) {
    toast.add({
      title: 'Nothing moved',
      description: `${holder.tag} is editing ${key.frame.split('/').at(-1)}, so nothing was written.`,
      type: 'warning',
    })
    return null
  }
  let drawn: Promise<ShownMeasure | null> = Promise.resolve(null)
  const putBack = () => void previewStep(key, [])
  return {
    preview: (offsets) => {
      drawn = previewStep(key, offsetDeclarations(offsets))
    },
    holdFor: (landing) => holdThrough(key, drawn, landing),
    commit: async (offsets) => {
      const settle = holdDrop(key, offsets)
      const landing = writeElement(
        page,
        key,
        { kind: 'styles', declarations: offsetDeclarations(offsets) },
        { previewed: true },
      )
      holdThrough(key, drawn, landing)
      const written = await landing
      settle(written)
      if (!written) putBack()
      return written
    },
    cancel: putBack,
  }
}

/**
 * The selected elements `keys` names the page draws, as a group drag reads them,
 * each box in its frame's own pixels, off a live frame showing the bytes they
 * were read from, or null while it shows other bytes or misses one.
 */
export function shownGroup(
  container: ParentNode,
  keys: readonly ElementKey[],
): GroupMember[] | null {
  const [first] = keys
  if (!first || !drawsLive(container, first.frame)) return null
  return (
    heldMeasures(keys)
      ?.filter(hasBox)
      .map(({ index, box, placed, nested, read, margin, locked }) => ({
        index,
        box,
        placed: nested ? null : (droppedOffsets({ ...first, index }) ?? placed),
        read,
        margin,
        locked,
      })) ?? null
  )
}

/** The offsets an edit writes, or null for one that leaves either side alone. */
function statedOffsets(
  declarations: MemberEdit['declarations'],
): PlacedOffsets | null {
  const px = (property: string) =>
    parseFloat(
      declarations.find((each) => each.property === property)?.value ?? '',
    )
  const offsets = { left: px('left'), top: px('top') }
  return Number.isNaN(offsets.left) || Number.isNaN(offsets.top)
    ? null
    : offsets
}

/** A drag of several elements, previewed on their live nodes and written once on release. */
export interface GroupEdit {
  preview: (edits: readonly MemberEdit[]) => void
  /** Writes every member's declarations as one edit and one undo step, putting the preview back when it is refused. */
  commit: (edits: readonly MemberEdit[]) => Promise<boolean>
  /** Puts the preview back with nothing written. */
  cancel: () => void
}

/**
 * Starts a group drag of the elements `keys` names, all of one frame at one
 * hash, or answers null for a frame another session holds, refused with the
 * claim's toast before anything previews.
 */
export function startGroupEdit(
  page: string,
  keys: readonly ElementKey[],
): GroupEdit | null {
  const [first] = keys
  if (!first) return null
  const holder = liveStore.getState().claims[first.frame]
  if (holder) {
    toast.add({
      title: 'Nothing moved',
      description: `${holder.tag} is editing ${first.frame.split('/').at(-1)}, so nothing was written.`,
      type: 'warning',
    })
    return null
  }
  const keyOf = new Map(keys.map((key) => [key.index, key]))
  const shown = new Set<string>()
  // Newest first, for the reason `startElementResize` puts back that way.
  const putBack = () => {
    for (const at of [...shown].toReversed()) {
      const [index, property] = at.split(':')
      const key = keyOf.get(Number(index))
      if (key && property) previewStyle(key, property, null)
    }
    shown.clear()
  }
  return {
    preview: (edits) => {
      // A container's edit leaves out a side the drag brought back, so each preview starts clean.
      putBack()
      for (const { index, declarations } of edits) {
        const key = keyOf.get(index)
        if (!key) continue
        for (const { property, value } of declarations) {
          shown.add(`${index}:${property}`)
          previewStyle(key, property, value)
        }
      }
    },
    commit: async (edits) => {
      const settles = edits.flatMap(({ index, declarations }) => {
        const key = keyOf.get(index)
        if (!key) return []
        const held = placedOffsets(document, key)
        const stated = statedOffsets(declarations)
        // A release writes no axis, which the next drag still turns on.
        const offsets = stated ? { ...held, ...stated } : held
        return offsets ? [holdDrop(key, offsets)] : []
      })
      const written = await writeElements(
        page,
        edits.flatMap(({ index, declarations }) => {
          const key = keyOf.get(index)
          return key
            ? [{ key, change: { kind: 'styles' as const, declarations } }]
            : []
        }),
        { previewed: true },
      )
      for (const settle of settles) settle(written)
      // A landed write leaves the frame at the offsets, so only a refusal puts them back.
      if (!written) putBack()
      return written
    },
    cancel: putBack,
  }
}
