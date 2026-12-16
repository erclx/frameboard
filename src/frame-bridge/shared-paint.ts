/**
 * How far ahead of its answer a step names its paint, in ms. The frame and the
 * board paint in processes of their own, so the answer has to cross first.
 */
const LEAD_MS = 6

/** How long a step waits on a paint at most, since a page scrolled off screen paints none. */
const PAINT_WAIT_MS = 100

type Styled = HTMLElement | SVGElement

/** One step's `style`, shown from the first paint at or past `at`, on the clock every page of the machine shares. */
interface Waiting {
  style: string | null
  at: number
  after: (() => void)[]
}

let node: Styled | null = null
let queue: Waiting[] = []
let timer: ReturnType<typeof setTimeout> | undefined
/** What runs once the step being drawn shows, null while none is. */
let drawing: (() => void)[] | null = null

function setStyle(target: Styled, style: string | null): void {
  if (style === null) target.removeAttribute('style')
  else target.setAttribute('style', style)
}

/** Shows the newest of the steps `ready` takes, dropping the ones it passed. */
function showUpTo(ready: (step: Waiting) => boolean): void {
  const shown = queue.filter(ready)
  const newest = shown.at(-1)
  if (!node || !newest) return
  queue = queue.filter((step) => !shown.includes(step))
  setStyle(node, newest.style)
  for (const run of newest.after) run()
}

/** Shows whatever step still waits, for an op that reads or writes the page as the board last drew it. */
export function showPending(): void {
  showUpTo(() => true)
}

function onPaint(time: number): void {
  const now = performance.timeOrigin + time
  showUpTo(({ at }) => at <= now)
  if (queue.length > 0) requestAnimationFrame(onPaint)
}

/**
 * Draws one step on `target` and answers what `draw` read with it drawn, then
 * holds it back until the paint `at` names, so the board can draw its outline
 * in that same one.
 */
export function drawTogether<T>(
  target: Styled,
  draw: () => T,
): { value: T; at: number } {
  if (node !== target) showPending()
  node = target
  const shown = target.getAttribute('style')
  const last = queue.at(-1)
  if (last) setStyle(target, last.style)
  const after: (() => void)[] = []
  drawing = after
  let value: T
  try {
    value = draw()
  } finally {
    drawing = null
  }
  const style = target.getAttribute('style')
  setStyle(target, shown)
  const at = performance.timeOrigin + performance.now() + LEAD_MS
  queue.push({ style, at, after })
  if (queue.length === 1) requestAnimationFrame(onPaint)
  clearTimeout(timer)
  timer = setTimeout(showPending, PAINT_WAIT_MS)
  return { value, at }
}

/** Runs `read` with the newest step drawn, and holds it back again after, so nothing paints between. */
export function withPending<T>(read: () => T): T {
  const last = queue.at(-1)
  if (!node || !last) return read()
  const target = node
  const shown = target.getAttribute('style')
  setStyle(target, last.style)
  try {
    return read()
  } finally {
    setStyle(target, shown)
  }
}

/** Runs `run` now, or once the step being drawn shows. */
export function whenShown(run: () => void): void {
  if (drawing) drawing.push(run)
  else run()
}
