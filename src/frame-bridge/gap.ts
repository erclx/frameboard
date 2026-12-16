import {
  elementAt,
  elementIndex,
  isLocked,
  isUnrendered,
  renderedHash,
} from '@/shared/frame-bridge/elements'
import {
  type Gap,
  type GapLine,
  placesFree,
  type ShownGap,
} from '@/shared/frame-bridge/gap'
import type {
  BridgeOps,
  FramePoint,
  PickedElement,
} from '@/shared/frame-bridge/messages'

import {
  canStand,
  carriedAs,
  endLift,
  inFlow,
  isLiftable,
  lift,
  overHome,
} from './carry'
import { drawnRect, isCopy, standCopy } from './drawn-box'
import type { Handlers } from './handler'
import { resizeKindOf, shownMeasure } from './measure'
import { cornerUnder, mirrorsIn, paddingCorner } from './mirrored'
import {
  endPreviewMove,
  inFileOrder,
  isReordered,
  previewMove,
} from './preview-move'
import { drawTogether, showPending, withPending } from './shared-paint'

/** The page's root and wrapper elements, a point on which picks no element. */
const FRAME_LEVEL = new Set(['html', 'body'])

/** The topmost element under a frame point past `over` and what it holds, or the topmost no lock holds when `unlocked`. */
function topAt(
  { x, y }: FramePoint,
  unlocked: boolean,
  over: Element | null = null,
): Element | null {
  const drawn = document.elementsFromPoint(x, y)
  return (
    drawn.find(
      (element) => !(unlocked && isLocked(element)) && !over?.contains(element),
    ) ?? null
  )
}

/** The element under a frame point and each ancestor below `body`, empty over the root or wrapper. */
function chainAt(at: FramePoint, unlocked: boolean): PickedElement[] {
  const chain: PickedElement[] = []
  for (
    let element = topAt(at, unlocked);
    element && !FRAME_LEVEL.has(element.localName);
    element = element.parentElement
  ) {
    if (isUnrendered(element)) continue
    const index = elementIndex(document, element)
    if (index !== null) chain.push({ index, tag: element.localName })
  }
  return chain
}

/** Elements that never hold a placed element, whatever their display. */
const LEAVES = new Set([
  'area',
  'br',
  'col',
  'embed',
  'hr',
  'iframe',
  'img',
  'input',
  'link',
  'meta',
  'model-viewer',
  'noscript',
  'object',
  'picture',
  'script',
  'select',
  'source',
  'style',
  'template',
  'textarea',
  'title',
  'track',
  'video',
  'audio',
  'canvas',
  'wbr',
  // Phrasing content, where a parser closes or moves a block placed inside.
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'button',
  'label',
  'a',
])

const HTML_NS = 'http://www.w3.org/1999/xhtml'

/**
 * Whether `element` is an empty block `div`, as a drawn Rectangle or Ellipse
 * is, which a nesting placement goes inside.
 */
function isEmptyShape(element: Element): boolean {
  if (
    element.localName !== 'div' ||
    element.namespaceURI !== HTML_NS ||
    element.childElementCount > 0 ||
    (element.textContent ?? '').trim() !== '' ||
    element.closest('svg, math')
  ) {
    return false
  }
  const display = getComputedStyle(element).display
  return !display.startsWith('inline') && display !== 'contents'
}

/**
 * Whether only the Text tool laid `element` out, centering the one text in its
 * flow, so its own style states those three declarations with no direction,
 * wrap, or gap anywhere.
 */
function isCenteredByText(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return false
  const { display, alignItems, justifyContent } = element.style
  if (
    display !== 'flex' ||
    alignItems !== 'center' ||
    justifyContent !== 'center'
  ) {
    return false
  }
  const style = getComputedStyle(element)
  if (
    style.flexDirection !== 'row' ||
    style.flexWrap !== 'nowrap' ||
    style.rowGap !== 'normal' ||
    style.columnGap !== 'normal'
  ) {
    return false
  }
  const held = [...element.children].filter((child) => {
    const { display: shown, position } = getComputedStyle(child)
    return shown !== 'none' && position !== 'absolute' && position !== 'fixed'
  })
  return held.length === 1 && resizeKindOf(held[0] ?? null) === 'text'
}

