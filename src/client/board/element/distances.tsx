import type { Box } from '../geometry/box'
import { screen } from '../geometry/draw'
import { OVERLAY_Z } from '../geometry/overlay'

/**
 * One measured gap on the board, as a snap gap draws: along x at height `at`
 * for `axis: 'x'`, along y at `at` across for `axis: 'y'`, `from` to `to`.
 */
interface Distance {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}

function holds(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

/** The middle of where two runs overlap, or of the first run where they do not. */
function across(start: number, size: number, other: number, otherSize: number) {
  const low = Math.max(start, other)
  const high = Math.min(start + size, other + otherSize)
  return high >= low ? (low + high) / 2 : start + size / 2
}

/**
 * The gaps from the selected box to the hovered one: the inset on each side
 * when one holds the other, else the gap on each axis the two sit apart on.
 * A side with no gap measures nothing.
 */
function distancesBetween(selected: Box, hovered: Box): Distance[] {
  const right = (box: Box) => box.x + box.width
  const bottom = (box: Box) => box.y + box.height
  const outer = holds(hovered, selected)
    ? hovered
    : holds(selected, hovered)
      ? selected
      : null
  if (outer) {
    const inner = outer === hovered ? selected : hovered
    const middleY = inner.y + inner.height / 2
    const middleX = inner.x + inner.width / 2
    const insets: Distance[] = [
      { axis: 'x', at: middleY, from: outer.x, to: inner.x },
      { axis: 'x', at: middleY, from: right(inner), to: right(outer) },
      { axis: 'y', at: middleX, from: outer.y, to: inner.y },
      { axis: 'y', at: middleX, from: bottom(inner), to: bottom(outer) },
    ]
    return insets.filter(({ from, to }) => to > from)
  }
  const apart: Distance[] = []
  const atY = across(selected.y, selected.height, hovered.y, hovered.height)
  const atX = across(selected.x, selected.width, hovered.x, hovered.width)
  if (hovered.x >= right(selected)) {
    apart.push({ axis: 'x', at: atY, from: right(selected), to: hovered.x })
  } else if (right(hovered) <= selected.x) {
    apart.push({ axis: 'x', at: atY, from: right(hovered), to: selected.x })
  }
  if (hovered.y >= bottom(selected)) {
    apart.push({ axis: 'y', at: atX, from: bottom(selected), to: hovered.y })
  } else if (bottom(hovered) <= selected.y) {
    apart.push({ axis: 'y', at: atX, from: bottom(hovered), to: selected.y })
  }
  return apart.filter(({ from, to }) => to > from)
}

interface DistancesProps {
  /** Both boxes on the board, in the frame's own pixels, which the numbers read. */
  selected: Box
  hovered: Box
}

/**
 * The gaps between the selected element and the hovered one, each a 1 px
 * guide line with its size in px on a tag, as a frame drag's gaps read.
 */
export function Distances({ selected, hovered }: DistancesProps) {
  return (
    <>
      {distancesBetween(selected, hovered).map((distance) => {
        const { axis, at, from, to } = distance
        const middle = (from + to) / 2
        const size = Math.round(to - from)
        return (
          <div key={`${axis}:${from}`} aria-hidden>
            <div
              data-distance={axis}
              className="pointer-events-none absolute bg-guide"
              style={
                axis === 'x'
                  ? {
                      left: from,
                      top: at,
                      width: to - from,
                      height: screen(1),
                      zIndex: OVERLAY_Z + 1,
                    }
                  : {
                      left: at,
                      top: from,
                      height: to - from,
                      width: screen(1),
                      zIndex: OVERLAY_Z + 1,
                    }
              }
            />
            <span
              data-distance-tag={size}
              className="pointer-events-none absolute origin-top-left rounded-[4px] bg-guide px-[5px] py-px text-[10px] leading-[14px] text-white tabular-nums"
              style={{
                left: axis === 'x' ? middle : at,
                top: axis === 'x' ? at : middle,
                // Above the line along x, beside it along y, at a constant screen size.
                transform: `scale(calc(1 / var(--zoom, 1))) ${axis === 'x' ? 'translate(-50%, -120%)' : 'translate(4px, -50%)'}`,
                zIndex: OVERLAY_Z + 1,
              }}
            >
              {size}
            </span>
          </div>
        )
      })}
    </>
  )
}
