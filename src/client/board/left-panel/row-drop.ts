import { isComponentName } from '@/shared/components'
import type { TreeElement } from '@/shared/records/elements'

/** Whether a component copy is the element or holds it, which keeps hand edits off it. */
function inCopy(
  rows: ReadonlyMap<number, TreeElement>,
  index: number | null,
): boolean {
  for (let at = index === null ? undefined : rows.get(index); at;) {
    if (isComponentName(at.tag)) return true
    at = at.parent === null ? undefined : rows.get(at.parent)
  }
  return false
}

/**
 * The element a drop past this row's bottom edge lands right after, one level
 * out: its parent, while it is that parent's last child with nothing open
 * under it. Null for a child of `body`, or inside a component copy.
 */
export function outdentAnchor(
  elements: readonly TreeElement[],
  index: number,
  open: boolean,
): number | null {
  const rows = new Map(elements.map((element) => [element.index, element]))
  const row = rows.get(index)
  if (!row || row.parent === null || inCopy(rows, row.parent)) return null
  const last = elements.findLast((element) => element.parent === row.parent)
  const holds = elements.some((element) => element.parent === index)
  return last === row && !(open && holds) ? row.parent : null
}

/**
 * Whether the element at `index` may land right after `anchor`: never the
 * anchor or an element holding it, and never a part of a component copy.
 */
export function landsAfter(
  elements: readonly TreeElement[],
  index: number,
  anchor: number,
): boolean {
  const rows = new Map(elements.map((element) => [element.index, element]))
  for (let at: number | null = anchor; at !== null;) {
    if (at === index) return false
    at = rows.get(at)?.parent ?? null
  }
  return !inCopy(rows, rows.get(index)?.parent ?? null)
}
