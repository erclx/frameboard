import { useState } from 'react'

import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import type { KitModifier } from '@/shared/kits'

import type { WriteElement } from './write'

const NONE: readonly KitModifier[] = []

/** The modifiers of the kit a frame draws with, none for a frame naming no kit or one its project lacks. */
function useKitModifiers(ref: string): readonly KitModifier[] {
  const modifiers = useLive((state) => {
    const [name] = ref.split('/')
    const project = state.board?.projects.find(
      (candidate) => candidate.name === name,
    )
    const kit = project?.pages
      .flatMap((page) => page.frames)
      .find((frame) => frame.ref === ref)?.kit
    return project?.kits.find((candidate) => candidate.name === kit)?.modifiers
  })
  return modifiers ?? NONE
}

interface KitModifiersProps {
  /** The ref of the frame holding the element, whose kit lists the modifiers. */
  frame: string
  /** The classes the file gives the element, absent while its page is too old to read them. */
  classes: readonly string[] | undefined
  disabled: boolean
  write: WriteElement
}

/**
 * One on and off chip per modifier whose base class the element carries,
 * drawing nothing for an element that takes none.
 */
export function KitModifiers({
  frame,
  classes = [],
  disabled,
  write,
}: KitModifiersProps) {
  const modifiers = useKitModifiers(frame)
  const taken = modifiers.filter((modifier) => classes.includes(modifier.on))
  if (taken.length === 0) return null
  return (
    <section
      aria-labelledby="inspector-kit-modifiers"
      className="flex gap-2 border-b border-sidebar-border px-3 py-2.5"
    >
      <h2
        id="inspector-kit-modifiers"
        className="w-12 shrink-0 text-xs leading-6 font-semibold"
      >
        Kit
      </h2>
      <div
        role="group"
        aria-labelledby="inspector-kit-modifiers"
        className="flex min-w-0 flex-1 flex-wrap gap-1.5"
      >
        {taken.map((modifier) => (
          <Chip
            key={`${modifier.on} ${modifier.class}`}
            modifier={modifier}
            on={classes.includes(modifier.class)}
            disabled={disabled}
            write={write}
          />
        ))}
      </div>
    </section>
  )
}

interface ChipProps {
  modifier: KitModifier
  on: boolean
  disabled: boolean
  write: WriteElement
}

/** One modifier, a press showing at once and the element's next reading settling it. */
function Chip({ modifier, on, disabled, write }: ChipProps) {
  const [pressed, setPressed] = useState<{ over: boolean; to: boolean } | null>(
    null,
  )
  // Forgotten once the reading moves, so an undo back to the start reads as the file holds it.
  if (pressed && pressed.over !== on) setPressed(null)
  const shown = pressed?.over === on ? pressed.to : on

  const turn = () => {
    const held = { over: on, to: !shown }
    setPressed(held)
    void write({ kind: 'class', name: modifier.class, on: held.to }).then(
      (written) => {
        if (!written) {
          setPressed((current) => (current === held ? null : current))
        }
      },
    )
  }

  return (
    <button
      type="button"
      aria-pressed={shown}
      disabled={disabled}
      onClick={turn}
      className={cn(
        'h-6 max-w-full truncate rounded-[7px] px-[9px] text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40',
        shown
          ? 'bg-foreground text-background hover:bg-foreground/85'
          : 'bg-input text-foreground hover:bg-accent',
      )}
    >
      {modifier.label}
    </button>
  )
}
