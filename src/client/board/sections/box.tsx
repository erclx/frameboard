import { ExternalLink, Moon, Sun } from 'lucide-react'

import { severityOf } from '@/client/board/findings/level'
import { FindingsCount } from '@/client/board/findings/mark'
import { useSelection } from '@/client/board/selection'
import { cn } from '@/client/lib/cn'
import { frameAloneUrl, useFrameOrigin } from '@/client/live/frame-url'
import { flipFrame, useFrameTheme } from '@/client/theme/store'
import type { SectionTone } from '@/shared/records/board'
import type { Finding } from '@/shared/records/check'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import { SECTION_CORNERS, type SectionCorner } from './corners'
import { useFolded } from './folds'

const CORNER_PLACE: Record<SectionCorner, string> = {
  nw: 'top-0 left-0',
  ne: 'top-0 right-0',
  sw: 'bottom-0 left-0',
  se: 'right-0 bottom-0',
}

const TONE_WORD: Record<SectionTone, string> = {
  picked: 'Picked',
  current: 'Current',
  muted: 'Muted',
}

// The name keeps the ribbon's full text color, since a faded one falls under
// 4.5:1 on the picked blue, and the tone word stands apart by weight alone.
const RIBBON: Record<SectionTone, string> = {
  picked: 'bg-primary-fill font-semibold text-primary-foreground',
  current: 'bg-foreground/12 font-semibold text-foreground',
  muted: 'bg-foreground/6 font-medium text-muted-foreground',
}

/**
 * Each section's box under every frame, its name the one handle the gestures
 * find by `data-section-label`, so a press on the plate reaches bare canvas.
 */
export function SectionBoxes({
  page,
  sections,
  frames,
  findings,
}: {
  page: string
  sections: readonly SectionRecord[]
  /** The page's shown frames, read for the name of each label a ribbon carries. */
  frames: readonly Pick<FrameRecord, 'ref' | 'name'>[]
  findings?: Readonly<Record<string, readonly Finding[]>>
}) {
  const selected = useSelection((state) =>
    state.page === page ? state.section : undefined,
  )
  return sections.map((section) => (
    <SectionBox
      key={section.name}
      section={section}
      selected={section.name === selected}
      frames={frames}
      findings={findings}
    />
  ))
}

/** A frame label folded into a ribbon, with its findings. */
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
  selected: boolean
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
      data-selected={selected || undefined}
      className={cn(
        'pointer-events-none absolute rounded-[calc(10px/var(--zoom,1))] bg-foreground/5',
        // The ribbon's square foot meets a square top edge.
        section.tone && 'rounded-t-none',
        selected &&
          'outline-solid outline-primary [outline-width:calc(1.5px/var(--zoom,1))]',
      )}
      style={{ left: x, top: y, width, height }}
    >
      {section.tone ? (
        <Ribbon
          name={section.name}
          tone={section.tone}
          width={width}
          folded={folded}
        />
      ) : (
        <div
          data-section-label={section.name}
          className={cn(
            'absolute top-0 left-0 origin-top-left truncate px-3 pt-2 text-body font-medium [transform:scale(calc(1/var(--zoom,1)))]',
            selected ? 'text-foreground' : 'text-muted-foreground',
          )}
          style={{ maxWidth: `calc(${width}px * var(--zoom, 1))` }}
          title={section.name}
        >
          {section.name}
        </div>
      )}
      {selected
        ? SECTION_CORNERS.map((corner) => (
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
        : null}
    </div>
  )
}

/**
 * A toned section's tab on top of its edge, outside the box, so nothing the
 * box holds meets it at any zoom. It holds its screen size, carries the tone
 * then the name in place of the label, and the whole strip is the handle.
 */
function Ribbon({
  name,
  tone,
  width,
  folded,
}: {
  name: string
  tone: SectionTone
  width: number
  /** The frame labels that would cross the edge at this zoom, carried here instead. */
  folded: readonly Folded[]
}) {
  const alone = folded.length === 1 ? folded[0] : undefined
  const all = folded.flatMap((frame) => frame.findings)
  return (
    <div
      data-section-label={name}
      data-section-tone={tone}
      className={cn(
        'absolute bottom-full left-0 flex h-[26px] origin-bottom-left items-center gap-2 overflow-hidden rounded-t-[10px] px-3 text-body whitespace-nowrap [transform:scale(calc(1/var(--zoom,1)))]',
        RIBBON[tone],
      )}
      // No wider than the section, so ribbons side by side never meet.
      style={{ width: `calc(${width}px * var(--zoom, 1))` }}
      title={`${TONE_WORD[tone]} ${name}`}
    >
      {/* Clips to nothing before the findings badge beside it gives way. */}
      <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <span className="min-w-0 shrink-[0.01] truncate">
          {TONE_WORD[tone]}
        </span>
        <span className="truncate font-normal">{name}</span>
        {folded.length > 0 ? (
          <span aria-hidden className="-mx-1 shrink-0 font-normal">
            ·
          </span>
        ) : null}
        {alone ? <FoldedLabel frame={alone} /> : null}
        {folded.length > 1 ? (
          <span
            data-ribbon-count
            className="min-w-0 shrink-[1000] truncate text-label font-normal"
          >
            {folded.length} frames
          </span>
        ) : null}
      </span>
      {all.length > 0 ? (
        <RibbonFindings
          frameRef={alone?.ref}
          count={all.length}
          severity={severityOf(all)}
        />
      ) : null}
    </div>
  )
}

/**
 * A frame's label folded into the ribbon: its name, quieter than the
 * section's and truncating first, then its theme and open controls, shown
 * while the frame or this part is hovered, as the label's are. The gestures
 * press the controls through `data-label-control`, and the canvas hovers the
 * frame through `data-ribbon-fold`.
 */
function FoldedLabel({ frame }: { frame: Folded }) {
  const theme = useFrameTheme(frame.ref)
  const href = frameAloneUrl(useFrameOrigin(), frame.ref)
  const to = theme === 'dark' ? 'light' : 'dark'
  const ThemeIcon = theme === 'dark' ? Moon : Sun
  const control =
    // No width until shown, so a narrow ribbon spends its room on the name.
    'invisible grid h-[18px] w-0 shrink-0 place-items-center rounded-[5px] outline-none hover:bg-[color-mix(in_srgb,currentColor_18%,transparent)] focus-visible:visible focus-visible:w-[18px] focus-visible:ring-2 focus-visible:ring-ring [[data-label-hover]>&]:visible [[data-label-hover]>&]:w-[18px]'
  return (
    <span
      data-ribbon-fold={frame.ref}
      className="flex min-w-0 shrink-[1000] items-center gap-1 text-label font-normal"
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
 * The folded frames' findings at the ribbon's end, which never shrinks, so an
 * error still shows at the lowest zoom. With one frame folded it opens that
 * frame's findings through `data-findings-badge`, as the label's badge does.
 */
function RibbonFindings({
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
        'flex h-4 shrink-0 items-center gap-[3px] rounded-full px-1.5 text-label font-medium',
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
