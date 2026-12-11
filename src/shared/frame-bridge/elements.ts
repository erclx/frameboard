import { LOCKED_ATTRIBUTE, UNRENDERED_TAGS } from '@/shared/element-marks'
import { LOOK_MARKER, RENDERED_HASH } from '@/shared/theme'

/** The elements of each document a preview reorders, in the order its file states them. */
const orders = new WeakMap<Document, readonly Element[]>()

/**
 * Holds a document's elements in the order they stand in now, or lets them
 * go, so a preview moving one leaves every file index naming what it did.
 */
export function holdOrder(document: Document, on: boolean): void {
  if (on) orders.set(document, frameElements(document))
  else orders.delete(document)
}

/**
 * A live frame's elements in `querySelectorAll('*')` order, skipping the ones
 * the frame route injected, so an index here is the edit address's index
 * into the file on disk.
 */
export function frameElements(document: Document): readonly Element[] {
  const held = orders.get(document)
  if (held) return held
  return [...document.querySelectorAll('*')].filter(
    (element) => !element.hasAttribute(LOOK_MARKER),
  )
}

/** The file index of an element in a live frame, or null for an injected one. */
export function elementIndex(
  document: Document,
  element: Element,
): number | null {
  const index = frameElements(document).indexOf(element)
  return index === -1 ? null : index
}

/** The element at a file index in a live frame, or null when the frame holds none there. */
export function elementAt(document: Document, index: number): Element | null {
  return frameElements(document)[index] ?? null
}

/**
 * The content hash of the file a live frame rendered, read off the stamp the
 * frame route put on its injected style, or null for a document with none.
 */
export function renderedHash(document: Document): string | null {
  return (
    document
      .querySelector(`style[${LOOK_MARKER}]`)
      ?.getAttribute(RENDERED_HASH) ?? null
  )
}

/** Whether the element or one holding it is locked against canvas presses. */
export function isLocked(element: Element): boolean {
  return element.closest(`[${LOCKED_ATTRIBUTE}]`) !== null
}

/** Whether the element renders nothing, so nothing on the canvas picks it. */
export function isUnrendered(element: Element): boolean {
  return UNRENDERED_TAGS.has(element.localName)
}