/**
 * Which empty shapes a placement goes inside: none, as a drawn shape lands
 * beside one, the whole shape for a Text, or for a carried element its middle
 * alone, so a press on its outer quarters still reorders beside it.
 */
type Nesting = 'none' | 'whole' | 'middle'

function nestsIn(element: Element, nests: Nesting, at: FramePoint): boolean {
  if (nests === 'none' || !isEmptyShape(element)) return false
  if (nests === 'whole') return true
  const box = element.getBoundingClientRect()
  const insetX = box.width / 4
  const insetY = box.height / 4
  return (
    at.x > box.left + insetX &&
    at.x < box.right - insetX &&
    at.y > box.top + insetY &&
    at.y < box.bottom - insetY
  )
}

/**
 * Whether a placed element can go inside `element`. An empty box is a leaf, so
 * a shape drawn on a placed shape lands beside it, unless the placement nests.
 */
function holds(element: Element, nests: Nesting, at: FramePoint): boolean {
  if (element.localName === 'body') return true
  if (nestsIn(element, nests, at)) return true
  if (
    element.namespaceURI !== HTML_NS ||
    LEAVES.has(element.localName) ||
    // A copy's place gives its tag a box, and what it holds stays its own.
    isCopy(element) ||
    element.childElementCount === 0
  ) {
    return false
  }
  if (element.closest('svg, math')) return false
  const display = getComputedStyle(element).display
  if (display.startsWith('inline') || display === 'contents') return false
  return ![...element.childNodes].some(
    (node) =>
      node.nodeType === Node.TEXT_NODE &&
      (node.textContent ?? '').trim() !== '',
  )
}

/** The flow a container lays its children out in, read off its computed style. */
function flowOf(style: CSSStyleDeclaration): {
  row: boolean
  reverse: boolean
  flow: boolean
} {
  const display = style.display
  if (display.endsWith('grid')) return { row: true, reverse: false, flow: true }
  if (!display.endsWith('flex')) {
    return { row: false, reverse: false, flow: false }
  }
  const direction = style.flexDirection
  return {
    row: direction.startsWith('row'),
    reverse: direction.endsWith('reverse'),
    flow: true,
  }
}

/** Where an element placed out of the flow in `container` counts its offsets from, in frame pixels. */
function originOf(container: Element): FramePoint {
  const positioned = (node: Element) => {
    const { position, transform, scale } = getComputedStyle(node)
    return position !== 'static' || transform !== 'none' || scale !== 'none'
  }
  let anchor: Element | null =
    container === document.body || container === document.documentElement
      ? null
      : container
  for (let node: Element | null = container; node && !anchor;) {
    if (positioned(node)) anchor = node
    node = node.parentElement
  }
  if (!anchor) return { x: 0 - scrollX, y: 0 - scrollY }
  return paddingCorner(anchor, mirrorsIn(anchor))
}

/** Whether a point sits before a child in its container's reading order. */
function sitsBefore(
  at: FramePoint,
  box: DOMRect,
  row: boolean,
  reverse: boolean,
): boolean {
  if (!row) {
    const middle = box.top + box.height / 2
    return reverse ? at.y > middle : at.y < middle
  }
  // A row that wraps reads line by line, so a point above a child's line is before it.
  if (at.y < box.top) return true
  if (at.y > box.bottom) return false
  const middle = box.left + box.width / 2
  return reverse ? at.x > middle : at.x < middle
}

/**
 * The container and gap under a point, read along x in a row or grid, else y.
 * An element that cannot hold one gives its parent's gap, and a locked one or
 * `free`, carried over the point, what sits behind it.
 */
