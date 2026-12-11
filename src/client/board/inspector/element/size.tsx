import { ChevronDown, Shrink } from 'lucide-react'

import { useActions } from '@/client/actions/registry'
import {
  DropdownMenu,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import type { LiveLayout } from '@/shared/frame-bridge/live-element'
import type { ElementFlow, SizeMode } from '@/shared/records/elements'

import { ActionTooltip } from '../../chrome/action-tooltip'
import { ChromeMenuContent, MENU_ROW } from '../../chrome/menu'
import { FIT_ACTION } from '../../element/actions'
import { NumberField } from '../number-field'
import { LAYOUT_CAPTION, LAYOUT_GRID, TrailingButton } from './layout-grid'
import {
  type Axis,
  fitDeclarations,
  sizeDeclarations,
} from './size-declarations'
import type { PreviewStyle, WriteElement } from './write'

const WHOLE: Intl.NumberFormatOptions = { maximumFractionDigits: 0 }

/** The menu's value while neither mode is declared, as `Auto` reads. */
const AUTO = 'auto'

const MODE_NAMES: Record<SizeMode, string> = {
  fixed: 'Fixed',
  hug: 'Hug',
  fill: 'Fill',
}

interface SizeRowProps {
  layout: LiveLayout
  /** Each axis's mode from the static read, null until it answers. */
  size: ElementFlow['size'] | null
  disabled: boolean
  write: WriteElement
  preview?: PreviewStyle
}

/**
 * W and H with their Fixed, Hug, or Fill menu, and Resize to fit. Fill shows only under a flex
 * parent, as Figma offers it only inside auto layout.
 */
export function SizeRow({
  layout,
  size,
  disabled,
  write,
  preview,
}: SizeRowProps) {
  const [fitAction] = useActions([FIT_ACTION])
  const flex = layout.parent === 'vertical' || layout.parent === 'horizontal'
  const modes: readonly SizeMode[] = flex
    ? ['fixed', 'hug', 'fill']
    : ['fixed', 'hug']
  const axisField = (axis: Axis) => {
    const value = axis === 'width' ? layout.width : layout.height
    const mode = size?.[axis] ?? null
    const label = axis === 'width' ? 'Width' : 'Height'
    const modeName = mode ? MODE_NAMES[mode] : 'Auto'
    const send = (to: SizeMode, px?: number) => {
      const declarations = sizeDeclarations(layout, axis, mode, to, px)
      // The writer refuses an edit with no declarations.
      if (declarations.length === 0) return Promise.resolve(false)
      return write({ kind: 'styles', declarations })
    }
    return (
      <div key={axis} className="@container relative">
        <NumberField
          label={label}
          prefix={axis === 'width' ? 'W' : 'H'}
          inset="pl-[20px] @min-[84px]:pl-[22px]"
          // Clears the mode trigger, so a four-digit size still shows whole. Under a 92px field
          // the trigger shows its chevron alone, and the reserve shrinks with it.
          inputClassName="pr-4 @min-[92px]:pr-[41px]"
          value={value}
          min={0}
          format={WHOLE}
          disabled={disabled}
          onPreview={(change) =>
            preview?.(axis, change ? `${Math.max(0, change(value))}px` : null)
          }
          onCommit={(change) => send('fixed', Math.max(0, change(value)))}
        />
        <DropdownMenu>
          <ActionTooltip label={`${label} mode: ${modeName}`}>
            <DropdownMenuTrigger
              aria-label={`${label} mode: ${modeName}`}
              disabled={disabled || size === null}
              className="absolute inset-y-0 right-0 flex min-w-4 items-center justify-center gap-px rounded-r-md px-0.5 text-caption text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <span aria-hidden className="hidden @min-[92px]:inline">
                {modeName}
              </span>
              <ChevronDown aria-hidden className="size-2.5" />
            </DropdownMenuTrigger>
          </ActionTooltip>
          <ChromeMenuContent align="end" sideOffset={6} className="w-auto">
            <DropdownMenuRadioGroup
              value={mode ?? AUTO}
              onValueChange={(next: SizeMode | typeof AUTO) => {
                if (next !== AUTO && next !== mode) void send(next)
              }}
            >
              {mode === null ? (
                // The browser decides the size, which no mode here writes back.
                <DropdownMenuRadioItem
                  value={AUTO}
                  closeOnClick
                  className={`${MENU_ROW} pr-8`}
                >
                  Auto
                </DropdownMenuRadioItem>
              ) : null}
              {modes.map((option) => (
                <DropdownMenuRadioItem
                  key={option}
                  value={option}
                  closeOnClick
                  className={`${MENU_ROW} pr-8`}
                >
                  {MODE_NAMES[option]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </ChromeMenuContent>
        </DropdownMenu>
      </div>
    )
  }
  return (
    <>
      <p className={LAYOUT_CAPTION}>Resizing</p>
      <div className={LAYOUT_GRID}>
        {axisField('width')}
        {axisField('height')}
        <TrailingButton
          label="Resize to fit"
          icon={Shrink}
          keys={fitAction?.keys}
          disabled={disabled || size === null}
          onPress={() => {
            const declarations = size ? fitDeclarations(layout, size) : []
            if (declarations.length > 0) {
              void write({ kind: 'styles', declarations })
            }
          }}
        />
      </div>
    </>
  )
}
