import type { ComponentProps } from 'react'

import { cn } from '@/client/lib/cn'

interface SwitchProps extends Pick<
  ComponentProps<'button'>,
  'aria-describedby' | 'aria-labelledby'
> {
  on: boolean
  /** Reads disabled and turns nothing, keeping focus so its reason can be read. */
  disabled?: boolean
  onTurn: () => void
}

/** The switch the shortcuts and settings sheets share. */
export function Switch({
  on,
  disabled = false,
  onTurn,
  ...described
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onTurn}
      className="relative h-4 w-7 shrink-0 rounded-full bg-muted-foreground/75 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover aria-checked:bg-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      {...described}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none',
          on && 'translate-x-3',
        )}
      />
    </button>
  )
}
