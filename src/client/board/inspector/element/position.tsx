import { cn } from '@/client/lib/cn'
import type { Placement, Rotation } from '@/shared/frame-bridge/live-element'

import { ActionTooltip } from '../../chrome/action-tooltip'
import type { FreeSpot } from '../../place/write'
import { NumberField } from '../number-field'
import { RotationRow } from './rotation'
import { freeSpot } from './styles'
import { type PreviewStyle, styleNumber, type WriteElement } from './write'

const WHOLE: Intl.NumberFormatOptions = { maximumFractionDigits: 0 }

export const FREE_TIP = 'Absolute positions it inside its parent'

interface PositionSectionProps {
  placement: Placement
  rotation: Rotation
  disabled: boolean
  /** Writes an offset of a placed element, as any other declaration. */
  write: WriteElement
  /** Shows a step on the live element before it is written. */
  preview?: PreviewStyle
  /** Places the element at a spot, or back in the flow on null, as one step. */
  place: (spot: FreeSpot | null) => Promise<boolean>
  /** Whether no declared length sizes its width, so placed text alone shrinks to its words. */
  hugs?: boolean
}

interface PlacementSwitchProps {
  placement: Placement
  disabled: boolean
  place: PositionSectionProps['place']
  hugs?: boolean
}

/** The In flow and Absolute switch, which places an element where it renders or puts it back. */
export function PlacementSwitch({
  placement,
  disabled,
  place,
  hugs = false,
}: PlacementSwitchProps) {
  const { free } = placement
  const choose = (next: boolean) => {
    if (next === free) return
    void place(next ? freeSpot(placement, hugs) : null)
  }
  const options = [
    { label: 'In flow', on: !free, value: false },
    { label: 'Absolute', on: free, value: true },
  ]
  return (
    <div
      role="group"
      aria-label="Placement"
      className="flex gap-0.5 rounded-md bg-input p-0.5"
    >
      {options.map(({ label, on, value }) => {
        const button = (
          <button
            key={label}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => choose(value)}
            className={cn(
              'flex h-5 items-center rounded-[5px] px-2 text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
              on && 'bg-sidebar text-foreground shadow-xs',
            )}
          >
            {label}
          </button>
        )
        return value ? (
          <ActionTooltip key={label} label={FREE_TIP} side="bottom">
            {button}
          </ActionTooltip>
        ) : (
          button
        )
      })}
    </div>
  )
}

interface OffsetFieldProps {
  side: 'left' | 'top'
  placement: Placement
  disabled: boolean
  write: WriteElement
  preview?: PreviewStyle
}

/** A placed element's `left` as X or `top` as Y. */
export function OffsetField({
  side,
  placement,
  disabled,
  write,
  preview,
}: OffsetFieldProps) {
  const letter = side === 'left' ? 'X' : 'Y'
  return (
    <NumberField
      prefix={letter}
      label={`${letter} position in its parent`}
      value={placement[side]}
      format={WHOLE}
      disabled={disabled}
      {...styleNumber(
        side,
        placement[side],
        (value) => `${value}px`,
        write,
        preview,
      )}
    />
  )
}

/**
 * The Position section. Absolute places the element where it renders, at its
 * rendered size unless it holds text alone, which hugs its words from where
 * they start, and X and Y then show its `left` and `top`. Rotation ends it.
 */
export function PositionSection({
  placement,
  rotation,
  disabled,
  write,
  preview,
  place,
  hugs = false,
}: PositionSectionProps) {
  const { free } = placement
  return (
    <section
      aria-labelledby="inspector-position"
      className="border-b border-sidebar-border px-3 pt-2.5 pb-3"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 id="inspector-position" className="text-xs font-semibold">
          Position
        </h2>
        <PlacementSwitch
          placement={placement}
          disabled={disabled}
          place={place}
          hugs={hugs}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        {free ? (
          <div className="grid grid-cols-2 gap-1.5">
            <OffsetField
              side="left"
              placement={placement}
              disabled={disabled}
              write={write}
              preview={preview}
            />
            <OffsetField
              side="top"
              placement={placement}
              disabled={disabled}
              write={write}
              preview={preview}
            />
          </div>
        ) : null}
        <RotationRow
          rotation={rotation}
          disabled={disabled}
          write={write}
          preview={preview}
        />
      </div>
    </section>
  )
}
