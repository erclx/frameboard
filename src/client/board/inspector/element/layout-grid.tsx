import type { LucideIcon } from 'lucide-react'

import { cn } from '@/client/lib/cn'

import { ActionTooltip } from '../../chrome/action-tooltip'

/** The Layout section's rows, two field columns and a trailing icon column every row shares. */
export const LAYOUT_GRID =
  'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_24px] items-center gap-x-1 gap-y-1.5'

/** The caption over a row or a column of one. */
export const LAYOUT_CAPTION =
  'mt-2 mb-[3px] ml-0.5 block text-caption text-muted-foreground'

interface TrailingButtonProps {
  label: string
  icon: LucideIcon
  keys?: readonly string[]
  /** Whether it is on, for a toggle alone. */
  pressed?: boolean
  /** Why it cannot act here, which its tooltip says in place of its name. */
  locked?: string | null
  disabled: boolean
  onPress: () => void
}

/** An icon button in the trailing column, which stays focusable while locked so a keyboard reaches the reason. */
export function TrailingButton({
  label,
  icon: Icon,
  keys,
  pressed,
  locked = null,
  disabled,
  onPress,
}: TrailingButtonProps) {
  return (
    <ActionTooltip
      label={locked ? `${label}: ${locked}` : label}
      keys={locked ? undefined : keys}
    >
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={locked !== null || undefined}
        aria-description={locked ?? undefined}
        disabled={disabled}
        onClick={() => {
          if (locked === null) onPress()
        }}
        className={cn(
          'col-start-3 grid size-6 place-items-center rounded-[5px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
          locked === null ? 'hover:text-foreground' : 'opacity-50',
          pressed && 'bg-input text-foreground',
        )}
      >
        <Icon aria-hidden className="size-[13px]" />
      </button>
    </ActionTooltip>
  )
}
