import { folderKey, listedFolders } from '@/shared/folders'
import type {
  FolderRecord,
  ListResult,
  ProjectRecord,
} from '@/shared/records/list'

import { folderPin } from '../pins'
import type { Compare, Sortable } from '../sort'

/** One folder on home, holding every project whose group reads as its key, or none. */
export interface HomeFolder {
  /** The group trimmed and lowercased, so two spellings differing in case are one folder. */
  key: string
  /** The spelling the folder shows, as it was recorded, else its first member's. */
  name: string
  /** In the order home shows projects. */
  projects: ProjectRecord[]
  /** The newest edit of any member, or when an empty folder was made, null where nothing says. */
  modifiedAt: string | null
}

export type HomeEntry =
  | { kind: 'project'; project: ProjectRecord }
  | { kind: 'folder'; folder: HomeFolder }

interface EntryOptions {
  pins?: ReadonlySet<string>
  /** The board's folders, the empty ones among them. */
  folders?: readonly FolderRecord[]
  /** The order the projects came in, which places an empty folder. Absent, each sits last. */
  compare?: Compare
}

/**
 * Home's cards in shown order, a folder standing where its first member would,
 * an empty one where its own name and time would, and either rising with the
 * pinned when it is pinned or holds one.
 */
export function homeEntries(
  projects: readonly ProjectRecord[],
  { pins = new Set(), folders: listed = [], compare }: EntryOptions = {},
): HomeEntry[] {
  const names = new Map(
    listed.map((folder) => [folderKey(folder.name), folder.name]),
  )
  const entries: HomeEntry[] = []
  const folders = new Map<string, HomeFolder>()
  for (const project of projects) {
    if (project.group === null) {
      entries.push({ kind: 'project', project })
      continue
    }
    const key = folderKey(project.group)
    const folder = folders.get(key)
    if (folder) {
      folder.projects.push(project)
      if (project.modifiedAt > (folder.modifiedAt ?? '')) {
        folder.modifiedAt = project.modifiedAt
      }
      continue
    }
    const made: HomeFolder = {
      key,
      name: names.get(key) ?? project.group,
      projects: [project],
      modifiedAt: project.modifiedAt,
    }
    folders.set(key, made)
    entries.push({ kind: 'folder', folder: made })
  }
  // Projects come pinned first, so only a pinned folder moves.
  const pinned = entries.filter((entry) => pinnedEntry(entry, pins))
  const rest = entries.filter((entry) => !pinnedEntry(entry, pins))
  for (const { name, createdAt } of listed) {
    const key = folderKey(name)
    if (folders.has(key)) continue
    const folder = { key, name, projects: [], modifiedAt: createdAt }
    const entry: HomeEntry = { kind: 'folder', folder }
    place(entry, pinnedEntry(entry, pins) ? pinned : rest, compare)
  }
  return [...pinned, ...rest]
}

/** Puts an empty folder before the first card the order sorts after it. */
function place(entry: HomeEntry, among: HomeEntry[], compare?: Compare): void {
  const at = compare
    ? among.findIndex((other) => compare(leadOf(entry), leadOf(other)) < 0)
    : -1
  among.splice(at === -1 ? among.length : at, 0, entry)
}

/** What an entry is ordered by: its project, a folder's first member, or an empty folder itself. */
function leadOf(entry: HomeEntry): Sortable {
  if (entry.kind === 'project') return entry.project
  const { name, projects, modifiedAt } = entry.folder
  return (
    projects[0] ?? {
      name,
      title: null,
      modifiedAt: modifiedAt ?? new Date(0).toISOString(),
      createdAt: modifiedAt,
    }
  )
}

/** Whether an entry sits with the pinned: a pinned project, or a folder pinned or holding one. */
export function pinnedEntry(
  entry: HomeEntry,
  pins: ReadonlySet<string>,
): boolean {
  return entry.kind === 'project'
    ? pins.has(entry.project.name)
    : pins.has(folderPin(entry.folder.key)) ||
        entry.folder.projects.some((project) => pins.has(project.name))
}

/** The name of every folder on the board, by name, for a menu offering where to file a project. */
export function folderNames(
  board: Pick<ListResult, 'projects' | 'folders'> | null,
): string[] {
  return board ? listedFolders(board).map((folder) => folder.name) : []
}

/** The member count as a folder's card and row print it. */
export function countOf(folder: HomeFolder): string {
  const count = folder.projects.length
  if (count === 0) return 'No projects'
  return count === 1 ? '1 project' : `${count} projects`
}

/** The first of `Folder`, `Folder 2`, and on that no folder holds in any case. */
export function nextFolderName(taken: readonly string[]): string {
  const keys = new Set(taken.map(folderKey))
  for (let count = 1; ; count += 1) {
    const name = count === 1 ? 'Folder' : `Folder ${count}`
    if (!keys.has(folderKey(name))) return name
  }
}
