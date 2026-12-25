import type { Browser } from 'playwright-core'

import { MAX_COMPOSITE_SIDE } from '@/shared/capture-limits'
import { FrameboardError } from '@/shared/errors'
import { FACES, faceSheetUrl, faceStack } from '@/shared/faces'
import { drawnExtent } from '@/shared/frame-widths'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'
import { SECTION_COLORS, SECTION_TINT, TONE_WORD } from '@/shared/sections'
import { oppositeTheme, type Theme } from '@/shared/theme'

import {
  type CapturedImage,
  COMPOSITE_MARGIN,
  compositeImagePath,
  type CompositePage,
  renderComposite,
  type Rendered,
  renderTiles,
  writeImages,
} from './images'
import type { WarmBrowser } from './warm-browser'

/** A section to draw, with the frames it holds that are not hidden, bottom to top. */
export interface ShownSection {
  page: CompositePage
  section: Pick<SectionRecord, 'name' | 'box' | 'tone'>
  frames: readonly FrameRecord[]
}

/** The board's strip, 26 px high with 12 px text, drawn at that size on a section up to this wide. */
const STRIP = { height: 26, font: 12, pad: 12, gap: 8, radius: 10, per: 1280 }

const NO_FLIPS: ReadonlySet<string> = new Set()

/** How far the strip grows past the board's size, since a wide image is read scaled down. */
function stripScale(section: ShownSection['section']): number {
  return Math.max(1, section.box.width / STRIP.per)
}

/**
 * The image's size, the shift from the board onto it, and the name strip on
 * the plate's top edge, holding every part a frame draws past the plate.
 * Refuses `capture-too-large` past Chromium's screenshot limit.
 */
export function sectionBounds(
  { page, section, frames }: ShownSection,
  scale = 1,
): {
  width: number
  height: number
  dx: number
  dy: number
  strip: SectionRecord['box']
} {
  const plate = section.box
  const stripHeight = Math.round(STRIP.height * stripScale(section))
  const strip = {
    x: plate.x,
    y: plate.y - stripHeight,
    width: plate.width,
    height: stripHeight,
  }
  const parts = [
    plate,
    strip,
    ...frames.map((frame) => drawnExtent(frame.box, frame.widths, frame)),
  ]
  const left = Math.floor(Math.min(...parts.map(({ x }) => x)))
  const top = Math.floor(Math.min(...parts.map(({ y }) => y)))
  const right = Math.ceil(Math.max(...parts.map(({ x, width }) => x + width)))
  const bottom = Math.ceil(
    Math.max(...parts.map(({ y, height }) => y + height)),
  )
  const width = right - left + 2 * COMPOSITE_MARGIN
  const height = bottom - top + 2 * COMPOSITE_MARGIN
  if (Math.max(width, height) * scale > MAX_COMPOSITE_SIDE) {
    const at = scale === 1 ? '' : ` at ${scale}x`
    throw new FrameboardError(
      'capture-too-large',
      `An image of ${section.name} on ${page.ref}${at} would be ${width * scale} by ${height * scale} px, past the ${MAX_COMPOSITE_SIDE} px a browser screenshot holds. Take its frames one by one instead.`,
      {
        ref: page.ref,
        section: section.name,
        width,
        height,
        scale,
        max: MAX_COMPOSITE_SIDE,
      },
    )
  }
  return {
    width,
    height,
    dx: COMPOSITE_MARGIN - left,
    dy: COMPOSITE_MARGIN - top,
    strip,
  }
}

/** The scale a copy renders at, 2x as a copied frame does, or 1x for a section 2x cannot hold. */
export function copyScale(shown: ShownSection): 1 | 2 {
  const { width, height } = sectionBounds(shown)
  return Math.max(width, height) * 2 > MAX_COMPOSITE_SIDE ? 1 : 2
}

/** Where a section's image in one theme lands under `out`, beside its page's composite. */
export function sectionImagePath(
  out: string,
  page: CompositePage,
  section: Pick<SectionRecord, 'name'>,
  theme: Theme,
  scale = 1,
): string {
  const name = `${page.name}.section-${section.name}`
  return compositeImagePath(out, { ...page, name }, theme, scale)
}

/**
 * One section as one image, its frames on its plate under its name, each frame
 * in `theme` but for a `flipped` one, and every drawn control hidden.
 */
async function renderSection(
  browser: Browser,
  {
    baseUrl,
    shown,
    theme,
    flipped = NO_FLIPS,
    scale,
    lifeMs,
  }: {
    baseUrl: string
    shown: ShownSection
    theme: Theme
    /** The refs of the frames shown in the opposite theme. */
    flipped?: ReadonlySet<string>
    scale: number
    lifeMs?: number
  },
): Promise<Pick<Rendered, 'bytes' | 'width' | 'height' | 'videos' | 'models'>> {
  const bounds = sectionBounds(shown, scale)
  const { tiles, unloaded } = await renderTiles(browser, {
    baseUrl,
    frames: shown.frames,
    bounds,
    themeOf: (ref) => (flipped.has(ref) ? oppositeTheme(theme) : theme),
    scale,
    isExport: true,
    lifeMs,
  })
  const bytes = await renderComposite(
    browser,
    bounds,
    theme,
    [
      plateHtml(shown, bounds, theme),
      ...tiles,
      stripHtml(shown, bounds, theme),
    ],
    scale,
    `${baseUrl}${faceSheetUrl(FACES[0])}`,
  )
  return { bytes, width: bounds.width, height: bounds.height, ...unloaded }
}

