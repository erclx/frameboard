import { z } from 'zod'

import type { StepAttributes } from '@/shared/present-steps'

import type { FramePoint } from './messages'

// What the frame reads off its live elements and the board draws or edits
// from, each shape beside the schema the board parses a reply against.

/** How a container lays out what it holds, as the Layout section names it. */
export type Flow = 'block' | 'vertical' | 'horizontal' | 'grid'

/** What the Layout section reads off the element and its parent, as the browser computed them. */
export interface LiveLayout {
  flow: Flow
  /** Whether it flows inline, as `inline-flex` or `inline-grid`, which a flow pick keeps. */
  inline: boolean
  /** The computed `flex-direction`, `flex-wrap`, `justify-content`, and `align-items`. */
  direction: string
  wrap: string
  justify: string
  alignItems: string
  /** Whether its own `style` sets `justify-content`, which turning Auto gap off drops. */
  ownJustify: boolean
  /** In px, 0 for `normal`. */
  rowGap: number
  columnGap: number
  padding: { top: number; right: number; bottom: number; left: number }
  /** The parent's flow, which decides whether Fill is offered. */
  parent: Flow
  /** The parent's computed `align-items`, which decides how a child hugs across it. */
  parentAlignItems: string
  /** The rendered box in px, before any rotation. */
  width: number
  height: number
}

/**
 * Where the element sits, its offsets counted from the box a placement would
 * anchor it to, being any parent but `body`, else the nearest positioned
 * ancestor, else the frame.
 */
export interface Placement {
  /** Whether it is out of the flow, as `position: absolute` or `fixed`. */
  free: boolean
  /** The `left` and `top` that hold it where it renders, in px. */
  left: number
  top: number
  /** The width and height it renders at, null where `auto` resolves to no length, as on an inline box. */
  width: number | null
  height: number | null
  /** Its own `width` and `height` as its style attribute states them, empty when unset. */
  inline: { width: string; height: string }
  /** The `left` a box shrunk to its words would take, for text alone in the flow, else null. */
  wordsLeft: number | null
  /** How many lines text alone renders on, null for anything else. */
  lines: number | null
  /** The parent's CSS width and height while the element sits in its flow, each null where taking the element out leaves that axis alone. */
  parentHeld: { width: number | null; height: number | null }
  /** False where something holding it is hidden, so it would show nowhere to read a place from, absent from a page whose bridge is older. */
  placeable?: boolean
}

/**
 * What the Rotation row reads off the element, and the own `transform` the 3D
 * section writes, which the Rotation row never does.
 */
export interface Rotation {
  /** The `rotate` property in degrees, clockwise, null for a 3D rotation the field cannot show. */
  degrees: number | null
  /** The `scale` property's x and y, null for a 3D scale. */
  scale: { x: number; y: number } | null
  /**
   * For each the element's own `style` sets, the value a rule gives under it,
   * so a write landing there drops the element's declaration rather than
   * restating the rule. Absent where the style sets none.
   */
  own: {
    rotate?: number | null
    scale?: { x: number; y: number } | null
  }
  /** Whether the computed `transform` moves the element, which a `rotate` composed before it would swing around. */
  translated: boolean
  transform: {
    /** As the element's own `style` states it, empty where it sets none. */
    own: string
    /** Whether a rule gives it a transform, which an own one would override. */
    ruled: boolean
    /**
     * Whether a transform would make it the containing block of an absolute
     * or fixed descendant anchored above it today, which would then move.
     */
    reanchors: boolean
  }
}

