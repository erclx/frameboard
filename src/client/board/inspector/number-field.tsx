import { NumberField as Primitive } from '@base-ui/react/number-field'
import { MoveHorizontal } from 'lucide-react'
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react'

import { cn } from '@/client/lib/cn'

import { ActionTooltip } from '../chrome/action-tooltip'
import { isStrayHistory } from './element/stray-history'

/** Maps each stored value to the one a gesture asks for, so several frames can move by one step from their own values. */
export type NumberChange = (from: number) => number

interface NumberFieldProps {
  label: string
  /** A caption above the field, which scrubs the value as the prefix does. */
  caption?: string
  /**
   * The key letter or icon centered in a full-height zone at the field's
   * left, at least 24px wide, which scrubs the value when dragged. It is the
   * field's one label, so the field names itself in full in a tooltip.
   */
  prefix?: ReactNode
  /** The input's left padding, which clears the prefix's zone, 26px by default for a letter. */
  inset?: string
  /**
   * Scrubs from a drag on the number itself, for a field with no room for a
   * prefix. A click with no drag still focuses it to type, selecting all.
   */
  scrubValue?: boolean
  className?: string
  inputClassName?: string
  /** The stored value, null where the selection's values differ, which reads `Mixed`. */
  value: number | null
  /** What a null value reads instead of `Mixed`, as `Auto` for a value the browser decides. */
  empty?: string
  /** What an arrow press or a scrub step moves by, and ten times it with Shift. */
  step?: number
  min?: number
  max?: number
  format?: Intl.NumberFormatOptions
  disabled: boolean
  /** Shows a gesture's value before it is written, or puts the stored value back on null. */
  onPreview?: (change: NumberChange | null) => void
  /** Writes a gesture's value, answering false when it was not written. */
  onCommit: (change: NumberChange) => Promise<boolean> | void
}

/**
 * A value the field holds apart from the stored one. On a `Mixed` field a
 * step holds an offset each stored value moves by, and typing holds a value
 * they all take.
 */
interface Draft {
  value: number | null
  offset: boolean
}

/** What a null value reads where the selection's values differ. */
const MIXED = 'Mixed'

const STEP_KEYS = new Set(['ArrowUp', 'ArrowDown'])

// Hovering either scrub area, or scrubbing from one, lights both.
const ZONE_LIT =
  'group-has-[[data-scrub]:hover]/number:bg-foreground/10 group-has-[[data-scrub]:hover]/number:text-foreground group-data-[scrubbing]/number:bg-foreground/10 group-data-[scrubbing]/number:text-foreground'
const CAPTION_LIT =
  'group-has-[[data-scrub]:hover]/number:text-foreground group-data-[scrubbing]/number:text-foreground'

/**
 * One number on base-ui's `NumberField`, previewing a step or scrub and writing
 * once on keyup or release. It steps on its own keys, since base-ui commits a
 * keyboard step on every press, and takes base-ui's commit for a scrub alone.
 */
