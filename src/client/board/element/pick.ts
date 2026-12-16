import { isComponentName } from '@/shared/components'
import { pageBox } from '@/shared/frame-device'
import type { ElementTree, TreeElement } from '@/shared/records/elements'
import type { FrameRecord } from '@/shared/records/list'

import { request } from '../bridge/channel'
import type { Box } from '../geometry/box'
import { type BoardPoint, type FramePick, readPick } from '../notes/pick'
import type { ElementKey } from '../selection'

/**
 * The deepest stated element in a pick, a script's element giving way to its
 * stated ancestor. Null where the tree was read from other bytes than the
 * frame answered from.
 */
function statedIn(
  pick: FramePick,
  tree: ElementTree | null,
): ElementKey | null {
  const hash = pick.shown?.hash
  if (!hash || tree?.hash !== hash) return null
  for (const { index, tag } of pick.shown?.chain ?? []) {
    const row = tree.elements.find((candidate) => candidate.index === index)
    if (row?.tag === tag) return { frame: pick.frame.ref, index, hash }
  }
  return null
}

/**
 * The deepest element the file states under a point, a script's giving way to
 * its stated ancestor and a locked one to what sits behind it. Null where no
 * held tree vouches for the index.
 */
export async function pickElement(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  treeOf: (ref: string) => ElementTree | null,
): Promise<ElementKey | null> {
  const pick = await readPick(container, frames, at, { unlocked: true })
  if (!pick || pick.element === null) return null
  return statedIn(pick, treeOf(pick.frame.ref))
}

/**
 * Picks as `pickElement` does once the frame under the point has its tree,
 * reading it first when the click lands before the tree has arrived, as the
 * Cmd-click that follows a frame's first selection does.
 */
export async function pickElementRead(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  read: (ref: string) => Promise<ElementTree | null>,
): Promise<ElementKey | null> {
  const pick = await readPick(container, frames, at, { unlocked: true })
  if (!pick || pick.element === null) return null
  return statedIn(pick, await read(pick.frame.ref))
}

/**
 * The stated elements in a pick, outermost first, ending at a component copy,
 * whose parts stay closed to hand edits. Null where the tree was read from
 * other bytes than the frame answered from.
 */
function stepsIn(pick: FramePick, tree: ElementTree | null): number[] | null {
  const hash = pick.shown?.hash
  if (!hash || tree?.hash !== hash) return null
  const steps: number[] = []
  for (const { index, tag } of (pick.shown?.chain ?? []).toReversed()) {
    const row = tree.elements.find((candidate) => candidate.index === index)
    if (row?.tag !== tag) continue
    steps.push(index)
    if (isComponentName(tag)) break
  }
  return steps
}

/**
 * The stated element one level below `from`, or below its nearest ancestor,
 * under a point: the frame's own child when neither lies there, and `from`
 * when nothing deeper does. Null where no tree read vouches for the pick.
 */
export async function pickBelow(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  from: ElementKey | null,
  read: (ref: string) => Promise<ElementTree | null>,
): Promise<ElementKey | null> {
  const pick = await readPick(container, frames, at, { unlocked: true })
  if (!pick || pick.element === null) return null
  const tree = await read(pick.frame.ref)
  const steps = tree && stepsIn(pick, tree)
  if (!tree || !steps) return null
  const { ref } = pick.frame
  const place =
    from?.frame === ref && from.hash === tree.hash
      ? deepestHolding(steps, tree.elements, from.index)
      : -1
  const index = steps[place + 1] ?? steps[place]
  return index === undefined ? null : { frame: ref, index, hash: tree.hash }
}

/**
 * What a click selects: the frame's own child, the child of the nearest
 * ancestor the point shares with a held element, or with `deep` the deepest,
 * stopping at a copy. Null over the bare body or where no tree vouches for it.
 */
export async function pickAtDepth(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  held: ElementKey | null,
  read: (ref: string) => Promise<ElementTree | null>,
  { deep = false }: { deep?: boolean } = {},
): Promise<ElementKey | null> {
  const pick = await readPick(container, frames, at, { unlocked: true })
  if (!pick || pick.element === null) return null
  const tree = await read(pick.frame.ref)
  const steps = tree && stepsIn(pick, tree)
  if (!tree || !steps) return null
  const { ref } = pick.frame
  const parent =
    held?.frame === ref && held.hash === tree.hash
      ? tree.elements.find((row) => row.index === held.index)?.parent
      : null
  const shared =
    parent == null ? -1 : deepestHolding(steps, tree.elements, parent)
  const index = deep ? steps.at(-1) : (steps[shared + 1] ?? steps[shared])
  return index === undefined ? null : { frame: ref, index, hash: tree.hash }
}

