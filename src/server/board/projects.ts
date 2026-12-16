import type { Stats } from 'node:fs'
import { cp, mkdir, rename, rm, stat, utimes } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { FrameboardError } from '@/shared/errors'
import { folderKey } from '@/shared/folders'
import { nextFreeName, TITLE_MAX_LENGTH, titledFolder } from '@/shared/names'
import type {
  BoardFile,
  FolderEntry,
  ProjectFile,
} from '@/shared/records/board'
import type { FolderRecord, ProjectRecord } from '@/shared/records/list'

import type { Journal, JournalOptions, ProjectFiling } from './journal'
import { readRecord, withLocks, writeRecord } from './json-record'
import { boardFilePath, boardSpec, folderEntry, withFolder } from './marker'
import { isCopied } from './pages'
import { assertValidName, matchName, resolveProject } from './refs'
import { START_PAGE } from './root'
import {
  emptyProject,
  groupOf,
  listProjects,
  PROJECT_FILE,
  projectSpec,
  readPageOrder,
  scanFolders,
  scanProject,
} from './scan'

export interface AddOptions extends JournalOptions {
  /** The home folder the project starts filed in, none leaving it loose. */
  group?: string
}

/** A new project holding one empty page, filed under `group` when one is given. */
export async function addProject(
  root: string,
  name: string,
  now: Date = new Date(),
  { journal, group }: AddOptions = {},
): Promise<ProjectRecord> {
  assertValidName('project', name)
  await assertFree(root, name)
  const folder = group?.trim() || null
  await recordFolders(root, [folder], now, journal)
  await mkdir(join(root, name, START_PAGE), { recursive: true })
  await writeRecord(join(root, name, PROJECT_FILE), {
    version: 1,
    pages: [START_PAGE],
    createdAt: now.toISOString(),
    ...(folder ? { group: folder } : {}),
  })
  await journal?.created(join(root, name))
  return scanProject(root, name)
}

export async function renameProject(
  root: string,
  name: string,
  newName: string,
  { journal }: JournalOptions = {},
): Promise<ProjectRecord> {
  const project = await resolveProject(root, name)
  assertValidName('project', newName)
  await assertFree(root, newName, project.name)
  const renamed = join(root, newName)
  if (journal) await journal.moved(project.path, renamed)
  else await rename(project.path, renamed)
  return scanProject(root, newName)
}

/**
 * Sets a project's title and moves its folder to the name made from it. The
 * title goes in under the old folder before the move, so undo reverses them in
 * turn.
 */
export async function retitleProject(
  root: string,
  name: string,
  title: string,
  { journal }: JournalOptions = {},
): Promise<ProjectRecord> {
  const project = await resolveProject(root, name)
  const path = join(project.path, PROJECT_FILE)
  const trimmed = title.trim()
  if (trimmed.length > TITLE_MAX_LENGTH) {
    throw new FrameboardError(
      'invalid-name',
      `A project title holds at most ${TITLE_MAX_LENGTH} characters.`,
      { title: trimmed },
    )
  }
  await keepingTimes([path], (keep) =>
    withLocks([path], async () => {
      const file = await readRecord(path, {
        ...projectSpec,
        empty: emptyProject,
      })
      const { title: _title, ...rest } = file
      const next = trimmed === '' ? rest : { ...rest, title: trimmed }
      const before = filingOf(file)
      const after = filingOf(next)
      if (isSameFiling(before, after)) return
      await keep(path)
      await writeRecord(path, next)
      journal?.project(path, before, after)
    }),
  )
  const moved = titledFolder(project.name, trimmed, await listProjects(root))
  if (moved === project.name) return scanProject(root, project.name)
  const target = join(root, moved)
  if (journal) await journal.moved(project.path, target)
  else await rename(project.path, target)
  return scanProject(root, moved)
}

/**
 * A copy of the project under the next free name, without its notes, and
 * stamped as made `now`.
 */
