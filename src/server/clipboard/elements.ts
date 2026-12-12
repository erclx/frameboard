import type { FrameSource, Sheet } from '@/server/checks/frame-source'
import type { EditRefused } from '@/server/edit/apply'
import { elementPlaceFacts, isPlaced } from '@/server/edit/elements'
import { outermost, type Placement, unlockedMarkup } from '@/server/edit/insert'
import {
  type CarriedElement,
  type CrossingFrames,
  landAcross,
} from '@/server/edit/move'

/**
 * Elements as the clipboard holds them: each one's markup, and the frame that
 * drew them as it was when copied, so a paste reads neither the source nor
 * its sheets again.
 */
export interface HeldElements {
  /** The project copied from, whose assets and components the markup names. */
  readonly project: string
  readonly source: FrameSource
  /** The outermost elements in document order, each by its index in `source`. */
  readonly items: readonly CarriedElement[]
}

/**
 * Holds the named elements of a frame, an inner one going with its outer, and
 * refuses them all for a locked element or a part of a component copy.
 */
export function holdElements(
  source: FrameSource,
  indexes: readonly number[],
  sheets: Sheet[],
): { readonly ok: true; readonly held: HeldElements } | EditRefused {
  const facts = elementPlaceFacts(source, sheets)
  const items: CarriedElement[] = []
  for (const index of outermost(source.html, indexes)) {
    const read = unlockedMarkup(source.html, index)
    if (!read.ok) return read
    items.push({
      index,
      markup: read.markup,
      ...(isPlaced(facts[index]) ? { keepsPlace: true } : {}),
    })
  }
  return { ok: true, held: { project: source.project, source, items } }
}

/**
 * Writes held elements into a gap of `target`, a placed one last in the gap's
 * parent at the offsets it holds, each keeping the look its own frame gave it.
 */
export function pasteElements(
  target: string,
  held: HeldElements,
  gap: Placement,
  frames: Omit<CrossingFrames, 'source'>,
): ReturnType<typeof landAcross> {
  return landAcross(target, held.items, gap, {
    ...frames,
    source: held.source,
  })
}