/** Where in `steps` the element `index` or its nearest ancestor there sits, -1 for neither. */
function deepestHolding(
  steps: readonly number[],
  elements: readonly TreeElement[],
  index: number,
): number {
  const parents = new Map(elements.map((row) => [row.index, row.parent]))
  for (let at = parents.has(index) ? index : null; at !== null;) {
    const place = steps.indexOf(at)
    if (place >= 0) return place
    at = parents.get(at) ?? null
  }
  return -1
}

/** Which of a frame's elements a rectangle on the board touches. */
export type Touching = (rect: Box) => { key: ElementKey; box: Box }[]

/**
 * Reads the boxes of a frame's elements once, answering which a rectangle
 * touches, outermost first, none a lock holds and none while the frame shows
 * bytes the tree does not name.
 */
export async function elementsIn(
  container: ParentNode,
  frame: Pick<FrameRecord, 'ref' | 'box' | 'device' | 'turn'>,
  tree: ElementTree | null,
): Promise<Touching> {
  const page = pageBox(frame.box, frame.device, frame.turn)
  const iframe = container.querySelector<HTMLIFrameElement>(
    `[data-frame="${CSS.escape(frame.ref)}"] iframe`,
  )
  const unlocked = unlockedRows(tree?.elements ?? [])
  const boxes =
    tree && iframe
      ? await request(iframe, 'element-boxes', {
          hash: tree.hash,
          indexes: unlocked.map(({ index }) => index),
        })
      : null
  if (!tree || !boxes) return () => []
  const byIndex = new Map(unlocked.map((row) => [row.index, row]))
  return (rect) => {
    const touched = new Map<number, Box>()
    for (const { index, box } of boxes) {
      const shown = {
        x: page.x + box.x,
        y: page.y + box.y,
        width: box.width,
        height: box.height,
      }
      if (touches(shown, rect)) touched.set(index, shown)
    }
    const insideTouched = ({ parent }: TreeElement): boolean =>
      parent !== null &&
      (touched.has(parent) ||
        (byIndex.has(parent) &&
          insideTouched(byIndex.get(parent) as TreeElement)))
    return unlocked.flatMap((row) => {
      const box = touched.get(row.index)
      return box && !insideTouched(row)
        ? [
            {
              key: { frame: frame.ref, index: row.index, hash: tree.hash },
              box,
            },
          ]
        : []
    })
  }
}

/**
 * What a point that picks no element lands on: the `bare` body beside what a
 * frame holds, the body of an `empty` frame or of a `closed` one no press can
 * pick inside, or `unread` while the page shows other bytes than its tree.
 */
export type Ground = 'bare' | 'empty' | 'closed' | 'unread'

/**
 * What lies under a point in a frame, an element there answering `unread`. A
 * frame drawn with no live page is `closed`, and so is one whose tree the
 * server refuses, as a published copy does each, since `read` waits on any other.
 */
export async function groundAt(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  read: (ref: string) => Promise<ElementTree | null>,
): Promise<Ground> {
  const pick = await readPick(container, frames, at, { unlocked: true })
  if (!pick) return 'unread'
  const { ref } = pick.frame
  if (!container.querySelector(`[data-frame="${CSS.escape(ref)}"] iframe`)) {
    return 'closed'
  }
  const tree = await read(ref)
  if (!tree) return 'closed'
  if (pick.shown?.hash !== tree.hash) return 'unread'
  if (tree.elements.length === 0) return 'empty'
  // The page's own answer, since a pick names no element until the page has loaded.
  return pick.shown?.chain.length === 0 ? 'bare' : 'unread'
}

/**
 * Whether a point lands on a frame's bare `body`, where a press marquees its
 * elements, false for a frame with no live page or nothing in it.
 */
export async function onBareFrame(
  container: ParentNode,
  frames: readonly FrameRecord[],
  at: BoardPoint,
  tree: ElementTree | null,
): Promise<boolean> {
  return (await groundAt(container, frames, at, async () => tree)) === 'bare'
}

/** The rows no lock holds, a locked row taking what it holds with it. */
function unlockedRows(elements: readonly TreeElement[]): TreeElement[] {
  const locked = new Set<number>()
  return elements.filter((row) => {
    const held =
      row.locked === true || (row.parent !== null && locked.has(row.parent))
    if (held) locked.add(row.index)
    return !held
  })
}

function touches(a: Box, b: Box): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  )
}