export async function duplicateProject(
  root: string,
  name: string,
  now: Date = new Date(),
  { journal }: JournalOptions = {},
): Promise<ProjectRecord> {
  const source = await resolveProject(root, name)
  const file = await readRecord(join(source.path, PROJECT_FILE), {
    ...projectSpec,
    empty: emptyProject,
  })
  const copy = nextFreeName(source.name, await listProjects(root))
  const copyPath = join(root, copy)
  await cp(source.path, copyPath, {
    recursive: true,
    errorOnExist: true,
    force: false,
    filter: (path) => isCopied(basename(path)),
  })
  const { archived: _archived, ...kept } = file
  await writeRecord(join(copyPath, PROJECT_FILE), {
    ...kept,
    createdAt: now.toISOString(),
  })
  await journal?.created(copyPath)
  return scanProject(root, copy)
}

/** Deletes a project, recording the folder it leaves so an emptied one stays. */
export async function deleteProject(
  root: string,
  name: string,
  { journal, now = new Date() }: FilingOptions = {},
): Promise<{ deleted: string }> {
  const project = await resolveProject(root, name)
  const { group, archived } = await readPageOrder(project.path)
  await recordFolders(root, [archived ? null : group], now, journal)
  return removeProject(root, project.name, { journal })
}

/** Deletes a project and leaves the folder records alone. */
export async function removeProject(
  root: string,
  name: string,
  { journal }: JournalOptions = {},
): Promise<{ deleted: string }> {
  const project = await resolveProject(root, name)
  if (journal) await journal.removed(project.path)
  else await rm(project.path, { recursive: true, force: true })
  return { deleted: project.name }
}

/** What one filing sets: a folder, `null` taking the project out of one, or the archive flag. */
export type Filing = { group: string | null } | { archived: boolean }

export interface FilingOptions extends JournalOptions {
  /** When a folder the write first records was made, the present unless a test names it. */
  now?: Date
}

/**
 * Files projects at once, recording the folder they go into and each they
 * leave, so a folder outlives its last project.
 */
export async function fileProjects(
  root: string,
  names: string[],
  filing: Filing,
  { journal, now = new Date() }: FilingOptions = {},
): Promise<ProjectRecord[]> {
  return writeFiling(
    root,
    names,
    filing,
    (held, changed) => unrecorded(held, foldersReached(changed, filing), now),
    { journal },
  )
}

/** The board's folders as a filing finds them: the board file, and every folder it and the projects name. */
export interface HeldFolders {
  file: BoardFile
  listed: readonly FolderRecord[]
}

/** One folder's entry as a write leaves it, undefined taking it out. */
export interface FolderChange {
  name: string
  entry: FolderEntry | undefined
}

/**
 * Files projects and writes the folder entries `foldersAfter` answers for the
 * project files that change, under every file's lock, refusing all on one that
 * does not parse and keeping the times, since a filing must not move the Edited sort.
 */
export async function writeFiling(
  root: string,
  names: readonly string[],
  filing: Filing,
  foldersAfter: (
    held: HeldFolders,
    changed: readonly ProjectFile[],
  ) => FolderChange[],
  { journal }: JournalOptions = {},
): Promise<ProjectRecord[]> {
  const projects = await Promise.all(
    names.map((name) => resolveProject(root, name)),
  )
  const paths = [
    ...new Set(projects.map((project) => join(project.path, PROJECT_FILE))),
  ]
  await keepingTimes(paths, (keep) =>
    withLocks([...paths, boardFilePath(root)], async () => {
      const held = await heldFolders(root)
      const files = await Promise.all(
        paths.map(async (path) => {
          const file = await readRecord(path, {
            ...projectSpec,
            empty: emptyProject,
          })
          return { path, file, next: filed(file, filing) }
        }),
      )
      const changed = files.filter(
        ({ file, next }) => !isSameFiling(filingOf(file), filingOf(next)),
      )
      const folders = foldersAfter(
        held,
        changed.map(({ file }) => file),
      )
      for (const { path, file, next } of changed) {
        await keep(path)
        await writeRecord(path, next)
        journal?.project(path, filingOf(file), filingOf(next))
      }
      await writeFolders(root, held.file, folders, journal)
    }),
  )
  return Promise.all(projects.map((project) => scanProject(root, project.name)))
}

