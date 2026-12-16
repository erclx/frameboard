import { join } from 'node:path'

import { FrameboardError } from '@/shared/errors'
import { folderKey } from '@/shared/folders'
import type { FolderRecord } from '@/shared/records/list'

import type { JournalOptions } from './journal'
import { folderEntry } from './marker'
import {
  deleteProject,
  type FilingOptions,
  foldersReached,
  type HeldFolders,
  removeProject,
  unrecorded,
  writeFiling,
} from './projects'
import { resolveProject } from './refs'
import { listProjects, readPageOrder } from './scan'

/** A new folder, empty or holding the projects named, refused where a folder has the name in any case. */
export async function addFolder(
  root: string,
  name: string,
  projects: readonly string[] = [],
  { journal, now = new Date() }: FilingOptions = {},
): Promise<FolderRecord> {
  const folder = { name: validName(name), createdAt: now.toISOString() }
  const filing = { group: folder.name }
  await writeFiling(
    root,
    projects,
    filing,
    (held, changed) => {
      assertFree(held, folder.name)
      const left = foldersReached(changed, filing).filter(
        (each) => each !== folder.name,
      )
      return [
        ...unrecorded(held, left, now),
        { name: folder.name, entry: folder },
      ]
    },
    { journal },
  )
  return folder
}

/** Renames a folder and every project in it, archived ones too, keeping the time it was made. */
export async function renameFolder(
  root: string,
  folder: string,
  newName: string,
  { journal, now = new Date() }: FilingOptions = {},
): Promise<FolderRecord> {
  const name = validName(newName)
  let renamed: FolderRecord = { name, createdAt: null }
  await writeFiling(
    root,
    await membersOf(root, [folder]),
    { group: name },
    (held) => {
      const listed = findFolder(held, folder)
      assertFree(held, name, folder)
      const createdAt = listed.createdAt ?? now.toISOString()
      renamed = { name, createdAt }
      const entry = { ...folderEntry(held.file, folder), name, createdAt }
      return folderKey(folder) === folderKey(name)
        ? [{ name, entry }]
        : [
            { name: listed.name, entry: undefined },
            { name, entry },
          ]
    },
    { journal },
  )
  return renamed
}

/**
 * Takes folders off the board, deleting the projects `deleted` names and
 * taking every other project in those folders out, so none names a folder
 * that is gone.
 */
export async function removeFolders(
  root: string,
  folders: readonly string[],
  deleted: readonly string[] = [],
  { journal }: JournalOptions = {},
): Promise<{ removed: string[]; deleted: string[] }> {
  const gone = await Promise.all(
    [...new Set(deleted)].map(
      async (name) => (await resolveProject(root, name)).name,
    ),
  )
  const members = await membersOf(root, folders)
  const kept = members.filter((name) => !gone.includes(name))
  let removed: string[] = []
  await writeFiling(
    root,
    kept,
    { group: null },
    (held) => {
      removed = [
        ...new Set(folders.map((folder) => findFolder(held, folder).name)),
      ]
      return removed.map((name) => ({ name, entry: undefined }))
    },
    { journal },
  )
  for (const name of gone) {
    // One from another folder leaves that folder standing, as a delete alone does.
    const remove = members.includes(name) ? removeProject : deleteProject
    await remove(root, name, { journal })
  }
  return { removed, deleted: gone }
}

/** Every project filed in the folders named, archived ones included, by name. */
export async function membersOf(
  root: string,
  folders: readonly string[],
): Promise<string[]> {
  const keys = new Set(folders.map(folderKey))
  const projects = await Promise.all(
    (await listProjects(root)).map(async (name) => ({
      name,
      group: (await readPageOrder(join(root, name))).group,
    })),
  )
  return projects
    .filter(({ group }) => group !== null && keys.has(folderKey(group)))
    .map(({ name }) => name)
}

function validName(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '') {
    throw new FrameboardError('invalid-name', 'Name the folder.', { name })
  }
  return trimmed
}

function findFolder({ listed }: HeldFolders, name: string): FolderRecord {
  const found = listed.find(
    (folder) => folderKey(folder.name) === folderKey(name),
  )
  if (!found) {
    throw new FrameboardError(
      'group-not-found',
      `The board has no folder ${name}.`,
      { group: name, groups: listed.map((folder) => folder.name) },
    )
  }
  return found
}

/** Throws `name-taken` when another folder holds `name` in any case. */
function assertFree(
  { listed }: HeldFolders,
  name: string,
  self?: string,
): void {
  const taken = listed.find(
    (folder) =>
      folderKey(folder.name) === folderKey(name) &&
      (self === undefined || folderKey(folder.name) !== folderKey(self)),
  )
  if (taken) {
    throw new FrameboardError(
      'name-taken',
      `A folder named ${taken.name} already exists.`,
      { name, taken: taken.name },
    )
  }
}