/** What the inspector reads off the live element, as the browser computed it. */
export interface LiveElement {
  /** From 0 to 1. */
  opacity: number
  /** The top-left corner's radius in px. */
  radius: number
  /** The computed stack, which names the families and never the token behind them. */
  fontFamily: string
  fontSize: number
  fontWeight: number
  /** In px, null for `normal`, whose height the font decides. */
  lineHeight: number | null
  /** In px, 0 for `normal`. */
  letterSpacing: number
  textAlign: string
  /** The computed `text-decoration-line`, such as `none` or `underline`. */
  textDecorationLine: string
  /** The computed `text-transform`, such as `none` or `uppercase`. */
  textTransform: string
  /** The computed `text-wrap-style`, `auto` unless balanced or pretty. */
  textWrapStyle: string
  /** Whether it clips to one line with an ellipsis, which takes three declarations together. */
  truncated: boolean
  /** The computed `display`, where `inline` is a box nothing clips. */
  display: string
  /** The computed text color, which a `currentcolor` paint shows. */
  color: string
  /** Whether any side draws a border. */
  bordered: boolean
  /** The border width in px, null where the sides differ. */
  borderWidth: number | null
  /** Whether a text node of the element's own shows text, leaving out text held in a child. */
  holdsText: boolean
  /** Whether it holds text and no element, so its text is edited as a whole. */
  textOnly: boolean
  text: string
  /** Whether it still draws or holds a place with no text in it, as a filled button does, absent from a page whose bridge is older. */
  ownBox?: boolean
  /** Whether its computed `white-space` shows a newline in its text as a line. */
  keepsBreaks: boolean
  rotation: Rotation
  placement: Placement
  layout: LiveLayout
  /** Which paints the element's own `style` attribute sets, which a remove drops rather than overrides. */
  inline: {
    color: boolean
    backgroundColor: boolean
    /** Whether the `background` shorthand states it, which a remove has to drop whole. */
    background: boolean
    border: boolean
  }
  /** The step attributes present mode reads, as the file writes them. */
  step: StepAttributes
  /** The classes the file gives it, which a frame's script may have changed since, absent from a page whose bridge is older. */
  classes?: string[]
}

/** An element's size in its frame's CSS pixels. */
export interface ElementSize {
  width: number
  height: number
}

/**
 * What a corner drag writes on an element: width and height on a `box` or
 * `media`, width alone on `text`, whose height follows its words, and on a
 * `container` each side the drag changed, set Fixed as the Size row sets it.
 */
export type ResizeKind = 'box' | 'text' | 'media' | 'container'

/** What a container's corner drag reads at the press to write Fixed the way the Size row does. */
export interface ContainerSizing {
  /** Its flow and its parent's, holding the size it draws at, which a side the drag leaves keeps. */
  layout: LiveLayout
  /** Whether it grows along its flex parent's main axis, being Fill there, which Fixed takes off. */
  fills: boolean
}

/** What a live element's corner drag acts from. */
export interface ResizeRead {
  kind: ResizeKind
  /** The size media decodes to, null on anything else and until it decodes. */
  natural: ElementSize | null
  /** Whether a `text` element states no height, so its height follows its words. */
  hugsHeight: boolean
  /**
   * What the drawn box holds beyond a written size, being the padding and
   * border of a `content-box` element. The drag sizes the outline, a border
   * box, so a write takes this off rather than jump by it.
   */
  inset: ElementSize
  /** On a `container`, what its Fixed write reads, null on any other kind. */
  sizing: ContainerSizing | null
}

/** The axes a flip mirrors, on one element or over several counted together. */
export interface Mirrored {
  x: boolean
  y: boolean
}

/** A placed element's `left` and `top` in its frame's CSS pixels. */
export interface Offsets {
  left: number
  top: number
  /** The axes the element's parent draws mirrored, where its offsets count the other way, absent for none. */
  mirrored?: Mirrored
}

/** A box in a frame's viewport, rounded to whole pixels as the overlay draws it. */
export interface MeasuredBox {
  x: number
  y: number
  width: number
  height: number
}

/** How a drag carries an element of no flex or grid: `free` under the pointer, or `text` nowhere, being part of a run of words. */
export type CarriedAs = 'free' | 'text'

/**
 * Where an element carried out of the flow stands, its `left` and `top` as
 * points of the frame's viewport, so any container's origin takes them.
 */
