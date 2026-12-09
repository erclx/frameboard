import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { useStore } from 'zustand'

import { Button } from '@/client/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/client/components/ui/dialog'
import { Input } from '@/client/components/ui/input'
import { toast } from '@/client/components/ui/toast'
import { BoardWriteError } from '@/client/live/write'
import type {
  BoardComponentList,
  ComponentAddResult,
} from '@/shared/records/components'

import {
  selectElement,
  type SelectionStore,
  selectionStore,
} from '../selection'
import { createDialogStore, type CreateTarget } from './actions'
import { type CreateComponent, createComponent, fetchComponents } from './calls'
import { nameRefusal, suggestName } from './describe'

export interface CreateComponentDialogProps {
  /** Reads the project's components, whose names are taken, the API in the app. */
  load?: (project: string) => Promise<BoardComponentList | null>
  /** Makes the main, the API in the app. */
  create?: (body: CreateComponent) => Promise<ComponentAddResult>
  selection?: SelectionStore
  /** Says the main was made, a toast by default. */
  notify?: (result: ComponentAddResult) => void
}

/**
 * Create component's name dialog, open on the element `component.create`
 * named. It asks the name before anything is written, since the name becomes
 * the tag every copy holds, and refuses one no tag may take inline.
 */
export function CreateComponentDialog(props: CreateComponentDialogProps) {
  const target = useStore(createDialogStore, (state) => state.target)
  const close = () => createDialogStore.setState({ target: null })
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent showCloseButton={false} className="gap-3 p-4 sm:max-w-90">
        <DialogTitle className="text-title font-semibold">
          Create component
        </DialogTitle>
        <DialogDescription>
          Saves this element as a component in assets/components/ and turns it
          into the first copy.
        </DialogDescription>
        {target ? (
          <CreateForm
            key={`${target.key.frame}\n${target.key.index}\n${target.key.hash}`}
            target={target}
            onDone={close}
            {...props}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

interface CreateFormProps extends CreateComponentDialogProps {
  target: CreateTarget
  onDone: () => void
}

/** The dialog's field, mounted with each open so a second open starts clean. */
function CreateForm({
  target,
  onDone,
  load = fetchComponents,
  create = createComponent,
  selection = selectionStore,
  notify = announce,
}: CreateFormProps) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [project = ''] = target.key.frame.split('/')
  const taken = useTakenNames(project, load)
  const [name, setName] = useState(() => suggestName(target.label, []))
  const [tried, setTried] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Errors show once Create was pressed, then follow every change.
  const refusal = refused ?? (tried ? nameRefusal(name, taken) : null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setTried(true)
    setRefused(null)
    if (nameRefusal(name, taken) !== null) return field.current?.focus()
    setBusy(true)
    try {
      const result = await create({
        ref: target.key.frame,
        index: target.key.index,
        hash: target.key.hash,
        name: name.trim(),
      })
      selectElement(selection, target.page, {
        frame: result.ref,
        index: result.index,
        hash: result.hash,
      })
      onDone()
      notify(result)
    } catch (error) {
      setRefused(
        error instanceof BoardWriteError
          ? error.message
          : 'The board could not be reached, so nothing was written.',
      )
      field.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="contents"
    >
      <div className="grid gap-1.5">
        <label
          htmlFor={`${id}-name`}
          className="text-label text-muted-foreground"
        >
          Name
        </label>
        <Input
          ref={field}
          id={`${id}-name`}
          value={name}
          spellCheck={false}
          autoComplete="off"
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setName(event.currentTarget.value)
            setRefused(null)
          }}
          aria-invalid={refusal ? true : undefined}
          aria-describedby={`${id}-name-hint${refusal ? ` ${id}-name-error` : ''}`}
          className="h-8 px-2.5 font-mono text-body"
        />
        <p id={`${id}-name-hint`} className="text-label text-muted-foreground">
          Every copy is written as this tag, lowercase with a hyphen.
        </p>
        {refusal ? (
          <p
            id={`${id}-name-error`}
            role="alert"
            className="text-label text-destructive"
          >
            {refusal}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button type="submit" aria-busy={busy || undefined}>
          {busy ? 'Creating…' : 'Create'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** The names the project's mains hold, empty until the list reads. */
function useTakenNames(
  project: string,
  load: (project: string) => Promise<BoardComponentList | null>,
): string[] {
  const [taken, setTaken] = useState<string[]>([])
  useEffect(() => {
    let current = true
    void load(project)
      .catch(() => null)
      .then((list) => {
        if (!current || !list) return
        setTaken(
          list.components
            .filter((entry) => !entry.orphaned)
            .map((entry) => entry.name),
        )
      })
    return () => {
      current = false
    }
  }, [project, load])
  return taken
}

function announce(result: ComponentAddResult): void {
  toast.add({
    title: `Made ${result.name}`,
    description:
      result.dropped.length === 0
        ? 'The element is now its first copy. Place more from the Assets tab.'
        : `The element is now its first copy. These rules styled it from outside, so the component leaves them out: ${result.dropped.join(', ')}.`,
    type: result.dropped.length === 0 ? 'success' : 'warning',
  })
}
