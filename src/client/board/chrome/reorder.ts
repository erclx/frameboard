import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import { attachClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/attach-closest-edge'
import { extractClosestEdge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge/extract-closest-edge'
import type { Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/types'
import { getReorderDestinationIndex } from '@atlaskit/pragmatic-drag-and-drop-hitbox/util/get-reorder-destination-index'
import { type RefObject, useEffect, useState } from 'react'

function isRow(data: Record<string | symbol, unknown>, list: string): boolean {
  return data.list === list && typeof data.index === 'number'
}

/** Where a drag over a row nests the dragged row inside it, and what the drop carries. */
export interface NestOption {
  /** Whether the dragged row's data may nest inside this row. */
  accepts: (source: Record<string | symbol, unknown>) => boolean
  /** Told whether a drag sits over the row's middle, where a drop nests. */
  onOver: (over: boolean) => void
  /** What a nesting drop hands `onNest` about this row. */
  data: Record<string, unknown>
}

/** Where a drag past a row's bottom edge, left of its content, lands the dragged row one level out. */
export interface OutdentOption {
  /** Whether the dragged row's data may land one level out here. */
  accepts: (source: Record<string | symbol, unknown>) => boolean
  /** How far right of the row's left edge its content starts, which the pointer must sit left of. */
  inset: number
  /** Told whether a drag sits where a drop lands one level out. */
  onOver: (over: boolean) => void
  /** What an outdenting drop hands `onOutdent` about this row. */
  data: Record<string, unknown>
}

/** Whether the pointer sits in the middle half of the row, away from either edge. */
function inMiddle(row: HTMLElement, input: { clientY: number }): boolean {
  const box = row.getBoundingClientRect()
  const quarter = box.height / 4
  return (
    input.clientY > box.top + quarter && input.clientY < box.bottom - quarter
  )
}

/**
 * Makes one row draggable and a drop target, answering the edge a drag over
 * it lands on, top or bottom, else null. Rows of different lists never drop
 * on each other, but a `nest` takes drops on the row's middle from any list,
 * and an `outdent` drops past its bottom edge left of its content.
 */
export function useReorderRow(
  element: RefObject<HTMLElement | null>,
  {
    list,
    index,
    enabled,
    nest,
    outdent,
  }: {
    list: string
    index: number
    enabled: boolean
    nest?: NestOption
    outdent?: OutdentOption
  },
): Edge | null {
  const [edge, setEdge] = useState<Edge | null>(null)

  useEffect(() => {
    const row = element.current
    if (!row || !enabled) return
    const data: Record<string | symbol, unknown> = { list, index }
    return combine(
      draggable({ element: row, getInitialData: () => data }),
      dropTargetForElements({
        element: row,
        canDrop: ({ source }) =>
          isRow(source.data, list) ||
          (nest?.accepts(source.data) ?? false) ||
          (outdent?.accepts(source.data) ?? false),
        getData: ({ input, source }) => {
          const edged = attachClosestEdge(data, {
            element: row,
            input,
            allowedEdges: ['top', 'bottom'],
          })
          if (nest?.accepts(source.data) && inMiddle(row, input)) {
            return { ...edged, ...nest.data, inside: true }
          }
          return outdent?.accepts(source.data) &&
            extractClosestEdge(edged) === 'bottom' &&
            input.clientX < row.getBoundingClientRect().left + outdent.inset
            ? { ...edged, ...outdent.data, outside: true }
            : edged
        },
        onDrag: ({ self, source }) => {
          const inside = self.data.inside === true
          const outside = self.data.outside === true
          nest?.onOver(inside)
          outdent?.onOver(outside)
          if (outside) {
            setEdge('bottom')
            return
          }
          if (inside || !isRow(source.data, list)) {
            setEdge(null)
            return
          }
          // A row over itself, or over the edge that leaves it where it is, shows no line.
          const next = extractClosestEdge(self.data)
          const from = source.data.index as number
          const stays =
            from === index ||
            (next === 'top' && from === index - 1) ||
            (next === 'bottom' && from === index + 1)
          setEdge(stays ? null : next)
        },
        onDragLeave: () => {
          nest?.onOver(false)
          outdent?.onOver(false)
          setEdge(null)
        },
        onDrop: () => {
          nest?.onOver(false)
          outdent?.onOver(false)
          setEdge(null)
        },
      }),
    )
  }, [element, list, index, enabled, nest, outdent])

  return edge
}

/**
 * Calls `onMove` when a row drops on another of its list, never for a drop in
 * place, `onNest` when it drops on a row's middle that nests it, and
 * `onOutdent` when it drops one level out. A test in place of a list watches
 * every list it passes.
 */
export function useReorderMonitor(
  list: string | ((list: string) => boolean),
  onMove: (from: number, to: number, list: string) => void,
  onNest?: (
    from: number,
    list: string,
    target: Record<string | symbol, unknown>,
  ) => void,
  onOutdent?: (
    from: number,
    list: string,
    target: Record<string | symbol, unknown>,
  ) => void,
): void {
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) =>
          typeof list === 'string'
            ? isRow(source.data, list)
            : typeof source.data.list === 'string' &&
              list(source.data.list) &&
              isRow(source.data, source.data.list),
        onDrop: ({ source, location }) => {
          const target = location.current.dropTargets[0]
          const of = source.data.list as string
          if (target?.data.inside === true) {
            onNest?.(source.data.index as number, of, target.data)
            return
          }
          if (target?.data.outside === true) {
            onOutdent?.(source.data.index as number, of, target.data)
            return
          }
          if (!target || !isRow(target.data, of)) return
          const from = source.data.index as number
          const to = getReorderDestinationIndex({
            startIndex: from,
            indexOfTarget: target.data.index as number,
            closestEdgeOfTarget: extractClosestEdge(target.data),
            axis: 'vertical',
          })
          if (to !== from) onMove(from, to, of)
        },
      }),
    [list, onMove, onNest, onOutdent],
  )
}
