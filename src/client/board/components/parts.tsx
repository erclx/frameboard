import { ChevronDown, ChevronRight } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '@/client/components/ui/button'
import type { CopyPart } from '@/shared/records/components'

import type { PartChange } from './calls'
import { Field } from './field'
import { STYLE_FIELDS } from './style-fields'

export interface PartsGroupProps {
  /** The parts the copy's main exposes, in its document order. */
  parts: readonly CopyPart[]
  disabled: boolean
  /** Writes one change to a part of the copy. */
  onWrite: (part: string, change: PartChange) => void
}

/** The parts a copy overrides by hand, one disclosure each, and nothing for a main exposing none. */
export function PartsGroup({ parts, disabled, onWrite }: PartsGroupProps) {
  const id = useId()
  if (parts.length === 0) return null
  return (
    <div role="group" aria-labelledby={id} className="mt-2.5">
      <span id={id} className="mb-1 block text-caption text-muted-foreground">
        Parts
      </span>
      <ul className="grid grid-cols-1 gap-0.5">
        {parts.map((part) => (
          <PartRow
            key={part.name}
            part={part}
            disabled={disabled}
            onWrite={(change) => onWrite(part.name, change)}
          />
        ))}
      </ul>
    </div>
  )
}

interface PartRowProps {
  part: CopyPart
  disabled: boolean
  onWrite: (change: PartChange) => void
}

/** One part's name over its style fields, open at first where the copy overrides it, with Clear beside it. */
function PartRow({ part, disabled, onWrite }: PartRowProps) {
  const id = useId()
  const overridden = Object.keys(part.style).length > 0
  const [open, setOpen] = useState(overridden)
  const toggle = useRef<HTMLButtonElement>(null)
  const Caret = open ? ChevronDown : ChevronRight
  return (
    <li>
      <div className="-mx-1 flex items-center gap-1">
        <button
          ref={toggle}
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((current) => !current)}
          className="flex h-[26px] min-w-0 flex-1 items-center gap-1 rounded-md px-1 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Caret
            aria-hidden
            className="size-3 shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 truncate font-mono">{part.name}</span>
        </button>
        {overridden ? (
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0"
            aria-label={`Clear ${part.name}`}
            disabled={disabled}
            onClick={() => {
              onWrite({ kind: 'clear' })
              // Clear leaves once the part holds nothing, so focus goes to the name ahead of it.
              toggle.current?.focus({ focusVisible: false })
            }}
          >
            Clear
          </Button>
        ) : null}
      </div>
      <div
        id={id}
        role="group"
        aria-label={part.name}
        hidden={!open}
        className="pb-2 pl-4"
      >
        {open
          ? STYLE_FIELDS.map(({ property, label }) => (
              <Field
                key={property}
                label={label}
                value={part.style[property] ?? ''}
                placeholder="Not set"
                disabled={disabled}
                onCommit={(value) =>
                  onWrite({ kind: 'style', property, value })
                }
              />
            ))
          : null}
      </div>
    </li>
  )
}