type Bounds = ReturnType<typeof sectionBounds>

/** The canvas color over the whole image, and the section's plate on it. */
function plateHtml(
  { section }: ShownSection,
  bounds: Bounds,
  theme: Theme,
): string {
  const { background, foreground } = SECTION_COLORS[theme]
  const radius = STRIP.radius * stripScale(section)
  return (
    `<div style="position:absolute;inset:0;background:${background}"></div>` +
    `<div style="${placed(section.box, bounds)};border-radius:0 0 ${radius}px ${radius}px;background:${tint(foreground, SECTION_TINT.plate)}"></div>`
  )
}

/** The name on the plate's top edge, inside its tone's ribbon or outlined on the plate's own color. */
function stripHtml(
  { section }: ShownSection,
  bounds: Bounds,
  theme: Theme,
): string {
  const { name, tone } = section
  const { background, foreground, mutedForeground, ...picked } =
    SECTION_COLORS[theme]
  const by = stripScale(section)
  const fill =
    tone === 'picked'
      ? picked.primaryFill
      : tint(foreground, SECTION_TINT[tone ?? 'plate'])
  const color =
    tone === 'picked'
      ? picked.primaryForeground
      : tone === 'muted'
        ? mutedForeground
        : foreground
  const outline = tone
    ? ''
    : `;box-shadow:inset 0 0 0 ${by}px ${tint(foreground, SECTION_TINT.outline)}`
  const radius = STRIP.radius * by
  const word = tone
    ? `<span style="font-weight:${tone === 'muted' ? 500 : 600}">${TONE_WORD[tone]}</span>`
    : ''
  return (
    // Opaque under its tint, since a frame reaching past the edge lies beneath.
    `<div style="${placed(bounds.strip, bounds)};box-sizing:border-box;display:flex;align-items:center;gap:${STRIP.gap * by}px;padding:0 ${STRIP.pad * by}px;overflow:hidden;border-radius:${radius}px ${radius}px 0 0;background:linear-gradient(${fill},${fill}),${background}${outline};color:${color};font:${tone ? 400 : 500} ${STRIP.font * by}px/1.5 ${faceStack(FACES[0])};white-space:nowrap">` +
    word +
    `<span style="overflow:hidden;text-overflow:ellipsis">${escapeText(name)}</span></div>`
  )
}

function placed(
  box: SectionRecord['box'],
  { dx, dy }: Pick<Bounds, 'dx' | 'dy'>,
): string {
  return `position:absolute;left:${box.x + dx}px;top:${box.y + dy}px;width:${box.width}px;height:${box.height}px`
}

function tint(color: string, percent: number): string {
  return `color-mix(in srgb,${color} ${percent}%,transparent)`
}

// A hand-written layout can name a section anything, markup included.
function escapeText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
}

/** Captures one section once per theme, rendering every image before writing any. */
export async function captureSectionImages(
  browser: Browser,
  {
    baseUrl,
    shown,
    themes,
    out,
    scale = 1,
  }: {
    baseUrl: string
    shown: ShownSection
    themes: readonly Theme[]
    out: string
    scale?: number
  },
): Promise<CapturedImage[]> {
  const { page, section } = shown
  const rendered: Rendered[] = []
  for (const theme of themes) {
    const image = await renderSection(browser, { baseUrl, shown, theme, scale })
    rendered.push({
      ref: page.ref,
      section: section.name,
      theme,
      path: sectionImagePath(out, page, section, theme, scale),
      scale,
      ...image,
    })
  }
  return writeImages(rendered)
}

/** Renders a section to PNG bytes at its copy scale, with the frames in `flipped` in the other theme. */
export type RenderSection = (
  shown: ShownSection,
  theme: Theme,
  flipped: ReadonlySet<string>,
) => Promise<Buffer>

/**
 * Renders sections on a server's warm browser one at a time. The queue is its
 * own, so copying one frame never waits behind a section of many.
 */
export function createWarmSectionRenderer({
  baseUrl,
  browser: warm,
  lifeMs,
}: {
  /** Read per render, since the server's port is known only once listening. */
  baseUrl: () => string
  browser: WarmBrowser
  /** How long each frame's page may stay open, as `openFrame` takes it. */
  lifeMs?: number
}): RenderSection {
  let queue: Promise<unknown> = Promise.resolve()

  return (shown, theme, flipped) => {
    const run = queue.then(async () => {
      const scale = copyScale(shown)
      const { bytes } = await warm.use((browser) =>
        renderSection(browser, {
          baseUrl: baseUrl(),
          shown,
          theme,
          flipped,
          scale,
          lifeMs,
        }),
      )
      return bytes
    })
    queue = run.catch(() => {})
    return run
  }
}
