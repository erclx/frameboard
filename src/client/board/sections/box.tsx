import { ExternalLink, Moon, Sun } from 'lucide-react'

import { severityOf } from '@/client/board/findings/level'
import { FindingsCount } from '@/client/board/findings/mark'
import { sectionsOn, useSelection } from '@/client/board/selection'
import { cn } from '@/client/lib/cn'
import { frameAloneUrl, useFrameOrigin } from '@/client/live/frame-url'
import { flipFrame, useFrameTheme } from '@/client/theme/store'
import type { SectionTone } from '@/shared/records/board'
import type { Finding } from '@/shared/records/check'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'
import { TONE_WORD } from '@/shared/sections'

import { boundsOf } from '../geometry/box'
import { place } from '../geometry/draw'
import { CHIP, SECTION_MARKS_Z, SECTION_STRIP_Z } from '../geometry/overlay'
import { usePendingSections } from '../geometry/write'
import { SECTION_CORNERS, type SectionCorner } from './corners'
import { useFolded } from './folds'

const CORNER_PLACE: Record<SectionCorner, string> = {
  nw: 'top-0 left-0',
  ne: 'top-0 right-0',
  sw: 'bottom-0 left-0',
  se: 'right-0 bottom-0',
}

// Each fill mixes into the canvas color, so the strip hides the frame under it.
// The picked name keeps the full text color, since a faded one falls under
// 4.5:1 on the blue, and the tone word stands apart by weight alone.
const STRIP: Record<SectionTone | 'none', string> = {
  picked: 'bg-primary-fill font-semibold text-primary-foreground',
  current:
    'bg-[color-mix(in_srgb,var(--foreground)_12%,var(--background))] font-semibold text-foreground',
  muted:
    'bg-[color-mix(in_srgb,var(--foreground)_6%,var(--background))] font-medium text-muted-foreground',
  none: 'bg-[color-mix(in_srgb,var(--foreground)_5%,var(--background))] font-medium text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_22%,transparent)]',
}

/**
 * Each section's plate under every frame and its name strip over them, the one
 * handle the gestures find by `data-section-label`, so a press on the plate
 * reaches bare canvas.
 */
export function SectionBoxes({
  page,
  sections: stored,
  frames,
  findings,
}: {
  page: string
  sections: readonly SectionRecord[]
  /** The page's shown frames, read for the name of each label a strip carries. */
  frames: readonly Pick<FrameRecord, 'ref' | 'name'>[]
  findings?: Readonly<Record<string, readonly Finding[]>>
}) {
  const sections = usePendingSections(page, stored)
  const selected = useSelection((state) => sectionsOn(state, page))
  const chosen = sections.filter(({ name }) => selected.includes(name))
  return (
    <>
      {sections.map((section) => (
        <SectionBox
          key={section.name}
          section={section}
          selected={
            !chosen.includes(section)
              ? null
              : chosen.length > 1
                ? 'among several'
                : 'alone'
          }
          frames={frames}
          findings={findings}
        />
      ))}
      <SectionGroup sections={chosen} />
    </>
  )
}

/**
 * The line around several selected sections with their corners and count, as
 * several frames draw. A drag places it by `data-section-group`.
 */
function SectionGroup({ sections }: { sections: readonly SectionRecord[] }) {
  const bounds = boundsOf(sections.map(({ box }) => box))
  if (!bounds || sections.length < 2) return null
  return (
    <div
      data-section-group
      // Under 2 px the dots blur into a faint line once zoomed out, and the inset keeps them on the plates' own outlines.
      className="pointer-events-none absolute outline-dotted outline-primary [outline-offset:calc(-0.5px/var(--zoom,1))] [outline-width:calc(2px/var(--zoom,1))]"
      style={{ ...place(bounds), zIndex: SECTION_MARKS_Z }}
    >
      <Corners />
      <span className={CHIP}>{sections.length} sections</span>
    </div>
  )
}

