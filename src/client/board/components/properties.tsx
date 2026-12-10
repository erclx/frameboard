import { Component } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/client/components/ui/button'
import { Input } from '@/client/components/ui/input'
import { cn } from '@/client/lib/cn'
import { useLive } from '@/client/live/store'
import type {
  CopyFacts,
  CopySlot,
  VariantProperty,
} from '@/shared/records/components'

import type { ElementChange } from '../inspector/element/write'
import { writeElement } from '../inspector/element/write'
import { ExportMenu } from '../inspector/export-section'
import type { ElementKey } from '../selection'
import { enterMain } from './actions'
import { fetchCopy, type PartChange, writePart } from './calls'
import { PartsGroup } from './parts'

/** The most values a variant property shows as segments, past which it takes a menu. */
const SEGMENTS_MAX = 3

export interface PropertiesSectionProps {
  page: string
  /** The selected copy. */
  element: ElementKey
  /** Reads what the copy sets and what its main offers, the API in the app. */
  load?: (ref: string, index: number) => Promise<CopyFacts | null>
  /** Writes one change to an element of the copy's frame, `writeElement` in the app. */
  write?: (key: ElementKey, change: ElementChange) => Promise<boolean>
  /** Writes one change to a part of the copy, `writePart` in the app. */
  writePart?: (
    key: ElementKey,
    part: string,
    change: PartChange,
  ) => Promise<boolean>
  /** Opens the main view on the copy's main, `enterMain` in the app. */
  editMain?: (project: string, name: string, frame: string) => void
}

/**
 * Properties for a component copy: segments per variant of three values or
 * fewer, a menu past three, a field per slot, its parts' overrides, and Edit
 * main, or the missing main.
 */
export function PropertiesSection({
  page,
  element,
  load = fetchCopy,
  write = (key, change) => writeElement(page, key, change),
  writePart: sendPart = (key, part, change) =>
    writePart(page, key, part, change),
  editMain = (project, name, frame) => enterMain(project, name, frame),
}: PropertiesSectionProps) {
  const canWrite = useLive((state) => state.canWrite)
  const facts = useCopyFacts(element, load)
  if (!facts) return null
  const [project = ''] = element.frame.split('/')
  const disabled = !canWrite
  // The selection's key, which the writer relocates when an agent's write lands first.
  const key = element
  return (
    <section
      aria-labelledby="inspector-properties"
      className="border-b border-sidebar-border px-3 pt-2.5 pb-3"
    >
      <h2 id="inspector-properties" className="mb-2 text-xs font-semibold">
        Properties
      </h2>
      <div className="flex h-[26px] items-center gap-1.5 rounded-md bg-input pr-0.5 pl-2 text-xs">
        <Component
          aria-hidden
          className="size-3 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 truncate font-mono">{facts.name}</span>
        {facts.main ? (
          <Button
            variant="outline"
            size="xs"
            onClick={() => editMain(project, facts.name, element.frame)}
          >
            Edit main
          </Button>
        ) : null}
      </div>
      {facts.main ? null : (
        <p className="mt-2 leading-[1.45] text-muted-foreground">
          No main at{' '}
          <code className="font-mono text-foreground">
            assets/components/{facts.name}.html
          </code>
          , so this copy draws its text alone and has nothing to set.
        </p>
      )}
      {facts.variants.map((property) => (
        <VariantRow
          key={property.name}
          property={property}
          value={facts.values[property.name] ?? null}
          hash={element.hash}
          disabled={disabled}
          onPick={(value) =>
            write(key, {
              kind: 'attribute',
              name: property.name,
              value,
            })
          }
        />
      ))}
      {facts.slots.map((slot) => (
        <SlotRow
          key={slot.name}
          slot={slot}
          disabled={disabled}
          onCommit={(value) =>
            slot.index === null
              ? undefined
              : void write(
                  { ...key, index: slot.index },
                  { kind: 'text', value },
                )
          }
        />
      ))}
      <PartsGroup
        parts={facts.parts}
        disabled={disabled}
        onWrite={(part, change) => void sendPart(key, part, change)}
      />
    </section>
  )
}

interface VariantRowProps {
  property: VariantProperty
  value: string | null
  /** The hash of the frame's bytes the selection names. */
  hash: string
  disabled: boolean
  /** Writes the pick, answering whether it was written. */
  onPick: (value: string) => Promise<boolean>
}

interface HeldPick {
  over: string | null
  to: string
  /** The frame's hash when the pick was made. */
  at: string
}

