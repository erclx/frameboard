import { existsSync } from 'node:fs'
import { mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import {
  DEFAULT_BOARD_FOLDER,
  FRAME_EXTENSION,
  LAYOUT_FILE,
  START_PAGE,
  START_PROJECT,
  TOKEN_FILE,
} from '@/shared/board-files'
import { FrameboardError } from '@/shared/errors'
import { isValidName, TITLE_MAX_LENGTH } from '@/shared/names'

import { isCode, readRecord, updateRecord, writeRecord } from './json-record'
import { boardFilePath, boardSpec } from './marker'
import { BOARD_FILE, listProjects, PROJECT_FILE, titleOf } from './scan'

export { DEFAULT_BOARD_FOLDER, START_PAGE, START_PROJECT }

export interface BoardLocation {
  /** `--root` as given, resolved against `cwd`. */
  root?: string
  cwd: string
}

/**
 * The board a verb acts on, `--root` outright, else the first folder up from
 * `cwd` holding a board marker, stopping after the first holding `.git`.
 */
export async function resolveBoard({
  root,
  cwd,
}: BoardLocation): Promise<string> {
  if (root !== undefined) {
    const path = resolve(cwd, root)
    if (!(await isDirectory(path))) {
      throw new FrameboardError(
        'board-not-found',
        `No board folder at ${path}.`,
        { root: path },
      )
    }
    return realpath(path)
  }

  const found = findBoard(cwd)
  if (!found) {
    throw new FrameboardError(
      'board-not-found',
      `No board.json in ${cwd} or any folder above it up to the repository top. Run frameboard serve to start one, or pass --root.`,
      { cwd },
    )
  }
  return realpath(found)
}

export function findBoard(cwd: string): string | null {
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    if (existsSync(join(dir, BOARD_FILE))) return dir
    if (existsSync(join(dir, DEFAULT_BOARD_FOLDER, BOARD_FILE))) {
      return join(dir, DEFAULT_BOARD_FOLDER)
    }
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) return null
  }
}

/**
 * The board `serve` shows, started when none exists, else `.frameboard/` in
 * `cwd`, an empty board folder getting one project with one empty page.
 */
export async function startBoard(
  { root, cwd }: BoardLocation,
  now: Date = new Date(),
): Promise<{ root: string; created: boolean }> {
  const target =
    root === undefined
      ? (findBoard(cwd) ?? join(cwd, DEFAULT_BOARD_FOLDER))
      : resolve(cwd, root)

  // The walk lands only on a marker or a new folder, so a typed root alone can be a stray one.
  if (root !== undefined) await refusePopulated(target)
  await mkdir(target, { recursive: true })
  if (!existsSync(join(target, BOARD_FILE))) {
    await writeRecord(join(target, BOARD_FILE), { version: 1 })
  }

  let created = false
  if ((await listProjects(target)).length === 0) {
    const page = join(target, START_PROJECT, START_PAGE)
    await mkdir(page, { recursive: true })
    await writeRecord(join(target, START_PROJECT, PROJECT_FILE), {
      version: 1,
      pages: [START_PAGE],
      createdAt: now.toISOString(),
    })
    created = true
  }
  return { root: await realpath(target), created }
}

/**
 * The title a board was given, null for none. A file that cannot be read has
 * none too, since a list still names that board by its folder.
 */
export async function boardTitle(root: string): Promise<string | null> {
  try {
    return titleOf((await readRecord(boardFilePath(root), boardSpec)).title)
  } catch {
    return null
  }
}

/** Sets the name a board shows, a blank one taking it back to its folder's. */
export async function renameBoard(root: string, title: string): Promise<void> {
  const trimmed = title.trim()
  if (trimmed.length > TITLE_MAX_LENGTH) {
    throw new FrameboardError(
      'invalid-name',
      `A board name holds at most ${TITLE_MAX_LENGTH} characters.`,
      { title: trimmed },
    )
  }
  await updateRecord(
    boardFilePath(root),
    boardSpec,
    ({ title: _title, ...rest }) =>
      trimmed === '' ? rest : { ...rest, title: trimmed },
  )
}