/** The folder each changed project leaves, an archived one standing in none, and the one it goes into. */
export function foldersReached(
  changed: readonly ProjectFile[],
  filing: Filing,
): (string | null)[] {
  if (changed.length === 0) return []
  const left = changed.map((file) =>
    file.archived === true ? null : groupOf(file.group),
  )
  return 'group' in filing ? [...left, groupOf(filing.group)] : left
}

/**
 * An entry for each folder named that the board file lacks, made when its
 * first project was, or at `now` where no time says.
 */
export function unrecorded(
  { file, listed }: HeldFolders,
  names: readonly (string | null)[],
  now: Date,
): FolderChange[] {
  const changes = new Map<string, FolderChange>()
  for (const name of names) {
    if (name === null || folderEntry(file, name)) continue
    const key = folderKey(name)
    if (changes.has(key)) continue
    const held = listed.find((folder) => folderKey(folder.name) === key)
    const entry = {
      name: held?.name ?? name,
      createdAt: held?.createdAt ?? now.toISOString(),
    }
    changes.set(key, { name: entry.name, entry })
  }
  return [...changes.values()]
}

/** Records each folder named that the board file lacks, beside a write that moves no project file. */
async function recordFolders(
  root: string,
  names: readonly (string | null)[],
  now: Date,
  journal?: Journal,
): Promise<void> {
  if (names.every((name) => name === null)) return
  await withLocks([boardFilePath(root)], async () => {
    const held = await heldFolders(root)
    await writeFolders(root, held.file, unrecorded(held, names, now), journal)
  })
}

async function heldFolders(root: string): Promise<HeldFolders> {
  const file = await readRecord(boardFilePath(root), boardSpec)
  return { file, listed: await scanFolders(root, file) }
}

/** Writes each folder's entry into the board file as one write, under its lock, and nothing where every entry stands. */
async function writeFolders(
  root: string,
  file: BoardFile,
  changes: readonly FolderChange[],
  journal?: Journal,
): Promise<void> {
  const path = boardFilePath(root)
  let next = file
  const written = changes.flatMap(({ name, entry }) => {
    const before = folderEntry(next, name)
    if (isDeepStrictEqual(before, entry)) return []
    next = withFolder(next, name, entry)
    return [{ name, before, after: entry }]
  })
  if (written.length === 0) return
  await writeRecord(path, next)
  for (const { name, before, after } of written) {
    journal?.folder(path, name, before, after)
  }
}

function filed(file: ProjectFile, filing: Filing): ProjectFile {
  const { group, archived, ...rest } = file
  if ('group' in filing) {
    const name = filing.group?.trim()
    return {
      ...rest,
      ...(name ? { group: name } : {}),
      ...(archived === undefined ? {} : { archived }),
    }
  }
  return {
    ...rest,
    ...(group === undefined ? {} : { group }),
    ...(filing.archived ? { archived: true } : {}),
  }
}

/** The hand-written keys a project file holds, leaving out the ones it lacks. */
export function filingOf(file: ProjectFile): ProjectFiling {
  const off = isRecord(file.checks) ? file.checks.off : undefined
  return {
    ...(file.group === undefined ? {} : { group: file.group }),
    ...(file.archived === undefined ? {} : { archived: file.archived }),
    ...(file.title === undefined ? {} : { title: file.title }),
    ...(off === undefined ? {} : { off }),
  }
}

function isSameFiling(a: ProjectFiling, b: ProjectFiling): boolean {
  return (
    a.group === b.group &&
    a.archived === b.archived &&
    a.title === b.title &&
    isDeepStrictEqual(a.off, b.off)
  )
}