export interface LiftedBox {
  hash: string
  /** The index of the element holding it in the file. */
  parent: number
  x: number
  y: number
  /** The point its offsets count to in a container that mirrors it, past its far sides. */
  far: FramePoint
  /** The size it rendered at in the flow, left out where its words size it. */
  width?: number
  height?: number
  /** For text alone, how it keeps its lines. */
  line?: 'nowrap' | 'wrap'
}

/** One measured element, as the overlay draws it and a press reads it. */
export interface MemberMeasure {
  index: number
  box: MeasuredBox
  /** How it takes a corner resize, null for one that takes none. */
  read: ResizeRead | null
  /** True when a `rotate` renders on it, so a canvas turn may write one. */
  turns?: boolean
  /** The offsets it holds as a free element, null for one in the flow. */
  placed: Offsets | null
  /** Whether another measured element holds it, so a group drag leaves it to that one. */
  nested: boolean
  /** How a drag carries it, absent for one that moves among its siblings or is placed already. */
  carriedAs?: CarriedAs
  /** The margins its frame's window computed, 0 where it reads none. */
  margin: { top: number; right: number; bottom: number; left: number }
  /** True when a lock on it or an element holding it keeps canvas presses off it. */
  locked?: boolean
  /** True when the page gives it no box, as `display: none` does, unlike a wrapper whose box is 0 by 0. */
  unboxed?: boolean
}

/** One element's measure, with the hash of the bytes it was read from. */
export interface ShownMeasure {
  hash: string
  measure: MemberMeasure
  /** The first paint at or past this shows it, on its page's own clock, absent for one shown already. */
  at?: number
}

/** An element past its frame's viewport, by file index, with the offsets a press on its ghost drags. */
export interface Overflowing {
  index: number
  /** In the frame's own pixels, from the viewport's top left. */
  box: MeasuredBox
  placed: Offsets | null
  /** True when a lock keeps a press off its ghost, while its picture still paints. */
  locked?: boolean
}

/** A frame's elements past its viewport, read at the bytes the frame shows. */
export interface FrameOverflow {
  hash: string
  ghosts: Overflowing[]
}

/** The corner a note pin sits at, an element's right edge and top in its frame's viewport. */
export interface PinCorner {
  index: number
  right: number
  top: number
}

/** A computed `display` and `flex-direction` as one flow. */
export function flowOf(display: string, direction: string): Flow {
  if (display === 'grid' || display === 'inline-grid') return 'grid'
  if (display !== 'flex' && display !== 'inline-flex') return 'block'
  return direction.startsWith('column') ? 'vertical' : 'horizontal'
}

const TO_DEGREES: Record<string, number> = {
  deg: 1,
  grad: 0.9,
  rad: 180 / Math.PI,
  turn: 360,
}

/** A computed `rotate` in degrees, 0 for `none`, null for one about another axis. */
export function degreesOf(rotate: string): number | null {
  if (rotate === 'none' || rotate === '') return 0
  const angle = /^(-?[\d.]+(?:e[+-]?\d+)?)(deg|grad|rad|turn)$/.exec(rotate)
  const unit = angle?.[2] ? TO_DEGREES[angle[2]] : undefined
  if (!angle || unit === undefined) return null
  return Math.round(Number(angle[1]) * unit * 100) / 100
}

/** A computed `scale` as its x and y, 1 and 1 for `none`, null for a 3D scale. */
export function scaleOf(scale: string): { x: number; y: number } | null {
  if (scale === 'none' || scale === '') return { x: 1, y: 1 }
  const factors = scale
    .split(/\s+/)
    .map((factor) =>
      factor.endsWith('%') ? parseFloat(factor) / 100 : Number(factor),
    )
  const [x, y = x, z = 1] = factors
  if (x === undefined || y === undefined || factors.some(Number.isNaN)) {
    return null
  }
  return factors.length > 3 || z !== 1 ? null : { x, y }
}

