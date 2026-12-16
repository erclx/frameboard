import type { FramePoint } from '@/shared/frame-bridge/messages'

import { cornerUnder, mirrorsIn, offsetsTo } from './mirrored'

/** Marks the new Text the hint draws in, on the live page alone. */
const HINT = 'data-frameboard-hint'

/** How faint the hint may draw in the text's own color, faintest first, the first that still reads being taken. */
const SOFT = [0.6, 0.7, 0.8, 0.9]

/** The contrast text needs against what is behind it. */
const READABLE = 4.5

type Rgba = readonly [red: number, green: number, blue: number, alpha: number]

let paint: CanvasRenderingContext2D | null = null

/** A computed color as the page paints it, whatever space it is stated in. */
function painted(color: string): Rgba {
  paint ??= new OffscreenCanvas(1, 1).getContext('2d', {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D | null
  if (!paint) return [0, 0, 0, 0]
  paint.clearRect(0, 0, 1, 1)
  paint.fillStyle = color
  paint.fillRect(0, 0, 1, 1)
  const [red = 0, green = 0, blue = 0, alpha = 0] = paint.getImageData(
    0,
    0,
    1,
    1,
  ).data
  return [red, green, blue, alpha / 255]
}

/** `over` at its own alpha on an opaque `under`. */
function blended(over: Rgba, under: Rgba): Rgba {
  const mix = (at: 0 | 1 | 2) => over[at] * over[3] + under[at] * (1 - over[3])
  return [mix(0), mix(1), mix(2), 1]
}

function luminance([red, green, blue]: Rgba): number {
  const linear = (value: number) => {
    const part = value / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

function contrast(one: Rgba, other: Rgba): number {
  const [light = 0, dark = 0] = [luminance(one), luminance(other)].toSorted(
    (a, b) => b - a,
  )
  return (light + 0.05) / (dark + 0.05)
}

/** The fill behind an element, null where a picture or a gradient is part of it and no one color stands for it. */
function fillBehind(element: Element): Rgba | null {
  const fills: Rgba[] = []
  for (let node: Element | null = element; node; node = node.parentElement) {
    const { backgroundColor, backgroundImage } = getComputedStyle(node)
    if (backgroundImage !== 'none') return null
    const fill = painted(backgroundColor)
    fills.push(fill)
    if (fill[3] === 1) break
  }
  return fills.reduceRight<Rgba>(
    (under, over) => blended(over, under),
    [255, 255, 255, 1],
  )
}

/** The hint's opacity, the text's own color in full where no softer one reads on its fill. */
function hintOpacity(element: Element): number {
  const behind = fillBehind(element)
  if (!behind) return 1
  const [red, green, blue, alpha] = painted(getComputedStyle(element).color)
  const reads = (opacity: number) =>
    contrast(blended([red, green, blue, alpha * opacity], behind), behind) >=
    READABLE
  return SOFT.find(reads) ?? 1
}

/** A hint held in a Text, which a page can draw but a file never holds. */
export interface TextHint {
  /** Shows the hint while the Text holds no letter, and takes it away on the first. */
  follow: () => void
  end: () => void
}

/**
 * Draws "Type something" in a Text holding no letter, in its own font, size,
 * and alignment. It takes no room, growing the Text the way its first letters
 * will while nothing beside it moves.
 */
export function hintIn(element: HTMLElement): TextHint {
  const sheet = new CSSStyleSheet()
  let shown = false

  const start = () => {
    const mirrored = mirrorsIn(element.parentElement)
    const corner = () => cornerUnder(element.getBoundingClientRect(), mirrored)
    const before = {
      corner: corner(),
      drawn: element.getBoundingClientRect().width,
      width: parseFloat(getComputedStyle(element).width) || 0,
    }
    const opacity = hintOpacity(element)
    // A frame's own rule may draw something before every paragraph.
    const hint = `[${HINT}]::before { all: unset !important; content: 'Type something' !important; white-space: nowrap !important; opacity: ${opacity} !important; }`
    sheet.replaceSync(hint)
    element.setAttribute(HINT, '')
    const grown = element.getBoundingClientRect().width - before.drawn
    if (grown <= 0) return
    // The share of that growth its container puts ahead of it, all past it at the start, half where it centers.
    const shift: FramePoint = offsetsTo(before.corner, corner(), mirrored)
    const ahead = Math.min(1, Math.max(0, shift.x / grown))
    const { width, marginLeft, marginRight } = getComputedStyle(element)
    const room = parseFloat(width) - before.width
    const held = (margin: string, share: number) =>
      (parseFloat(margin) || 0) - room * share
    sheet.replaceSync(
      `${hint} [${HINT}] { margin-left: ${held(marginLeft, ahead)}px !important; margin-right: ${held(marginRight, 1 - ahead)}px !important; }`,
    )
  }
  const stop = () => {
    element.removeAttribute(HINT)
    sheet.replaceSync('')
  }

  const follow = () => {
    // Read from the text, since an emptied Text keeps a `<br>` that `:empty` would count.
    const blank = (element.textContent ?? '').trim() === ''
    if (blank === shown) return
    // That break would also hold the caret past the hint, where it reads as typed words.
    if (element.textContent === '') element.replaceChildren()
    shown = blank
    if (blank) start()
    else stop()
  }
  // A face landing late draws the hint at another width than its margins gave back.
  const refit = () => {
    if (!shown) return
    stop()
    start()
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  document.fonts.addEventListener('loadingdone', refit)
  follow()
  return {
    follow,
    end: () => {
      document.fonts.removeEventListener('loadingdone', refit)
      shown = false
      stop()
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (held) => held !== sheet,
      )
    },
  }
}