export function gapAt(
  at: FramePoint,
  nests: Nesting = 'none',
  free: Element | null = null,
): Gap | null {
  const body = document.body
  if (!body) return null
  // An element carried free sits under its own pointer, and its parent holds it whatever else is there.
  const home = free?.parentElement ?? null
  let container = topAt(at, true, free)
  if (!container || !body.contains(container)) container = body
  while (container && container !== home && !holds(container, nests, at)) {
    container = container.parentElement
  }
  // A parent that closed up without the element still takes it back over the box it drew.
  if (free && home && container?.contains(home) && overHome(free, at)) {
    container = home
  }
  const parent = container && elementIndex(document, container)
  if (!container || parent === null || parent === undefined) return null

  const style = getComputedStyle(container)
  const { row, reverse: written, flow: laidOut } = flowOf(style)
  // A second Text joining the row would slide the first off the center it was given.
  const flow = laidOut && !(nests === 'whole' && isCenteredByText(container))
  const mirrored = mirrorsIn(container)
  // A mirrored container draws its children the other way about, as a reversed one does.
  const reverse = written !== (row ? mirrored.x : mirrored.y)
  const children = [...container.children].flatMap((child) => {
    const index = elementIndex(document, child)
    const box = child.getBoundingClientRect()
    // A child drawing nothing, as one with display none, marks no gap.
    return index !== null && (box.width > 0 || box.height > 0)
      ? [{ index, box }]
      : []
  })
  const next = children.findIndex(({ box }) =>
    sitsBefore(at, box, row, reverse),
  )
  const after = next === -1 ? children.at(-1) : children[next - 1]
  const ahead = next === -1 ? undefined : children[next]
  const padding = (side: string) =>
    Number.parseFloat(style.getPropertyValue(`padding-${side}`)) || 0
  return {
    parent,
    before: ahead?.index ?? null,
    row,
    flow,
    origin: originOf(container),
    ...(mirrored.x || mirrored.y ? { mirrored } : {}),
    room: Math.max(
      0,
      container.clientWidth - padding('left') - padding('right'),
    ),
    line: lineAt(container.getBoundingClientRect(), style, row, reverse, {
      after: after?.box,
      ahead: ahead?.box,
    }),
    ...(nestsIn(container, nests, at) ? { nested: true } : {}),
  }
}

/** The line between the two children a gap sits between, across the container's content box. */
function lineAt(
  box: DOMRect,
  style: CSSStyleDeclaration,
  row: boolean,
  reverse: boolean,
  { after, ahead }: { after?: DOMRect; ahead?: DOMRect },
): GapLine {
  const padding = (side: string) =>
    Number.parseFloat(style.getPropertyValue(`padding-${side}`)) || 0
  const content = {
    left: box.left + padding('left'),
    right: box.right - padding('right'),
    top: box.top + padding('top'),
    bottom: box.bottom - padding('bottom'),
  }
  if (row) {
    // Reversed, the child ahead in the file sits to the right.
    const leftOf = reverse ? ahead : after
    const rightOf = reverse ? after : ahead
    const x =
      leftOf && rightOf
        ? (leftOf.right + rightOf.left) / 2
        : (leftOf?.right ?? rightOf?.left ?? content.left)
    const line = ahead ?? after
    const top = line?.top ?? content.top
    const bottom = line?.bottom ?? content.bottom
    return { x, y: top, width: 0, height: Math.max(0, bottom - top) }
  }
  const above = reverse ? ahead : after
  const below = reverse ? after : ahead
  const y =
    above && below
      ? (above.bottom + below.top) / 2
      : (above?.bottom ?? below?.top ?? content.top)
  return {
    x: content.left,
    y,
    width: Math.max(0, content.right - content.left),
    height: 0,
  }
}

/**
 * The gap a carried element at `index` could move to under a point, null
 * where the move would change nothing or could not land.
 */
function moveGapAt(at: FramePoint, index: number): Gap | null {
  const element = elementAt(document, index)
  // Read as drawn, since a free element is out of the flow from its first step to its drop.
  if (element && carriedAs(element) === 'free') {
    return gapAt(at, 'none', element)
  }
  return inFlow(() => inFileOrder(() => siblingGapAt(at, element, index)))
}

/** The gap an element of a flex or grid container could move to, read with the page as its file has it. */
function siblingGapAt(
  at: FramePoint,
  element: Element | null,
  index: number,
): Gap | null {
  const gap = gapAt(at, 'middle')
  const parent = gap ? elementAt(document, gap.parent) : null
  if (!gap || !element || !parent || element.contains(parent)) return null
  const next = element.nextElementSibling
  const sits =
    parent === element.parentElement &&
    (gap.before === index ||
      gap.before === (next ? elementIndex(document, next) : null))
  return sits ? null : gap
}

