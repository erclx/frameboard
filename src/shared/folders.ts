import type { FolderRecord, ListResult, ProjectRecord } from './records/list'

/**
 * The key a project's group files under on home, trimmed and lowercased, so
 * two spellings differing in case or surrounding space are one folder. Home
 * and `publish --group` both read a folder through it.
 */
export function folderKey(group: string): string {
  return group.trim().toLowerCase()
}

/**
 * Every folder on a board by name: each recorded one, then each an unarchived
 * project names that no record holds, made when its first project was.
 */
export function foldersOf(
  recorded: readonly FolderRecord[],
  projects: readonly Pick<ProjectRecord, 'group' | 'archived' | 'createdAt'>[],
): FolderRecord[] {
  const folders = new Map<string, FolderRecord>()
  for (const folder of recorded) {
    const key = folderKey(folder.name)
    if (!folders.has(key)) folders.set(key, folder)
  }
  const held = new Set(folders.keys())
  for (const { group, archived, createdAt } of projects) {
    if (group === null || archived) continue
    const key = folderKey(group)
    if (held.has(key)) continue
    const found = folders.get(key)
    folders.set(key, {
      name: found?.name ?? group,
      createdAt: earliest(found?.createdAt ?? null, createdAt),
    })
  }
  return [...folders.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
      (a.name < b.name ? -1 : 1),
  )
}

/** A list's folders, taken off its projects on one that names none, as an older Frameboard's and a published copy's do. */
export function listedFolders({
  projects,
  folders,
}: Pick<ListResult, 'projects' | 'folders'>): readonly FolderRecord[] {
  return folders ?? foldersOf([], projects)
}

function earliest(a: string | null, b: string | null): string | null {
  if (a === null || b === null) return a ?? b
  return Date.parse(a) <= Date.parse(b) ? a : b
}
