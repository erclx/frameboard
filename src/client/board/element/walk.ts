import type { TreeElement } from '@/shared/records/elements'

/**
 * Where a key moves the selection inside one frame's tree. `at` is the
 * selected element's index, null for the frame itself, and each answer is an
 * index, null for the frame, or undefined when the key has nowhere to go.
 */

/** Enter: the first child, the frame's first being the first child of `body`. */
export function down(
  tree: readonly TreeElement[],
  at: number | null,
): number | undefined {
  return tree.find((element) => element.parent === at)?.index
}

/** Esc: the element it sits in, the frame above a child of `body`. */
export function up(
  tree: readonly TreeElement[],
  at: number,
): number | null | undefined {
  return tree.find((element) => element.index === at)?.parent
}

/** Tab, or Shift+Tab with `step` -1: the next or previous sibling, wrapping within the parent. */
export function sibling(
  tree: readonly TreeElement[],
  at: number,
  step: 1 | -1,
): number | undefined {
  const parent = up(tree, at)
  if (parent === undefined) return undefined
  const siblings = tree.filter((element) => element.parent === parent)
  const position = siblings.findIndex((element) => element.index === at)
  const count = siblings.length
  return siblings[(position + step + count) % count]?.index
}

/** An element's place among its siblings and how many there are, undefined for one with no parent. */
export function siblingPlace(
  tree: readonly TreeElement[],
  at: number,
): { place: number; count: number } | undefined {
  const parent = up(tree, at)
  if (parent === undefined) return undefined
  const siblings = tree.filter((element) => element.parent === parent)
  const place = siblings.findIndex((element) => element.index === at)
  return place < 0 ? undefined : { place, count: siblings.length }
}

/**
 * The gap `/api/frames/move` takes to move `at` among its siblings, counted
 * with it lifted out. A move to the end stays ahead of a script closing the
 * parent, which may read the element as it runs.
 */
export function siblingGap(
  tree: readonly TreeElement[],
  at: number,
  to: (place: number, count: number) => number,
  body = (tree[0]?.index ?? 0) - 1,
): { parent: number; before: number | null } | undefined {
  const parent = up(tree, at)
  if (parent === undefined) return undefined
  const siblings = tree.filter((element) => element.parent === parent)
  const from = siblings.findIndex((element) => element.index === at)
  const place = to(from, siblings.length)
  if (place === from || place < 0 || place >= siblings.length) return undefined
  const rest = siblings.filter((element) => element.index !== at)
  return {
    parent: parent ?? body,
    before: rest[place]?.index ?? rest.at(-1)?.unlistedNext ?? null,
  }
}

/**
 * The gap `/api/frames/move` takes to move `at` right after `after`, in the
 * element holding `after`, as a Layers drop one level up lands it. Undefined
 * for a place `at` already holds, or one inside `at` itself.
 */
export function afterGap(
  tree: readonly TreeElement[],
  at: number,
  after: number,
  body = (tree[0]?.index ?? 0) - 1,
): { parent: number; before: number | null } | undefined {
  const rows = new Map(tree.map((element) => [element.index, element]))
  for (let on: number | null = after; on !== null;) {
    if (on === at) return undefined
    on = rows.get(on)?.parent ?? null
  }
  const anchor = rows.get(after)
  if (!anchor) return undefined
  const siblings = tree.filter((element) => element.parent === anchor.parent)
  const next = siblings[siblings.indexOf(anchor) + 1]
  if (next?.index === at) return undefined
  return {
    parent: anchor.parent ?? body,
    before: next?.index ?? anchor.unlistedNext ?? null,
  }
}