/**
 * The color `fill` resolves to in the page, in its theme, since the board's
 * own sheet sets tokens of the same names. Null for a page with no body.
 */
function paintOf(fill: string): string | null {
  if (!document.body) return null
  // Added and taken out in one task, so the page never paints it.
  const probe = document.createElement('div')
  probe.style.background = fill
  document.body.append(probe)
  const color = getComputedStyle(probe).backgroundColor
  probe.remove()
  return color
}

/** How near two corners sit to read as one spot, past what rounding to a pixel moves either. */
const SAME_SPOT_PX = 1

/**
 * The corner the offsets of a new copy of `name` in `container` count to for
 * it to draw centered on a point, stepped past each child drawn from that corner, so a second copy
 * never covers the first. Read off a probe the page never paints.
 */
function copyCorner(
  container: Element,
  {
    name,
    at,
    step,
  }: Pick<BridgeOps['copy-corner']['args'], 'name' | 'at' | 'step'>,
): FramePoint {
  const taken = [...container.children].flatMap((child) => {
    const { left, top, width, height } = drawnRect(child)
    return width > 0 && height > 0 ? [{ left, top }] : []
  })
  const probe = document.createElement(name)
  container.append(probe)
  if (isCopy(probe)) standCopy(probe, 'absolute')
  const tag = probe.getBoundingClientRect()
  const drawn = drawnRect(probe)
  probe.remove()
  let x = Math.round(at.x - drawn.width / 2)
  let y = Math.round(at.y - drawn.height / 2)
  while (
    taken.some(
      ({ left, top }) =>
        Math.abs(left - x) <= SAME_SPOT_PX && Math.abs(top - y) <= SAME_SPOT_PX,
    )
  ) {
    x += step
    y += step
  }
  const mirrored = mirrorsIn(container)
  const corner = cornerUnder(
    new DOMRect(x, y, drawn.width, drawn.height),
    mirrored,
  )
  const past = cornerUnder(drawn, mirrored)
  const from = cornerUnder(tag, mirrored)
  return { x: corner.x - (past.x - from.x), y: corner.y - (past.y - from.y) }
}

export const gapHandlers: Handlers = {
  'pick-at': ({ at, unlocked }) => ({
    hash: renderedHash(document),
    chain: chainAt(at, unlocked === true),
  }),
  'gap-at': ({ at, carried, nests }): ShownGap | null => {
    const hash = renderedHash(document)
    const gap =
      carried === undefined
        ? gapAt(at, nests === true ? 'whole' : 'none')
        : moveGapAt(at, carried)
    return hash && gap ? { hash, gap } : null
  },
  'preview-move': ({ index, hash, at, by }) => {
    const element =
      renderedHash(document) === hash ? elementAt(document, index) : null
    if (!element) {
      showPending()
      endLift()
      endPreviewMove()
      return null
    }
    const gap = at && withPending(() => moveGapAt(at, index))
    const parent = gap?.flow ? elementAt(document, gap.parent) : null
    if (gap && parent !== null && parent === element.parentElement) {
      showPending()
      endLift()
      previewMove(
        element,
        gap.before === null ? null : elementAt(document, gap.before),
      )
      return shownMeasure(index)
    }
    const as = withPending(() => carriedAs(element))
    const out = as === 'free' || !at || (gap !== null && placesFree(gap))
    const step = () => {
      if (by && as !== 'text' && out && canStand(element)) lift(element, by)
      else endLift()
      return shownMeasure(index)
    }
    // A reorder moves nodes rather than one style, so leaving it shows at once.
    if (isReordered() || !isLiftable(element)) {
      endPreviewMove()
      return step()
    }
    const { value, at: shows } = drawTogether(element, step)
    return value && { ...value, at: shows }
  },
  paint: ({ fill }) => paintOf(fill),
  'copy-corner': ({ hash, parent, ...args }) => {
    const container =
      renderedHash(document) === hash ? elementAt(document, parent) : null
    return container && copyCorner(container, args)
  },
}