/**
 * The axes an element's own `scale` and `transform` mirror what it holds on,
 * computed or as a file states them. A half turn mirrors neither, since what
 * it holds still reads once the page is turned.
 */
export function mirrorsOf(scale: string, transform: string): Mirrored {
  const { x, y } = scaleOf(scale.trim()) ?? { x: 1, y: 1 }
  let mirrored: Mirrored = { x: x < 0, y: y < 0 }
  for (const [, name = '', list = ''] of transform.matchAll(
    /([a-z0-9]+)\(([^)]*)\)/gi,
  )) {
    mirrored = mirroredThrough(
      mirrored,
      mirrorsOfFunction(
        name.toLowerCase(),
        list.split(/[\s,]+/).map(parseFloat),
      ),
    )
  }
  return mirrored
}

/** The axes one transform function mirrors. */
function mirrorsOfFunction(name: string, values: readonly number[]): Mirrored {
  const [first = 1, second = first] = values
  if (name === 'scalex') return { x: first < 0, y: false }
  if (name === 'scaley') return { x: false, y: first < 0 }
  if (name === 'scale' || name === 'scale3d') {
    return { x: first < 0, y: second < 0 }
  }
  if (name !== 'matrix' && name !== 'matrix3d') return { x: false, y: false }
  const [a = 1, b = 0] = values
  const [c = 0, d = 1] = values.slice(name === 'matrix' ? 2 : 4)
  if (a * d - b * c >= 0) return { x: false, y: false }
  return a < 0 ? { x: true, y: false } : { x: false, y: true }
}

/** The axes drawn mirrored through one flip inside another, two on one axis canceling out. */
export function mirroredThrough(outer: Mirrored, inner: Mirrored): Mirrored {
  return { x: outer.x !== inner.x, y: outer.y !== inner.y }
}

/** Whether a computed `transform` matrix moves the element, reading any other value as one that may. */
export function translates(transform: string): boolean {
  if (transform === 'none' || transform === '') return false
  const matrix = /^matrix(3d)?\(([^)]*)\)$/.exec(transform)
  if (!matrix?.[2]) return true
  const values = matrix[2].split(',').map(Number)
  const offsets = matrix[1] ? values.slice(12, 15) : values.slice(4, 6)
  return offsets.some((offset) => offset !== 0)
}

const finite = z.number().finite()

const index = z.number().int().nonnegative()

const flowSchema = z.enum(['block', 'vertical', 'horizontal', 'grid'])

const sidesSchema = z.object({
  top: finite,
  right: finite,
  bottom: finite,
  left: finite,
})

export const liveLayoutSchema: z.ZodType<LiveLayout> = z.object({
  flow: flowSchema,
  inline: z.boolean(),
  direction: z.string(),
  wrap: z.string(),
  justify: z.string(),
  alignItems: z.string(),
  ownJustify: z.boolean(),
  rowGap: finite,
  columnGap: finite,
  padding: sidesSchema,
  parent: flowSchema,
  parentAlignItems: z.string(),
  width: finite,
  height: finite,
})

const sizeSchema = z.object({ width: finite, height: finite })

const resizeReadSchema: z.ZodType<ResizeRead> = z.object({
  kind: z.enum(['box', 'text', 'media', 'container']),
  natural: sizeSchema.nullable(),
  hugsHeight: z.boolean(),
  inset: sizeSchema,
  sizing: z.object({ layout: liveLayoutSchema, fills: z.boolean() }).nullable(),
})

export const mirroredSchema: z.ZodType<Mirrored> = z.object({
  x: z.boolean(),
  y: z.boolean(),
})

const offsetsSchema = z.object({
  left: finite,
  top: finite,
  mirrored: mirroredSchema.optional(),
})

const measuredBoxSchema = z.object({
  x: finite,
  y: finite,
  width: finite,
  height: finite,
})

