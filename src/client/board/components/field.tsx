import { useId, useState } from 'react'

import { Input } from '@/client/components/ui/input'

export interface FieldProps {
  label: string
  value: string
  placeholder?: string
  /** A line under the field saying what its value does. */
  hint?: string
  disabled: boolean
  onCommit: (value: string) => void
}

/** A labeled field writing its value on Enter or on leaving it, and Esc putting it back. */
export function Field({
  label,
  value,
  placeholder,
  hint,
  disabled,
  onCommit,
}: FieldProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    setDraft(null)
    if (draft.trim() !== value) onCommit(draft.trim())
  }
  return (
    <div className="mt-2.5">
      <label
        htmlFor={id}
        className="mb-1.5 block text-caption text-muted-foreground"
      >
        {label}
      </label>
      <Input
        id={id}
        value={draft ?? value}
        placeholder={placeholder}
        disabled={disabled}
        aria-describedby={hint === undefined ? undefined : `${id}-hint`}
        spellCheck={false}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
          if (event.key === 'Escape' && draft !== null) {
            event.preventDefault()
            event.stopPropagation()
            setDraft(null)
          }
        }}
        className="h-[26px] rounded-md border-0 bg-input px-2 text-xs md:text-xs dark:bg-input"
      />
      {hint === undefined ? null : (
        <p
          id={`${id}-hint`}
          className="mt-1 text-caption text-muted-foreground"
        >
          {hint}
        </p>
      )}
    </div>
  )
}
