import { useSelection } from '@/client/board/selection'
import { cn } from '@/client/lib/cn'
import type { SectionTone } from '@/shared/records/board'
import type { SectionRecord } from '@/shared/records/list'

import { SECTION_CORNERS, type SectionCorner } from './corners'

const CORNER_PLACE: Record<SectionCorner, string> = {
  nw: 'top-0 left-0',
  ne: 'top-0 right-0',
  sw: 'bottom-0 left-0',
  se: 'right-0 bottom-0',
}

const RIBBON_MIN = 150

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
}: {
  page: string
  sections: readonly SectionRecord[]
}) {
  const selected = useSelection((state) =>
    state.page === page ? state.section : undefined,
  )
  return sections.map((section) => (
    <SectionBox
      key={section.name}
      section={section}
      selected={section.name === selected}
    />
  ))
}

function SectionBox({
  section,
  selected,
}: {
  section: SectionRecord
  selected: boolean
}) {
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
        <Ribbon name={section.name} tone={section.tone} width={width} />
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
}: {
  name: string
  tone: SectionTone
  width: number
}) {
  return (
    <div
      data-section-label={name}
      data-section-tone={tone}
      className={cn(
        'absolute bottom-full left-0 flex h-[26px] origin-bottom-left items-center gap-2 overflow-hidden rounded-t-[10px] px-3 text-body whitespace-nowrap [transform:scale(calc(1/var(--zoom,1)))]',
        RIBBON[tone],
      )}
      // Never narrower than the tone word and the name's first letters.
      style={{
        width: `max(${RIBBON_MIN}px, calc(${width}px * var(--zoom, 1)))`,
      }}
      title={`${TONE_WORD[tone]} ${name}`}
    >
      <span className="shrink-0">{TONE_WORD[tone]}</span>
      <span className="truncate font-normal">{name}</span>
    </div>
  )
}