const memberMeasureSchema: z.ZodType<MemberMeasure> = z.object({
  index,
  box: measuredBoxSchema,
  read: resizeReadSchema.nullable(),
  turns: z.boolean().optional(),
  placed: offsetsSchema.nullable(),
  nested: z.boolean(),
  carriedAs: z.enum(['free', 'text']).optional(),
  margin: sidesSchema,
  locked: z.boolean().optional(),
  unboxed: z.boolean().optional(),
})

export const liftedBoxSchema: z.ZodType<LiftedBox | null> = z
  .object({
    hash: z.string(),
    parent: index,
    x: finite,
    y: finite,
    far: z.object({ x: finite, y: finite }),
    width: finite.optional(),
    height: finite.optional(),
    line: z.enum(['nowrap', 'wrap']).optional(),
  })
  .nullable()

export const memberMeasuresSchema: z.ZodType<MemberMeasure[] | null> = z
  .array(memberMeasureSchema)
  .nullable()

export const shownMeasureSchema: z.ZodType<ShownMeasure | null> = z
  .object({
    hash: z.string(),
    measure: memberMeasureSchema,
    at: finite.optional(),
  })
  .nullable()

export const frameOverflowSchema: z.ZodType<FrameOverflow | null> = z
  .object({
    hash: z.string(),
    ghosts: z.array(
      z.object({
        index,
        box: measuredBoxSchema,
        placed: offsetsSchema.nullable(),
        locked: z.boolean().optional(),
      }),
    ),
  })
  .nullable()

export const pinCornersSchema: z.ZodType<PinCorner[]> = z.array(
  z.object({ index, right: finite, top: finite }),
)

const xySchema = z.object({ x: finite, y: finite })

const liveElementSchema: z.ZodType<LiveElement> = z.object({
  opacity: finite,
  radius: finite,
  fontFamily: z.string(),
  fontSize: finite,
  fontWeight: finite,
  lineHeight: finite.nullable(),
  letterSpacing: finite,
  textAlign: z.string(),
  textDecorationLine: z.string(),
  textTransform: z.string(),
  textWrapStyle: z.string(),
  truncated: z.boolean(),
  display: z.string(),
  color: z.string(),
  bordered: z.boolean(),
  borderWidth: finite.nullable(),
  holdsText: z.boolean(),
  textOnly: z.boolean(),
  text: z.string(),
  ownBox: z.boolean().optional(),
  keepsBreaks: z.boolean(),
  rotation: z.object({
    degrees: finite.nullable(),
    scale: xySchema.nullable(),
    own: z.object({
      rotate: finite.nullable().optional(),
      scale: xySchema.nullable().optional(),
    }),
    translated: z.boolean(),
    transform: z.object({
      own: z.string(),
      ruled: z.boolean(),
      reanchors: z.boolean(),
    }),
  }),
  placement: z.object({
    free: z.boolean(),
    left: finite,
    top: finite,
    width: finite.nullable(),
    height: finite.nullable(),
    inline: z.object({ width: z.string(), height: z.string() }),
    wordsLeft: finite.nullable(),
    lines: z.int().min(0).nullable(),
    parentHeld: z.object({
      width: finite.nullable(),
      height: finite.nullable(),
    }),
    placeable: z.boolean().optional(),
  }),
  layout: liveLayoutSchema,
  inline: z.object({
    color: z.boolean(),
    backgroundColor: z.boolean(),
    background: z.boolean(),
    border: z.boolean(),
  }),
  step: z.object({
    step: z.string().nullable(),
    effect: z.string().nullable(),
    start: z.string().nullable(),
    // Absent from a page whose bridge is older than a step's own time.
    duration: z.string().nullable().optional(),
    delay: z.string().nullable().optional(),
    play: z.string().nullable().optional(),
  }),
  classes: z.array(z.string()).optional(),
})

export const liveElementsSchema: z.ZodType<LiveElement[] | null> = z
  .array(liveElementSchema)
  .nullable()

export const liveBodySchema: z.ZodType<{ index: number; hash: string } | null> =
  z.object({ index, hash: z.string() }).nullable()
