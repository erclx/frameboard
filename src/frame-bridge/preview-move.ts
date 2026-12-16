import { holdOrder } from '@/shared/frame-bridge/elements'

import { whenShown } from './shared-paint'

/** An element a preview moved among its siblings, and the node it sits before in the file. */
interface Moved {
  element: Element
  parent: Element
  /** Where the file has it, null for the parent's end. */
  home: ChildNode | null
  /** Where the preview has it. */
  away: ChildNode | null
}

let moved: Moved | null = null

const listeners = new Set<() => void>()

/** Runs `listener` whenever a preview moves an element or puts it back, answering how to stop. */
export function onPreviewMove(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Moves a child without restarting what it plays, where the browser can. */
function put(parent: Element, element: Element, sibling: ChildNode | null) {
  // A script of the page's own may have taken the sibling out since.
  const before = sibling?.parentNode === parent ? sibling : null
  const keeping = parent as Element & {
    moveBefore?: (node: Node, child: Node | null) => void
  }
  if (keeping.moveBefore) keeping.moveBefore(element, before)
  else parent.insertBefore(element, before)
}

/**
 * Moves an element to sit before a sibling, or last on null, with nothing
 * written, so its siblings reflow. Every index still counts in file order.
 */
export function previewMove(element: Element, before: Element | null): void {
  if (moved?.element === element && moved.away === before) return
  restore()
  const parent = element.parentElement
  if (parent) {
    moved = { element, parent, home: element.nextSibling, away: before }
    holdOrder(document, true)
    put(parent, element, before)
  }
  tellMoved()
}

/** Puts a previewed element back where the file has it. */
export function endPreviewMove(): void {
  if (!moved) return
  restore()
  tellMoved()
}

/**
 * Runs `read` with the page in its file's order, putting any preview back
 * after it in the same task, so nothing paints between. A gap read off the
 * previewed order would chase the pointer.
 */
export function inFileOrder<T>(read: () => T): T {
  const held = moved
  if (!held) return read()
  put(held.parent, held.element, held.home)
  try {
    return read()
  } finally {
    put(held.parent, held.element, held.away)
  }
}

function restore(): void {
  if (!moved) return
  const { element, parent, home } = moved
  put(parent, element, home)
  moved = null
  holdOrder(document, false)
}

/** Tells each listener a preview moved an element, as a lift does too. */
export function tellMoved(): void {
  whenShown(() => {
    for (const listener of listeners) listener()
  })
}

/** Whether a preview holds an element out of its file order. */
export function isReordered(): boolean {
  return moved !== null
}
