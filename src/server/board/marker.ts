import { join } from 'node:path'

import { BOARD_FILE } from '@/shared/board-files'
import { folderKey } from '@/shared/folders'
import {
  type BoardFile,
  boardFileSchema,
  type FolderEntry,
  folderEntrySchema,
} from '@/shared/records/board'

import type { RecordSpec } from './json-record'

/** `board.json`, whose presence marks a folder as a board. One missing reads as holding nothing. */
export const boardSpec: RecordSpec<BoardFile> = {
  schema: boardFileSchema,
  invalidCode: 'board-file-invalid',
  empty: () => ({ version: 1 }),
}

export function boardFilePath(root: string): string {
  return join(root, BOARD_FILE)
}

/** The folder entries a board file holds, leaving out a blank name and any value that is no folder. */
export function folderEntries(file: BoardFile): FolderEntry[] {
  return rawFolders(file).filter(isFolder)
}

/** The file's entry for a folder, by its name in any case, undefined when it holds none. */
export function folderEntry(
  file: BoardFile,
  name: string,
): FolderEntry | undefined {
  return folderEntries(file).find((entry) => isNamed(entry, name))
}

/**
 * The file with a folder's entry set, or taken out when `entry` is undefined.
 * Values that are no folder stay as they are, and the last entry out takes
 * the key with it.
 */
export function withFolder(
  file: BoardFile,
  name: string,
  entry: FolderEntry | undefined,
): BoardFile {
  const { folders: _folders, ...rest } = file
  const others = rawFolders(file).filter(
    (each) => !(isFolder(each) && isNamed(each, name)),
  )
  const folders = entry ? [...others, entry] : others
  return folders.length === 0 ? rest : { ...rest, folders }
}

function rawFolders({ folders }: BoardFile): unknown[] {
  return Array.isArray(folders) ? folders : []
}

function isFolder(value: unknown): value is FolderEntry {
  const parsed = folderEntrySchema.safeParse(value)
  return parsed.success && parsed.data.name.trim() !== ''
}

function isNamed(entry: FolderEntry, name: string): boolean {
  return folderKey(entry.name) === folderKey(name)
}