export function NumberField({
  label,
  caption,
  prefix,
  inset = 'pl-[26px]',
  scrubValue = false,
  className,
  inputClassName,
  value,
  empty = MIXED,
  step = 1,
  min,
  max,
  format,
  disabled,
  onPreview,
  onCommit,
}: NumberFieldProps) {
  const [draft, setDraftState] = useState<Draft | null>(null)
  // Read by the keyup and blur that follow a press in the same task, before a render.
  const latest = useRef<Draft | null>(null)
  const [sent, setSent] = useState<{ value: number; over: number } | null>(null)
  if (sent && sent.over !== value) setSent(null)
  const held = sent?.over === value ? sent.value : null
  // Kept, since a caller's preview can move the stored value mid-gesture.
  const started = useRef<number | null>(null)
  const setDraft = (next: Draft | null) => {
    if (!latest.current && next) started.current = held ?? value
    latest.current = next
    setDraftState(next)
  }

  const scrubbing = useRef(false)
  // Esc during a scrub drops the moves left before the release.
  const scrubCancelled = useRef(false)
  // Esc blurs the field to leave it, which must not commit what it cancelled.
  const cancelled = useRef(false)

  const clamp = (next: number) =>
    Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next))
  const changeOf = ({
    value: next,
    offset,
  }: {
    value: number
    offset: boolean
  }) => (offset ? (from: number) => clamp(from + next) : () => clamp(next))

  const preview = (next: Draft) => {
    if (next.value === null) return
    onPreview?.(changeOf({ value: next.value, offset: next.offset }))
  }

  const cancel = () => {
    if (latest.current) onPreview?.(null)
    setDraft(null)
    if (scrubbing.current) scrubCancelled.current = true
  }

  const commit = () => {
    const current = latest.current
    if (!current) return
    setDraft(null)
    const unchanged = current.offset
      ? current.value === 0
      : current.value === started.current
    if (current.value === null || unchanged) {
      onPreview?.(null)
      return
    }
    const change = changeOf({ value: current.value, offset: current.offset })
    if (value !== null && !current.offset) {
      setSent({ value: clamp(current.value), over: value })
    }
    void Promise.resolve(onCommit(change)).then((written) => {
      if (written !== false) return
      setSent(null)
      onPreview?.(null)
    })
  }

  const stepBy = (event: KeyboardEvent<HTMLInputElement>) => {
    const amount =
      (event.shiftKey ? step * 10 : step) * (event.key === 'ArrowUp' ? 1 : -1)
    const current = latest.current
    // A press after a write steps from the value it sent, which the frame has not reloaded yet.
    const from = held ?? value
    const next: Draft =
      current?.value != null
        ? {
            offset: current.offset,
            value: current.offset
              ? current.value + amount
              : clamp(current.value + amount),
          }
        : from === null
          ? { offset: true, value: amount }
          : { offset: false, value: clamp(from + amount) }
    setDraft(next)
    preview(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (STEP_KEYS.has(event.key)) {
      // Stops base-ui's own step, which commits on every press, and the board's nudge.
      event.preventDefault()
      event.stopPropagation()
      stepBy(event)
    }
    if (event.key === 'Enter') {
      commit()
      // base-ui reformats only on blur, so a refused value would otherwise stay shown.
      const input = event.currentTarget
      input.blur()
      input.focus()
    }
    if (event.key === 'Escape') {
      cancel()
      cancelled.current = true
      const input = event.currentTarget
      const dialog = input.closest<HTMLElement>('[data-slot="dialog-content"]')
      input.blur()
      // A dialog closes on an Esc that reaches it, and focus left on the page escapes it.
      if (dialog) {
        event.stopPropagation()
        dialog.focus()
      }
    }
  }

  const startScrub = (event: PointerEvent<HTMLElement>) => {
    if (disabled || event.button !== 0) return
    scrubbing.current = true
    scrubCancelled.current = false
    // A Mixed field scrubs an offset from zero, since base-ui seeds an empty one at zero.
    if (value === null && !latest.current) {
      setDraft({ value: 0, offset: true })
    }
  }

  // Grouping would show a 1440 px frame as 1,440, which reads as two numbers.
  const shownFormat = useMemo<Intl.NumberFormatOptions>(
    () => ({
      useGrouping: false,
      ...format,
      ...(draft?.offset ? { signDisplay: 'exceptZero' } : {}),
    }),
    [draft?.offset, format],
  )

  const input = (
    <Primitive.Input
      aria-label={label}
      placeholder={value === null ? empty : undefined}
      className={cn(
        'h-[26px] w-full min-w-0 rounded-md border-0 bg-input px-2 text-xs text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        // Mixed reads muted and italic in every state, apart from a value the browser decides.
        empty === MIXED
          ? 'placeholder:text-muted-foreground placeholder:italic'
          : 'placeholder:text-foreground',
        prefix ? inset : undefined,
        scrubValue && 'cursor-ew-resize',
        scrubValue && !disabled && ZONE_LIT,
        inputClassName,
      )}
      onFocus={(event) => {
        const field = event.currentTarget
        field.select()
        // A value wider than its field shows its end digits, as a selection made by hand would.
        field.scrollLeft = field.scrollWidth
      }}
      onChange={(event) => {
        if (isStrayHistory(event)) event.preventBaseUIHandler()
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (STEP_KEYS.has(event.key)) commit()
      }}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false
          return
        }
        commit()
      }}
    />
  )

  // The prefix is a letter or an icon, so the field names itself on hover and focus.
  const named = (field: ReactElement) =>
    prefix ? <ActionTooltip label={label}>{field}</ActionTooltip> : field

  return (
    <Primitive.Root
      className={cn('group/number block', className)}
      value={draft ? draft.value : (held ?? value)}
      step={step}
      largeStep={step * 10}
      min={min}
      max={max}
      format={shownFormat}
      disabled={disabled}
      onValueChange={(next, details) => {
        if (details.reason === 'scrub') {
          if (scrubCancelled.current) return
          const offset = value === null
          const scrubbed = { value: next, offset }
          setDraft(scrubbed)
          preview(scrubbed)
          return
        }
        if (
          details.reason === 'input-change' ||
          details.reason === 'input-clear' ||
          details.reason === 'input-paste'
        ) {
          setDraft({ value: next, offset: false })
        }
      }}
      onValueCommitted={(_next, details) => {
        if (details.reason !== 'scrub') return
        scrubbing.current = false
        if (scrubCancelled.current) {
          scrubCancelled.current = false
          return
        }
        commit()
      }}
    >
      {caption ? (
        <Primitive.ScrubArea
          aria-hidden
          data-scrub
          className={cn(
            'mb-[3px] ml-0.5 block w-max cursor-ew-resize text-(length:--text-caption) font-normal text-muted-foreground select-none',
            !disabled && CAPTION_LIT,
          )}
          onPointerDown={startScrub}
        >
          {caption}
          <ScrubCursor />
        </Primitive.ScrubArea>
      ) : null}
      {named(
        <div className="relative">
          {prefix ? (
            <Primitive.ScrubArea
              aria-hidden
              data-scrub
              className={cn(
                'absolute inset-y-0 left-0 flex min-w-6 cursor-ew-resize items-center justify-center rounded-l-md px-1.5 text-xs text-muted-foreground select-none',
                !disabled && ZONE_LIT,
              )}
              onPointerDown={startScrub}
            >
              {prefix}
              <ScrubCursor />
            </Primitive.ScrubArea>
          ) : null}
          {scrubValue ? (
            <Primitive.ScrubArea
              data-scrub
              className="block"
              onPointerDown={startScrub}
            >
              {input}
              <ScrubCursor />
            </Primitive.ScrubArea>
          ) : (
            input
          )}
        </div>,
      )}
    </Primitive.Root>
  )
}

/**
 * The scrub cursor, since pointer lock hides the native `ew-resize` one,
 * offset by half its size because Base UI moves it to the pointer.
 */
function ScrubCursor() {
  return (
    <Primitive.ScrubAreaCursor className="z-50">
      <MoveHorizontal
        aria-hidden
        className="-mt-2 -ml-2 size-4 text-foreground drop-shadow-[0_0_1px_var(--background)]"
      />
    </Primitive.ScrubAreaCursor>
  )
}