/** One variant property, its label above a segmented control or, past three values, a menu. */
function VariantRow({
  property,
  value,
  hash,
  disabled,
  onPick,
}: VariantRowProps) {
  const id = useId()
  // A pick shows at once, the copy's next read settles it, and a refused write puts the copy's own value back.
  const [picked, setPicked] = useState<HeldPick>()
  // The held pick whose frame has since changed, so a return to its hash reads as an undo.
  const [moved, setMoved] = useState<HeldPick>()
  if (picked && moved !== picked && picked.at !== hash) setMoved(picked)
  const undone = picked !== undefined && moved === picked && picked.at === hash
  // Dropped for good, so an undo back to the old value cannot revive the pick.
  const stale = picked !== undefined && (picked.over !== value || undone)
  if (stale) setPicked(undefined)
  const shown = picked && !stale ? picked.to : value
  const pick = (next: string) => {
    if (next === shown) return
    const held = { over: value, to: next, at: hash }
    setPicked(held)
    void onPick(next).then((written) => {
      if (!written)
        setPicked((current) => (current === held ? undefined : current))
    })
  }
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const { values } = property
  const step = (event: KeyboardEvent, index: number) => {
    const by = ARROW_STEPS[event.key]
    if (by === undefined) return
    event.preventDefault()
    const next = (index + by + values.length) % values.length
    const target = values[next]
    if (target === undefined) return
    buttons.current[next]?.focus()
    pick(target)
  }
  const focusable = Math.max(0, values.indexOf(shown ?? ''))
  return (
    <div className="mt-2.5">
      <span id={id} className="mb-1.5 block text-caption text-muted-foreground">
        {property.name}
      </span>
      {values.length > SEGMENTS_MAX ? (
        <ExportMenu
          label={property.name}
          shown={shown ?? 'Not set'}
          value={shown ?? ''}
          options={values.map((each) => ({ value: each, label: each }))}
          onPick={(next) => (disabled ? undefined : pick(next))}
        />
      ) : (
        <div
          role="radiogroup"
          aria-labelledby={id}
          className="flex h-[26px] gap-0.5 rounded-md bg-input p-0.5"
        >
          {values.map((each, index) => (
            <button
              key={each}
              ref={(button) => {
                buttons.current[index] = button
              }}
              type="button"
              role="radio"
              aria-checked={each === shown}
              tabIndex={index === focusable ? 0 : -1}
              disabled={disabled}
              onClick={() => pick(each)}
              onKeyDown={(event) => step(event, index)}
              className={cn(
                'grid min-w-0 flex-1 place-items-center truncate rounded-[5px] px-1 text-muted-foreground outline-none hover:bg-sidebar hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:bg-sidebar disabled:pointer-events-none disabled:opacity-40',
                each === shown && 'bg-sidebar text-foreground shadow-xs',
              )}
            >
              {each}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface SlotRowProps {
  slot: CopySlot
  disabled: boolean
  onCommit: (value: string) => void
}

/** One slot's text, its label above a field that writes on Enter or on leaving it. */
function SlotRow({ slot, disabled, onCommit }: SlotRowProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    setDraft(null)
    if (draft !== slot.text) onCommit(draft)
  }
  const holds = slot.index !== null
  return (
    <div className="mt-2.5">
      <label
        htmlFor={id}
        className="mb-1.5 block text-caption text-muted-foreground"
      >
        {slot.name === '' ? 'Text' : slot.name}
      </label>
      <Input
        id={id}
        value={draft ?? slot.text}
        disabled={disabled || !holds}
        aria-describedby={holds ? undefined : `${id}-held`}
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
      {holds ? null : (
        <p
          id={`${id}-held`}
          className="mt-1 text-caption text-muted-foreground"
        >
          This copy fills the slot with more than text, so edit it in Layers.
        </p>
      )}
    </div>
  )
}

/** The radio group's arrow keys, each moving one radio along and picking it. */
const ARROW_STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

/**
 * What the selected copy sets, read again at each hash the selection names,
 * undefined while the first read runs and null for no copy, and a slower
 * earlier read never replaces a later one.
 */
function useCopyFacts(
  { frame, index, hash }: ElementKey,
  load: (ref: string, index: number) => Promise<CopyFacts | null>,
): CopyFacts | null | undefined {
  const [facts, setFacts] = useState<CopyFacts | null | undefined>()
  useEffect(() => {
    let current = true
    void load(frame, index)
      .catch(() => null)
      .then((next) => {
        if (current) setFacts(next)
      })
    return () => {
      current = false
    }
  }, [frame, index, hash, load])
  return facts
}