/** What a rule switch answers: the project and every rule id it now turns off. */
export interface ProjectRules {
  project: string
  off: string[]
}

/**
 * Turns a rule off or on in `checks.off` under the file's lock, refusing a
 * `checks` that is no object, and puts the times back as a filing does.
 */
export async function setProjectRule(
  root: string,
  name: string,
  rule: string,
  off: boolean,
  { journal }: JournalOptions = {},
): Promise<ProjectRules> {
  const project = await resolveProject(root, name)
  const path = join(project.path, PROJECT_FILE)
  return keepingTimes([path], (keep) =>
    withLocks([path], async () => {
      const file = await readRecord(path, {
        ...projectSpec,
        empty: emptyProject,
      })
      if (file.checks !== undefined && !isRecord(file.checks)) {
        throw new FrameboardError(
          'project-file-invalid',
          `${project.name}/${PROJECT_FILE} holds a checks value that is not an object. Make it an object and turn the rule off again.`,
          { project: project.name },
        )
      }
      const stored = filingOf(file).off
      const list = isRuleList(stored) ? stored : []
      const next = off
        ? list.includes(rule)
          ? list
          : [...list, rule]
        : list.filter((each) => each !== rule)
      if (next.length !== list.length) {
        const written = withOff(file, next.length === 0 ? undefined : next)
        await keep(path)
        await writeRecord(path, written)
        journal?.project(path, filingOf(file), filingOf(written))
      }
      return { project: project.name, off: next }
    }),
  )
}

/**
 * `file` with `checks.off` set or removed, dropping a `checks` it empties so
 * off and on leaves no empty object.
 */
export function withOff(file: ProjectFile, off: unknown): ProjectFile {
  if (
    off === undefined &&
    !(isRecord(file.checks) && file.checks.off !== undefined)
  ) {
    return file
  }
  const { off: _off, ...kept } = isRecord(file.checks) ? file.checks : {}
  const checks = off === undefined ? kept : { ...kept, off }
  if (Object.keys(checks).length > 0) return { ...file, checks }
  const { checks: _checks, ...rest } = file
  return rest
}

function isRuleList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'string')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Runs `run` and puts back the times the scanner reads as the last edit. The
 * folder's time is read before the lock, which moves it, and restored only if
 * no writer ran in between, so that writer keeps its Edited time.
 */
export async function keepingTimes<T>(
  files: string[],
  run: (keep: (file: string) => Promise<void>) => Promise<T>,
  land: (file: string) => string = (file) => file,
): Promise<T> {
  const before = new Map(
    await Promise.all(
      files.map(
        async (file) =>
          [
            file,
            {
              file: await stat(file).catch(() => undefined),
              folder: await stat(dirname(file)).catch(() => undefined),
            },
          ] as const,
      ),
    ),
  )
  const kept = new Map<string, Stats>()
  const keep = async (file: string) => {
    const time = await stat(file).catch(() => undefined)
    if (time && !kept.has(file)) kept.set(file, time)
  }
  const put = (path: string, time: Stats) =>
    utimes(path, time.atimeMs / 1000, time.mtimeMs / 1000).catch(() => {})
  try {
    return await run(keep)
  } finally {
    await Promise.all(
      [...kept].map(async ([file, time]) => {
        const at = land(file)
        await put(at, time)
        const { file: was, folder } = before.get(file) ?? {}
        if (folder && was?.mtimeMs === time.mtimeMs) {
          await put(dirname(at), folder)
        }
      }),
    )
  }
}

/** Throws `name-taken` when another project holds `name` in any case. */
async function assertFree(
  root: string,
  name: string,
  self?: string,
): Promise<void> {
  const taken = matchName(
    (await listProjects(root)).filter((project) => project !== self),
    name,
  )
  if (taken) {
    throw new FrameboardError(
      'name-taken',
      `The board already has a project ${taken}.`,
      { name, taken },
    )
  }
}
