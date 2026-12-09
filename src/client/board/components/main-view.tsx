import { ChevronRight, Component } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { MetaParts } from '@/client/board/meta-parts'
import { Button } from '@/client/components/ui/button'
import { Input } from '@/client/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/client/components/ui/popover'
import { toast } from '@/client/components/ui/toast'
import { useFrameOrigin } from '@/client/live/frame-url'
import { useLive } from '@/client/live/store'
import { BoardWriteError } from '@/client/live/write'
import { useShownTheme } from '@/client/theme/store'
import type {
  BoardComponentList,
  MainEditResult,
  MainElement,
  MainFacts,
} from '@/shared/records/components'

import { frameLabel } from '../assets/describe'
import { ExportMenu } from '../inspector/export-section'
import { type MainView as MainViewState, showPanel, useMode } from '../mode'
import { leaveMain } from './actions'
import {
  type EditMain,
  editMain,
  fetchComponents,
  fetchMain,
  mainSurfaceUrl,
} from './calls'
import { usedIn } from './describe'

/** The writes the main view has landed, which reload its surface and reread the main. */
const written = createStore<{ count: number }>()(() => ({ count: 0 }))

/** The main's inline declarations the inspector edits, each by its label. */
const STYLE_FIELDS = [
  { property: 'background-color', label: 'Fill' },
  { property: 'color', label: 'Text color' },
  { property: 'font-size', label: 'Size' },
  { property: 'font-weight', label: 'Weight' },
  { property: 'padding', label: 'Padding' },
  { property: 'border-radius', label: 'Radius' },
] as const

export interface MainViewProps {
  main: MainViewState
  /** Reads the project's components, for the frames its copies stand in, the API in the app. */
  load?: (project: string) => Promise<BoardComponentList | null>
  /** Leaves the view for the frame it was opened from, `leaveMain` in the app. */
  onDone?: () => void
  /** Shows the inspector holding the main's editor where no panel is on screen, `showPanel` in the app. */
  onEditor?: () => void
}

/**
 * The main view over the canvas: a breadcrumb back to the frame, a live copy
 * per variant, the frames its copies stand in, and Done, which Esc also runs.
 */
