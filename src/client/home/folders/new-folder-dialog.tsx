import { type FormEvent, useId, useRef, useState } from 'react'
import { useStore } from 'zustand'

import { Button } from '@/client/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@/client/components/ui/dialog'
import { Input } from '@/client/components/ui/input'
import type { Structure } from '@/client/live/structure'
import {
  fileProjects,
  focusFolder,
  projectLabel,
  projectStore,
} from '@/client/projects/actions'
import { folderKey } from '@/shared/folders'
import type { ProjectRecord } from '@/shared/records/list'

import { folderNames, nextFolderName } from './entries'

interface NewFolderDialogProps {
  /** The board's projects, of which the ones not archived can be filed. */
  projects: readonly ProjectRecord[]
  /** Stands in for the server's structure routes, as a test's server does. */
  calls: Structure | undefined
}

/**
 * New folder per `new-folder-dialog-960`, opened by `folder.create`: a name
 * and the projects to file, since a folder exists only through its members.
 */
export function NewFolderDialog({ projects, calls }: NewFolderDialogProps) {
  const open = useStore(projectStore, (state) => state.creatingFolder)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => projectStore.setState({ creatingFolder: next })}
    >
      <DialogContent showCloseButton={false} className="gap-3 p-4 sm:max-w-105">
        <DialogTitle className="text-title font-semibold">
          New folder
        </DialogTitle>
        <NewFolderForm projects={projects} calls={calls} />
      </DialogContent>
    </Dialog>
  )
}

interface Refusals {
  name?: string
  projects?: string
}

/** Why the form cannot file yet, per field, read off the values it holds. */
function refusalsOf(
  name: string,
  picked: ReadonlySet<string>,
  taken: readonly string[],
): Refusals {
  const trimmed = name.trim()
  const holder = taken.find((other) => folderKey(other) === folderKey(trimmed))
  return {
    name:
      trimmed === ''
        ? 'Name the folder.'
        : holder
          ? `A folder named ${holder} already exists.`
          : undefined,
    projects:
      picked.size === 0 ? 'Pick a project to file in the folder.' : undefined,
  }
}

/** The dialog's fields, mounted with each open so a second open starts clean. */
function NewFolderForm({ projects, calls }: NewFolderDialogProps) {
  const id = useId()
  const nameField = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const taken = folderNames(projects)
  const [name, setName] = useState(() => nextFolderName(taken))
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const shown = projects
    .filter((project) => !project.archived)
    .toSorted((a, b) =>
      projectLabel(a).localeCompare(projectLabel(b), 'en', {
        sensitivity: 'base',
      }),
    )
  // Errors show once a submit was tried, then follow every change.
  const refusals = tried ? refusalsOf(name, picked, taken) : {}

  const toggle = (project: string) =>
    setPicked((current) => {
      const next = new Set(current)
      if (!next.delete(project)) next.add(project)
      return next
    })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setTried(true)
    const found = refusalsOf(name, picked, taken)
    if (found.name) return nameField.current?.focus()
    if (found.projects) {
      return list.current?.querySelector<HTMLInputElement>('input')?.focus()
    }
    const folder = name.trim()
    setBusy(true)
    const filed = await fileProjects(
      shown
        .filter((project) => picked.has(project.name))
        .map((project) => project.name),
      folder,
      calls,
    )
    setBusy(false)
    if (!filed) return
    projectStore.setState({ creatingFolder: false })
    focusFolder(folderKey(folder))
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
          ref={nameField}
          id={`${id}-name`}
          value={name}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setName(event.currentTarget.value)}
          aria-invalid={refusals.name ? true : undefined}
          aria-describedby={refusals.name ? `${id}-name-error` : undefined}
          className="h-8 px-2.5 text-body"
        />
        {refusals.name ? (
          <p
            id={`${id}-name-error`}
            role="alert"
            className="text-label text-destructive"
          >
            {refusals.name}
          </p>
        ) : null}
      </div>
      <fieldset
        aria-describedby={
          refusals.projects ? `${id}-projects-error` : undefined
        }
        className="grid min-w-0 gap-1.5"
      >
        <legend className="mb-1.5 text-label text-muted-foreground">
          Projects to file
        </legend>
        <ul ref={list} className="grid max-h-60 gap-0.5 overflow-y-auto p-0.5">
          {shown.map((project) => (
            <li
              key={project.name}
              className="flex h-[30px] items-center gap-2 rounded-md px-1.5 hover:bg-accent has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
            >
              <label className="flex min-w-0 flex-1 items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={picked.has(project.name)}
                  onChange={() => toggle(project.name)}
                  className="size-3.5 shrink-0 accent-primary outline-none"
                />
                <span className="truncate">{projectLabel(project)}</span>
              </label>
              {project.group === null ? null : (
                <span className="shrink-0 text-label text-muted-foreground">
                  {project.group}
                </span>
              )}
            </li>
          ))}
        </ul>
        {refusals.projects ? (
          <p
            id={`${id}-projects-error`}
            role="alert"
            className="text-label text-destructive"
          >
            {refusals.projects}
          </p>
        ) : null}
      </fieldset>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button type="submit" aria-busy={busy || undefined}>
          Create folder
        </Button>
      </DialogFooter>
    </form>
  )
}