export interface OpenFolder {
  /** The folder picked, absolute. */
  folder: string
  /** A board folder to make inside it, which a populated folder needs. */
  name?: string
}

/**
 * The board Open folder serves for a picked folder: the named board folder
 * inside it when a name is given, never made here, else the folder itself
 * when it holds `board.json` or nothing stray, or its `.frameboard/` board.
 */
export async function openFolderTarget({
  folder,
  name,
}: OpenFolder): Promise<string> {
  if (!(await isDirectory(folder))) {
    throw new FrameboardError('board-not-found', `No folder at ${folder}.`, {
      root: folder,
    })
  }
  const picked = await realpath(folder)
  const isBoard = existsSync(join(picked, BOARD_FILE))
  if (name === undefined) {
    if (isBoard) return picked
    const hidden = join(picked, DEFAULT_BOARD_FOLDER)
    if (existsSync(join(hidden, BOARD_FILE))) return hidden
    await refusePopulated(picked)
    return picked
  }
  // A folder inside a board reads as one of its projects, so a board never nests in another.
  if (isBoard) {
    throw new FrameboardError(
      'usage',
      `${picked} is a board already, so a new board cannot go inside it. Open it, or pick another folder.`,
      { root: picked },
    )
  }
  if (!isValidName(name)) {
    throw new FrameboardError(
      'invalid-name',
      `${JSON.stringify(name)} is not a folder name. Use letters, digits, dots, dashes, and underscores, starting with a letter or digit.`,
      { name },
    )
  }
  const target = join(picked, name)
  await refusePopulated(target)
  return target
}

/**
 * The entries that keep a folder from reading as a board, by name, being
 * every non-dot entry other than the token sheet and project-shaped folders.
 * A folder holding `board.json`, and one that does not exist, has none.
 */
export async function strayEntries(dir: string): Promise<string[]> {
  if (existsSync(join(dir, BOARD_FILE))) return []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (isCode(error, 'ENOENT') || isCode(error, 'ENOTDIR')) return []
    throw error
  }
  const stray: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isFile() && entry.name === TOKEN_FILE) continue
    if (entry.isDirectory() && (await isProjectShaped(join(dir, entry.name)))) {
      continue
    }
    stray.push(entry.name)
  }
  return stray.sort(byName)
}

/** A folder holding `project.json`, or a page folder holding a frame or `layout.json`. */
async function isProjectShaped(dir: string): Promise<boolean> {
  if (existsSync(join(dir, PROJECT_FILE))) return true
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const page = join(dir, entry.name)
    let files: string[]
    try {
      files = await readdir(page)
    } catch {
      continue
    }
    if (
      files.some(
        (file) => file === LAYOUT_FILE || file.endsWith(FRAME_EXTENSION),
      )
    ) {
      return true
    }
  }
  return false
}

/** Refuses a root holding anything but a board, naming what it holds and any `.frameboard/` board inside. */
async function refusePopulated(root: string): Promise<void> {
  const entries = await strayEntries(root)
  if (entries.length === 0) return
  const hidden = join(root, DEFAULT_BOARD_FOLDER)
  const board = existsSync(join(hidden, BOARD_FILE)) ? hidden : undefined
  const shown = entries.slice(0, 3).join(', ')
  throw new FrameboardError(
    'root-populated',
    board
      ? `${root} holds files that are not a board, such as ${shown}. Its board is ${board}, so pass that as --root.`
      : `${root} holds files that are not a board, such as ${shown}. Pass an empty folder, one holding board.json, or a new folder inside it.`,
    board ? { root, entries, board } : { root, entries },
  )
}

function byName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch (error) {
    if (isCode(error, 'ENOENT')) return false
    throw error
  }
}