export function MainView({
  main,
  load = fetchComponents,
  onDone = () => leaveMain(),
  onEditor = () => showPanel('right'),
}: MainViewProps) {
  // A narrow window or Hide UI keeps the inspector off screen, so the bar offers it.
  const editorHidden = useMode((state) => state.narrow || state.hideUi)
  const origin = useFrameOrigin()
  const theme = useShownTheme()
  const count = useStore(written, (state) => state.count)
  const reloads = useLive((state) =>
    Object.entries(state.reloads).reduce(
      (most, [ref, at]) =>
        ref.startsWith(`${main.project}/`) ? Math.max(most, at) : most,
      0,
    ),
  )
  const entry = useEntry(main, load, count + reloads)
  const url = mainSurfaceUrl(
    origin,
    main.project,
    main.name,
    theme,
    count + reloads,
  )
  const holders = [...(entry?.frames ?? []), ...(entry?.components ?? [])]

  useEffect(() => {
    const leave = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (inField(event.target)) return
      event.preventDefault()
      onDone()
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [onDone])

  return (
    <section
      aria-label={`Main of ${main.name}`}
      className="absolute inset-0 z-[15] flex flex-col bg-background"
    >
      <nav
        aria-label="Breadcrumb"
        className="flex h-11 shrink-0 items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 text-body"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onDone}
            className="min-w-0 shrink truncate rounded-md px-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {frameLabel(main.frame)}
          </button>
          <ChevronRight
            aria-hidden
            className="size-3 shrink-0 text-muted-foreground"
          />
          <span
            aria-current="page"
            className="min-w-0 truncate font-mono font-semibold"
          >
            {main.name}
          </span>
        </div>
        <Popover>
          <PopoverTrigger
            render={<Button variant="ghost" size="sm" className="shrink-0" />}
            disabled={holders.length === 0}
          >
            {holders.length === 0 ? (
              'No copies yet'
            ) : (
              <>
                <span className="max-sm:hidden">Copies </span>
                {usedIn(
                  entry?.frames.length ?? 0,
                  entry?.components.length ?? 0,
                )}
                <span className="max-sm:hidden"> follow every change</span>
              </>
            )}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 p-2">
            <p className="px-1.5 pb-1 text-label text-muted-foreground">
              Used in
            </p>
            <ul className="grid gap-0.5">
              {entry?.frames.map((ref) => (
                <li key={ref} className="truncate px-1.5 py-1">
                  {frameLabel(ref)}
                </li>
              ))}
              {entry?.components.map((name) => (
                <li key={name} className="truncate px-1.5 py-1 font-mono">
                  {name}
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
        {editorHidden ? (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={onEditor}
          >
            Editor
          </Button>
        ) : null}
        <Button size="sm" className="shrink-0" onClick={onDone}>
          Done
        </Button>
      </nav>
      <div className="min-h-0 flex-1 overflow-auto p-8">
        <div className="mx-auto h-full max-w-[960px] overflow-hidden rounded-lg border border-dashed border-muted-foreground/60 bg-card">
          {url === null ? null : (
            <iframe
              src={url}
              title={`${main.name} in each variant`}
              className="size-full border-0"
            />
          )}
        </div>
      </div>
    </section>
  )
}

export interface MainInspectorProps {
  main: MainViewState
  /** Reads the main's elements, the API in the app. */
  load?: (project: string, name: string) => Promise<MainFacts | null>
  /** Writes one element of the main, the API in the app. */
  edit?: (body: EditMain) => Promise<MainEditResult>
}

/**
 * The inspector beside the main view, writing one element's text and inline
 * styles, a refused write kept as a toast until dismissed so Done never drops it.
 */
export function MainInspector({
  main,
  load = fetchMain,
  edit = editMain,
}: MainInspectorProps) {
  const canWrite = useLive((state) => state.canWrite)
  const count = useStore(written, (state) => state.count)
  const facts = useMainFacts(main, load, count)
  const [picked, setPicked] = useState<number | null>(null)
  if (facts === undefined) return null
  if (facts === null) {
    return (
      <p className="px-3 pt-2.5 pb-3 text-muted-foreground">
        The main did not load. Press Done and open it again.
      </p>
    )
  }
  const element =
    facts.elements.find((each) => each.index === picked) ?? facts.elements[0]
  const write = async (change: EditMain['change']) => {
    if (!element) return
    try {
      await edit({
        project: main.project,
        name: main.name,
        index: element.index,
        hash: facts.hash,
        change,
      })
      written.setState((state) => ({ count: state.count + 1 }))
    } catch (error) {
      toast.add({
        title: `${main.name} not saved`,
        description:
          error instanceof BoardWriteError
            ? error.message
            : 'The board could not be reached, so nothing was written.',
        type: 'error',
        timeout: 0,
      })
    }
  }
  const disabled = !canWrite
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <section
        aria-labelledby="inspector-main"
        className="border-b border-sidebar-border px-3 pt-2.5 pb-3"
      >
        <h2
          id="inspector-main"
          className="mb-2 flex items-center gap-1.5 text-xs font-semibold"
        >
          <Component aria-hidden className="size-3 text-muted-foreground" />
          <span>
            <MetaParts
              muted
              parts={[
                <span key="name" className="font-mono">
                  {main.name}
                </span>,
                'main',
              ]}
            />
          </span>
        </h2>
        <dl className="grid gap-1.5 text-xs">
          {facts.variants.length === 0 ? null : (
            <>
              <dt className="text-caption text-muted-foreground">Variants</dt>
              {facts.variants.map((property) => (
                <dd key={property.name}>
                  {property.name}: {property.values.join(', ')}
                </dd>
              ))}
            </>
          )}
          {facts.slots.length === 0 ? null : (
            <>
              <dt className="mt-1 text-caption text-muted-foreground">Slots</dt>
              <dd>
                {facts.slots
                  .map((slot) => (slot === '' ? 'text' : slot))
                  .join(', ')}
              </dd>
            </>
          )}
        </dl>
        <p className="mt-2 leading-[1.45] text-muted-foreground">
          A change here writes the main and reaches every variant and copy.
        </p>
      </section>
      {element ? (
        <section
          aria-labelledby="inspector-main-element"
          className="border-b border-sidebar-border px-3 pt-2.5 pb-3"
        >
          <h2
            id="inspector-main-element"
            className="mb-2 text-xs font-semibold"
          >
            Element
          </h2>
          <ExportMenu
            label="Element to edit"
            shown={element.name}
            value={String(element.index)}
            options={facts.elements.map((each) => ({
              value: String(each.index),
              label: each.name,
            }))}
            onPick={(value) => setPicked(Number(value))}
          />
          <ElementFields
            key={`${element.index}\n${facts.hash}`}
            element={element}
            disabled={disabled}
            write={(change) => void write(change)}
          />
        </section>
      ) : null}
    </div>
  )
}

interface ElementFieldsProps {
  element: MainElement
  disabled: boolean
  write: (change: EditMain['change']) => void
}

/** One element's text, where it holds text alone, and its inline styles, labels above. */
function ElementFields({ element, disabled, write }: ElementFieldsProps) {
  return (
    <>
      {element.text === null ? null : (
        <Field
          label="Text"
          value={element.text}
          disabled={disabled}
          onCommit={(value) => write({ kind: 'text', value })}
        />
      )}
      {STYLE_FIELDS.map(({ property, label }) => (
        <Field
          key={property}
          label={label}
          value={element.style[property] ?? ''}
          placeholder="Not set"
          disabled={disabled}
          onCommit={(value) => write({ kind: 'style', property, value })}
        />
      ))}
    </>
  )
}

interface FieldProps {
  label: string
  value: string
  placeholder?: string
  disabled: boolean
  onCommit: (value: string) => void
}

/** A labeled field writing its value on Enter or on leaving it, and Esc putting it back. */
function Field({ label, value, placeholder, disabled, onCommit }: FieldProps) {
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
    </div>
  )
}

function inField(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  )
}

/** The main's list entry, read again as `version` moves, undefined until it reads. */
function useEntry(
  { project, name }: MainViewState,
  load: (project: string) => Promise<BoardComponentList | null>,
  version: number,
) {
  const [list, setList] = useState<BoardComponentList | null>()
  useEffect(() => {
    let current = true
    void load(project)
      .catch(() => null)
      .then((next) => {
        if (current) setList(next)
      })
    return () => {
      current = false
    }
  }, [project, load, version])
  return list?.components.find((entry) => entry.name === name)
}

/** The main's facts, read again after each write, undefined while the first read runs. */
function useMainFacts(
  { project, name }: MainViewState,
  load: (project: string, name: string) => Promise<MainFacts | null>,
  version: number,
): MainFacts | null | undefined {
  const reloads = useLive((state) =>
    Object.entries(state.reloads).reduce(
      (most, [ref, at]) =>
        ref.startsWith(`${project}/`) ? Math.max(most, at) : most,
      0,
    ),
  )
  const [facts, setFacts] = useState<MainFacts | null | undefined>()
  useEffect(() => {
    let current = true
    void load(project, name)
      .catch(() => null)
      .then((next) => {
        if (current) setFacts(next)
      })
    return () => {
      current = false
    }
  }, [project, name, load, version, reloads])
  return facts
}