/** The corner marks a press resizes from, by `data-section-corner`. */
function Corners() {
  return SECTION_CORNERS.map((corner) => (
    <div
      key={corner}
      data-section-corner={corner}
      className={cn(
        'absolute size-[7px] border-[1.5px] border-primary bg-background [transform:translate(var(--hx),var(--hy))_scale(calc(1/var(--zoom,1)))]',
        CORNER_PLACE[corner],
        corner.startsWith('n') ? '[--hy:-50%]' : '[--hy:50%]',
        corner.endsWith('w') ? '[--hx:-50%]' : '[--hx:50%]',
      )}
    />
  ))
}

/** A frame label folded into a strip, with its findings. */
interface Folded {
  ref: string
  name: string
  findings: readonly Finding[]
}

function SectionBox({
  section,
  selected,
  frames,
  findings,
}: {
  section: SectionRecord
  /** Several leave their corners to the line around them all. */
  selected: 'alone' | 'among several' | null
  frames: readonly Pick<FrameRecord, 'ref' | 'name'>[]
  findings?: Readonly<Record<string, readonly Finding[]>>
}) {
  const refs = useFolded(section.name)
  const folded = refs.flatMap((ref): Folded[] => {
    const frame = frames.find((shown) => shown.ref === ref)
    return frame
      ? [{ ref, name: frame.name, findings: findings?.[ref] ?? [] }]
      : []
  })
  const { x, y, width, height } = section.box
  return (
    <div
      data-section={section.name}
      data-selected={selected ? '' : undefined}
      // Its square top edge meets the strip's square foot.
      className="pointer-events-none absolute rounded-b-[calc(10px/var(--zoom,1))] bg-foreground/5"
      style={{ left: x, top: y, width, height }}
    >
      <Strip
        name={section.name}
        tone={section.tone}
        width={width}
        folded={folded}
      />
      {selected ? (
        // Over the strip, which would cover the outline's top edge.
        <div
          data-section-marks
          className="absolute inset-0 rounded-b-[inherit] outline-solid outline-primary [outline-width:calc(1.5px/var(--zoom,1))]"
          style={{ zIndex: SECTION_MARKS_Z }}
        >
          {selected === 'alone' ? <Corners /> : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * A section's name on top of its edge, outside the box, so nothing the box
 * holds meets it at any zoom. It holds its screen size, opens with the tone's
 * word where there is one, and the whole strip is the handle.
 */
function Strip({
  name,
  tone,
  width,
  folded,
}: {
  name: string
  tone: SectionTone | null
  width: number
  /** The frame labels that would cross the edge at this zoom, carried here instead. */
  folded: readonly Folded[]
}) {
  const alone = folded.length === 1 ? folded[0] : undefined
  const all = folded.flatMap((frame) => frame.findings)
  const drawn = `${width}px * var(--zoom, 1)`
  return (
    <div
      data-section-label={name}
      data-section-tone={tone ?? undefined}
      className={cn(
        '@container absolute bottom-full left-0 flex h-[26px] origin-bottom-left items-center overflow-hidden rounded-t-[10px] text-body whitespace-nowrap [transform:scale(calc(1/var(--zoom,1)))]',
        STRIP[tone ?? 'none'],
      )}
      style={{
        // No wider than the section, so strips side by side never meet.
        width: `calc(${drawn})`,
        // A narrow strip spends its room on the name rather than its padding.
        paddingInline: `clamp(3px, ${drawn} * 0.25 - 8px, 12px)`,
        zIndex: SECTION_STRIP_Z,
      }}
      title={tone ? `${TONE_WORD[tone]} ${name}` : name}
    >
      {/* Clips to nothing before the findings badge beside it gives way. */}
      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        {tone ? (
          <span className="max-w-full shrink-0 truncate">
            {TONE_WORD[tone]}
          </span>
        ) : null}
        <span className={cn('truncate', tone && 'font-normal')}>{name}</span>
        {alone ? <FoldedLabel frame={alone} quiet={!tone} /> : null}
        {folded.length > 1 ? (
          <span
            data-ribbon-count
            className={cn(
              // The gap before it would shorten the section's own name on a narrow strip.
              'ml-1 min-w-0 shrink-[1000] truncate text-label font-normal @max-[120px]:hidden',
              !tone && 'text-foreground/75',
            )}
          >
            {folded.length} frames
          </span>
        ) : null}
      </span>
      {all.length > 0 ? (
        <StripFindings
          frameRef={alone?.ref}
          count={all.length}
          severity={severityOf(all)}
        />
      ) : null}
    </div>
  )
}

/**
 * A frame's label folded into the strip, its name truncating first, then its
 * theme and open controls on hover. The gestures press them through
 * `data-label-control`, and the canvas hovers through `data-ribbon-fold`.
 */
function FoldedLabel({
  frame,
  quiet,
}: {
  frame: Folded
  /** Whether the name steps back from the section's own, which no tone word leads. */
  quiet: boolean
}) {
  const theme = useFrameTheme(frame.ref)
  const href = frameAloneUrl(useFrameOrigin(), frame.ref)
  const to = theme === 'dark' ? 'light' : 'dark'
  const ThemeIcon = theme === 'dark' ? Moon : Sun
  const control =
    // No width until shown, so a narrow strip spends its room on the name.
    'invisible grid h-[18px] w-0 shrink-0 place-items-center rounded-[5px] outline-none hover:bg-[color-mix(in_srgb,currentColor_18%,transparent)] focus-visible:visible focus-visible:ml-1 focus-visible:w-[18px] focus-visible:ring-2 focus-visible:ring-ring [[data-label-hover]>&]:visible [[data-label-hover]>&]:ml-1 [[data-label-hover]>&]:w-[18px]'
  return (
    <span
      data-ribbon-fold={frame.ref}
      className={cn(
        'ml-1 flex min-w-0 shrink-[1000] items-center text-label font-normal @max-[64px]:hidden',
        quiet && 'text-foreground/75',
      )}
    >
      <span className="truncate" title={frame.name}>
        {frame.name}
      </span>
      <button
        type="button"
        data-label-control
        aria-label={`Flip ${frame.name} to ${to}`}
        title={`Flip ${frame.name} to ${to}`}
        onClick={() => flipFrame(frame.ref)}
        className={control}
      >
        <ThemeIcon aria-hidden className="size-3" />
      </button>
      {href === null ? null : (
        <a
          href={href}
          target="_blank"
          rel="noopener"
          data-label-control
          aria-label={`Open ${frame.name} alone`}
          title="Open alone"
          className={control}
        >
          <ExternalLink aria-hidden className="size-[11px]" strokeWidth={1.6} />
        </a>
      )}
    </span>
  )
}

/**
 * The folded frames' findings at the strip's end, which never shrinks, so an
 * error still shows at the lowest zoom. With one frame folded it opens that
 * frame's findings through `data-findings-badge`, as the label's badge does.
 */
function StripFindings({
  frameRef,
  count,
  severity,
}: {
  frameRef?: string
  count: number
  severity: Finding['severity']
}) {
  return (
    <span
      data-ribbon-findings
      data-findings-badge={frameRef}
      data-severity={severity}
      role="img"
      aria-label={`${count} check finding${count === 1 ? '' : 's'}`}
      className={cn(
        'ml-2 flex h-4 shrink-0 items-center gap-[3px] rounded-full px-1.5 text-label font-medium',
        // A strip too narrow for the count keeps its mark alone, beside the name's ellipsis.
        '@max-[64px]:ml-0.5 @max-[64px]:w-4 @max-[64px]:justify-center @max-[64px]:gap-0 @max-[64px]:px-0 @max-[64px]:text-[0px]',
        // The page color reads on both themes' red, and its ring parts the pill from the picked blue.
        severity === 'error'
          ? 'bg-destructive text-background shadow-[0_0_0_1px_var(--background)]'
          : 'bg-[color-mix(in_srgb,currentColor_18%,transparent)]',
      )}
    >
      <FindingsCount count={count} severity={severity} />
    </span>
  )
}
