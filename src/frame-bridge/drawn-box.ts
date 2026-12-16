import { isComponentName } from '@/shared/components'

/** Whether an element is a component's copy, whose main draws in its shadow root. */
export function isCopy(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.shadowRoot !== null &&
    isComponentName(element.localName)
  )
}

/** Whether a copy's tag has the box a placement writes on it, which its main never drew in. */
export function isGivenBox(element: Element): boolean {
  if (!isCopy(element) || element.style.display !== 'block') return false
  const { position } = getComputedStyle(element)
  return position === 'absolute' || position === 'fixed'
}

/** What standing a copy out of the flow wrote beside its place. */
export interface CopyStand {
  /** The width pinned on it, left out where it draws the same without one. */
  width?: number
  /** True when its tag has a box of its main's own, so none was given. */
  boxed?: true
}

/**
 * Stands a copy at the corner its offsets count from, in a box of its own
 * where its tag draws none, writing on its live style for the caller to put
 * back. It keeps the width it drew where its main counts from what holds it.
 */
export function standCopy(
  copy: HTMLElement,
  position: 'absolute' | 'fixed',
): CopyStand {
  const set = (property: string, value: string) =>
    copy.style.setProperty(property, value, 'important')
  // A hidden one says nothing of its tag's box until its own none is off.
  if (getComputedStyle(copy).display === 'none') {
    copy.style.removeProperty('display')
  }
  const { display, width } = getComputedStyle(copy)
  const drawn = drawnRect(copy).width
  const boxed = display !== 'contents' && !isGivenBox(copy)
  set('position', position)
  set('left', '0px')
  set('top', '0px')
  if (display === 'contents') set('display', 'block')
  const stand: CopyStand = boxed ? { boxed } : {}
  if (Math.abs(drawnRect(copy).width - drawn) <= 0.5) return stand
  const pinned = Math.round((boxed && Number.parseFloat(width)) || drawn)
  set('width', `${pinned}px`)
  return { ...stand, width: pinned }
}

/**
 * The box an element draws in the viewport. A tag with no box of its own, as
 * a copy's is in the flow or where a placement gave it one, takes the union
 * of what it renders, its shadow root included.
 */
export function drawnRect(element: Element): DOMRectReadOnly {
  const own = element.getBoundingClientRect()
  const through =
    getComputedStyle(element).display === 'contents' ||
    isGivenBox(element) ||
    (isCopy(element) && (own.width === 0 || own.height === 0))
  if (!through) return own
  const rects = renderedRects(element)
  if (rects.length === 0) return own
  const left = Math.min(...rects.map((rect) => rect.left))
  const top = Math.min(...rects.map((rect) => rect.top))
  const right = Math.max(...rects.map((rect) => rect.right))
  const bottom = Math.max(...rects.map((rect) => rect.bottom))
  return new DOMRect(left, top, right - left, bottom - top)
}

/** Whether an element draws anything, its own box or, through `display: contents`, what it renders. */
export function drawsBox(element: Element): boolean {
  if (element.getClientRects().length > 0) return true
  return (
    getComputedStyle(element).display === 'contents' &&
    renderedRects(element).length > 0
  )
}

/** The boxes a `display: contents` element renders, walking its shadow root or children, and a slot's assigned nodes. */
function renderedRects(element: Element): DOMRect[] {
  const nodes = element.shadowRoot
    ? [...element.shadowRoot.childNodes]
    : element instanceof HTMLSlotElement &&
        element.assignedNodes({ flatten: true }).length > 0
      ? element.assignedNodes({ flatten: true })
      : [...element.childNodes]
  return nodes.flatMap((node) => rectsOf(node))
}

function rectsOf(node: Node): DOMRect[] {
  if (node instanceof Element) {
    if (getComputedStyle(node).display === 'contents') {
      return renderedRects(node)
    }
    const rect = node.getBoundingClientRect()
    return rect.width > 0 || rect.height > 0 ? [rect] : []
  }
  if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
    const range = document.createRange()
    range.selectNodeContents(node)
    const rect = range.getBoundingClientRect()
    return rect.width > 0 || rect.height > 0 ? [rect] : []
  }
  return []
}
