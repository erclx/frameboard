import { ArrowUp, Folder, LayoutDashboard } from 'lucide-react'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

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
import { BoardWriteError } from '@/client/live/write'
import type { BrowsedPath, Servers } from '@/client/servers/servers'
import { isValidName } from '@/shared/names'

/** Open folder opens what is picked, and New board always makes a board folder inside it. */
export type FolderDialogMode = 'open' | 'new'

/** The board folder name a populated pick or a new board starts with. */
export const DEFAULT_BOARD_NAME = 'Frameboard'

const NAME_RULE =
  'Use letters, digits, dots, dashes, and underscores, starting with a letter or digit'

interface OpenFolderDialogProps {
  mode: FolderDialogMode | null
  onClose: () => void
  calls: Servers
}

/**
 * Open folder and New board, one folder browser over `/api/boards/browse`.
 * Open folder asks a board folder name only for a folder holding other
 * files, and New board asks it always, so a board never mixes with them.
 */
export function OpenFolderDialog({
  mode,
  onClose,
  calls,
}: OpenFolderDialogProps) {
  const popup = useRef<HTMLDivElement>(null)
  return (
    <Dialog
      open={mode !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {/* Top-anchored, since it grows once its list arrives. The popup takes focus,
          since the first control while loading would be Cancel. */}
      <DialogContent
        ref={popup}
        anchor="top"
        initialFocus={popup}
        showCloseButton={false}
        className="gap-3 p-4 sm:max-w-120"
      >
        <DialogTitle className="text-title font-semibold">
          {mode === 'new' ? 'New board' : 'Open folder'}
        </DialogTitle>
        <DialogDescription className="text-body text-muted-foreground">
          {mode === 'new'
            ? 'Pick where the board folder goes.'
            : 'Pick a folder to open as a board.'}
        </DialogDescription>
        {mode === null ? null : <FolderForm mode={mode} calls={calls} />}
      </DialogContent>
    </Dialog>
  )
}

interface Listing {
  shown: BrowsedPath | null
  loading: boolean
  /** Why the last browse failed, shown in place of the list. */
  failed: string | null
}

/** The dialog's browser and fields, mounted with each open so a second open starts clean. */
function FolderForm({
  mode,
  calls,
}: {
  mode: FolderDialogMode
  calls: Servers
}) {
  const id = useId()
  const nameField = useRef<HTMLInputElement>(null)
  const [listing, setListing] = useState<Listing>({
    shown: null,
    loading: true,
    failed: null,
  })
  const [name, setName] = useState(DEFAULT_BOARD_NAME)
  const [nameError, setNameError] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const asked = useRef(0)

  /** Reads a folder into the list, dropping an answer a later read or the close overtook. */
  const read = (path: string | undefined, ticket: number) =>
    calls.browse(path).then(
      (shown) => {
        if (ticket !== asked.current) return
        setListing({ shown, loading: false, failed: null })
        setFailed(null)
      },
      (error: unknown) => {
        if (ticket !== asked.current) return
        setListing((current) => ({
          ...current,
          loading: false,
          failed: messageOf(error),
        }))
      },
    )
  const browse = (path?: string) => {
    setListing((current) => ({ ...current, loading: true, failed: null }))
    void read(path, ++asked.current)
  }
  // Read once on open, from the home folder, which the first state already shows as loading.
  useEffect(() => {
    const stale = asked
    void read(undefined, ++stale.current)
    return () => {
      stale.current++
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per open, which mounts this form afresh
  }, [])

  const { shown, loading } = listing
  const needsName =
    mode === 'new' ||
    (shown !== null && shown.board === null && shown.populated)
  // A folder inside a board reads as one of its projects, so New board holds back there.
  const insideBoard =
    mode === 'new' && shown !== null && shown.board === shown.path

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || shown === null || loading || insideBoard) return
    const typed = name.trim()
    if (needsName) {
      const refusal = nameRefusal(typed)
      setNameError(refusal)
      if (refusal) return nameField.current?.focus()
    }
    setBusy(true)
    setFailed(null)
    try {
      await calls.openFolder(shown.path, needsName ? typed : undefined)
    } catch (error) {
      setBusy(false)
      if (needsName && error instanceof BoardWriteError) {
        if (error.code === 'root-populated') {
          setNameError(
            `${typed} already holds other files. Pick a new folder name`,
          )
          return nameField.current?.focus()
        }
        if (error.code === 'invalid-name') {
          setNameError(NAME_RULE)
          return nameField.current?.focus()
        }
      }
      setFailed(messageOf(error))
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="contents"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Up one folder"
          disabled={!shown?.parent || loading}
          onClick={() => browse(shown?.parent ?? undefined)}
        >
          <ArrowUp aria-hidden />
        </Button>
        <p
          className="min-w-0 flex-1 text-body break-all text-muted-foreground"
          aria-live="polite"
        >
          {shown ? tilde(shown.path, shown.home) : 'Reading folders…'}
        </p>
      </div>
      <FolderList
        listing={listing}
        onEnter={(path) => browse(path)}
        onRetry={() => browse(shown?.path)}
      />
      {insideBoard ? (
        <p className="text-body text-muted-foreground">
          This folder is a board already, so a new board cannot go inside it.
          Pick another folder.
        </p>
      ) : mode === 'open' && shown?.board ? (
        <p className="text-body text-muted-foreground">
          {shown.board === shown.path
            ? 'This folder is a board, so Open opens it.'
            : `This folder keeps its board in ${shown.board.slice(shown.path.length + 1)}, so Open opens that.`}
        </p>
      ) : null}
      {needsName ? (
        <div className="grid gap-1.5">
          <label
            htmlFor={`${id}-name`}
            className="text-label text-muted-foreground"
          >
            Board folder name
          </label>
          <Input
            ref={nameField}
            id={`${id}-name`}
            value={name}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.currentTarget.value)}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={`${id}-name-hint${nameError ? ` ${id}-name-error` : ''}`}
            className="h-8 px-2.5 text-body"
          />
          <p
            id={`${id}-name-hint`}
            className="text-label text-muted-foreground"
          >
            {mode === 'new'
              ? 'The board goes in a new folder by this name.'
              : 'This folder holds other files, so the board goes in a new folder inside it.'}
          </p>
          {nameError ? (
            <p
              id={`${id}-name-error`}
              role="alert"
              className="text-label text-destructive"
            >
              {nameError}
            </p>
          ) : null}
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="text-label text-destructive">
          {failed}
        </p>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          aria-busy={busy || undefined}
          aria-disabled={shown === null || loading || insideBoard || undefined}
        >
          {busy ? 'Opening…' : mode === 'new' ? 'Create board' : 'Open'}
        </Button>
      </DialogFooter>
    </form>
  )
}

function FolderList({
  listing,
  onEnter,
  onRetry,
}: {
  listing: Listing
  onEnter: (path: string) => void
  onRetry: () => void
}) {
  const { shown, loading, failed } = listing
  if (failed) {
    return (
      <div className="grid justify-items-start gap-2 rounded-lg border border-border p-3">
        <p role="alert" className="text-body text-destructive">
          {failed}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    )
  }
  return (
    <div
      aria-busy={loading || undefined}
      className="grid h-64 content-start overflow-y-auto rounded-lg border border-border p-1 aria-busy:opacity-60"
    >
      {shown && shown.folders.length === 0 ? (
        <p className="p-2 text-body text-muted-foreground">
          No folders inside this one. Open it, or go up a folder.
        </p>
      ) : (
        <ul aria-label="Folders" className="grid gap-0.5">
          {shown?.folders.map((folder) => (
            <li key={folder.path}>
              <button
                type="button"
                onClick={() => onEnter(folder.path)}
                className="flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-left text-body outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {folder.board ? (
                  <LayoutDashboard
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                ) : (
                  <Folder
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                )}
                <span className="truncate">{folder.name}</span>
                {folder.board ? (
                  <span className="ml-auto shrink-0 text-label font-normal text-muted-foreground">
                    Board
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown?.truncated ? (
        <p className="p-2 text-label text-muted-foreground">
          Showing the first {shown.folders.length} folders
        </p>
      ) : null}
    </div>
  )
}

/** Why a typed board folder name cannot be used, or null when it can. */
function nameRefusal(typed: string): string | null {
  if (typed === '') return 'Name the board folder'
  if (!isValidName(typed)) return NAME_RULE
  return null
}

function tilde(path: string, home: string): string {
  return path === home || path.startsWith(`${home}/`)
    ? `~${path.slice(home.length)}`
    : path
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
