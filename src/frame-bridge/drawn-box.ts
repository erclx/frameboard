/**
 * The box an element draws in the viewport, a `display: contents` element such
 * as a copy's host taking the union of what it renders, its shadow root included.
 */
export function drawnRect(element: Element): DOMRectReadOnly {
  const own = element.getBoundingClientRect()
  if (getComputedStyle(element).display !== 'contents') return own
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
