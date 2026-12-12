import { createStore } from 'zustand/vanilla'

import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import type { Rotation } from '@/shared/frame-bridge/live-element'

import type { Point } from '../geometry/box'
import {
  normalized,
  rotateValue,
  rotationLock,
} from '../inspector/element/rotation-value'
import { previewStyle } from '../inspector/element/styles'
import { writeElement } from '../inspector/element/write'
import type { ElementKey } from '../selection'
import { readRotation } from './resize'

/** The step a turn under Shift lands on, in degrees. */
const SNAP_DEGREES = 15

/**
 * The angle a turn of `delta` degrees from `start` lands at, in whole degrees
 * in (-180, 180], on a 15 degree step under `snap`.
 */
export function turnedAngle(
  start: number,
  delta: number,
  snap: boolean,
): number {
  const angle = start + delta
  return normalized(
    snap ? Math.round(angle / SNAP_DEGREES) * SNAP_DEGREES : Math.round(angle),
  )
}

/** The degrees a pointer swept clockwise about `center` from `from` to `to`, the short way round. */
export function pointerTurn(center: Point, from: Point, to: Point): number {
  if (to.x === center.x && to.y === center.y) return 0
  const angle = (point: Point) =>
    (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI
  const swept = angle(to) - angle(from)
  return swept > 180 ? swept - 360 : swept <= -180 ? swept + 360 : swept
}

/** The element a canvas turn is rotating and the angle it draws, which the size chip shows until the drag ends. */
export const rotatingStore = createStore<{
  key: ElementKey
  degrees: number
} | null>()(() => null)

/** A turn of one element from its canvas handle, previewed on its live node and written once on release. */
export interface ElementRotate {
  /** Shows the element turned by `delta` degrees from where it started, on a 15 degree step under `snap`. */
  preview: (delta: number, snap: boolean) => void
  /** Writes the turn as one `rotate` edit, writing nothing where it lands where it started. */
  commit: (delta: number, snap: boolean) => Promise<boolean>
  /** Puts the preview back with nothing written. */
  cancel: () => void
}

/**
 * Starts a turn of the element `key` names, or answers null for a frame
 * another session holds, refused with the claim's toast before anything
 * previews, as a resize is.
 */
export function startElementRotate(
  page: string,
  key: ElementKey,
): ElementRotate | null {
  const holder = liveStore.getState().claims[key.frame]
  if (holder) {
    toast.add({
      title: 'Nothing rotated',
      description: `${holder.tag} is editing ${key.frame.split('/').at(-1)}, so nothing was written.`,
      type: 'warning',
    })
    return null
  }
  // The angle it starts from, null until read and where the Rotation row is off.
  let rotation: Rotation | null = null
  const turn = readRotation(key).then((read) => {
    rotation = read
    return read
  })
  const startOf = (read: Rotation | null) =>
    read && !rotationLock(read) ? (read.degrees ?? 0) : null
  let shown = false
  const putBack = () => {
    if (shown) previewStyle(key, 'rotate', null)
    shown = false
  }
  const done = () => {
    if (rotatingStore.getState()?.key === key) rotatingStore.setState(null)
  }
  return {
    preview: (delta, snap) => {
      const start = startOf(rotation)
      if (start === null) return
      const degrees = turnedAngle(start, delta, snap)
      previewStyle(key, 'rotate', `${degrees}deg`)
      shown = true
      rotatingStore.setState({ key, degrees })
    },
    commit: async (delta, snap) => {
      const read = await turn
      done()
      const start = startOf(read)
      if (read === null || start === null) {
        putBack()
        toast.add({
          title: 'Nothing rotated',
          description:
            (read && rotationLock(read)) ??
            'The frame did not answer with its rotation. Scroll to it and try again.',
          type: 'warning',
        })
        return false
      }
      const degrees = turnedAngle(start, delta, snap)
      if (degrees === start) {
        putBack()
        return false
      }
      const written = await writeElement(
        page,
        key,
        {
          kind: 'style',
          property: 'rotate',
          value: rotateValue(degrees, read.own),
        },
        { previewed: shown },
      )
      // A landed write leaves the frame at the angle, so only a refusal puts it back.
      if (!written) putBack()
      return written
    },
    cancel: () => {
      done()
      putBack()
    },
  }
}
