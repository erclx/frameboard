import type { BigIntStats } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { ListResult } from '@/shared/records/list'

/** Each project and page folder's identity by ref, null for one that could not be told. */
export type Folders = ReadonlyMap<string, string | null>

export interface FolderRename {
  before: string
  after: string
}

/**
 * What a rename keeps and no other folder shares. A freed inode goes to the
 * next folder made, so without a birth time a folder has none.
 */
export function identityOf({
  dev,
  ino,
  birthtimeNs,
}: Pick<BigIntStats, 'dev' | 'ino' | 'birthtimeNs'>): string | null {
  return birthtimeNs === 0n ? null : `${dev}:${ino}:${birthtimeNs}`
}

/** Every folder a board names, each project's ahead of its pages'. */
export function folderRefs({ projects }: ListResult): string[] {
  return projects.flatMap(({ name, pages }) => [
    name,
    ...pages.map(({ ref }) => ref),
  ])
}

export async function readFolders(
  root: string,
  refs: readonly string[],
): Promise<Folders> {
  return new Map(
    await Promise.all(
      refs.map(async (ref) => {
        try {
          const stats = await stat(join(root, ref), { bigint: true })
          return [ref, identityOf(stats)] as const
        } catch {
          // Moved since the scan that named it, so the next scan finds it.
          return [ref, null] as const
        }
      }),
    ),
  )
}

/** `found`, where a folder that could not be told keeps what `held` knew of its ref. */
export function keepFolders(held: Folders, found: Folders): Folders {
  return new Map(
    [...found].map(([ref, id]) => [ref, id ?? held.get(ref) ?? null]),
  )
}

/** `folders` with one renamed, a project taking its pages along. */
export function renameFolder(
  folders: Folders,
  before: string,
  after: string,
): Folders {
  return new Map(
    [...folders].map(([ref, id]) => [
      ref === before || ref.startsWith(`${before}/`)
        ? `${after}${ref.slice(before.length)}`
        : ref,
      id,
    ]),
  )
}

/**
 * The folders `found` holds under another name than `held` does, projects
 * first and each page under its project's new name. A page moved to another
 * project is left out, since a tab's rename keeps a page's project.
 */
export function folderRenames(held: Folders, found: Folders): FolderRename[] {
  const projects = renamesWithin(only(held, isProject), only(found, isProject))
  const followed = projects.reduce(
    (folders, { before, after }) => renameFolder(folders, before, after),
    held,
  )
  return [
    ...projects,
    ...[...only(found, isProject).keys()].flatMap((project) => {
      const isItsPage = (ref: string) => ref.startsWith(`${project}/`)
      return renamesWithin(only(followed, isItsPage), only(found, isItsPage))
    }),
  ]
}

const isProject = (ref: string) => !ref.includes('/')

function only(folders: Folders, wanted: (ref: string) => boolean): Folders {
  return new Map([...folders].filter(([ref]) => wanted(ref)))
}

/**
 * The renames among folders sharing one parent, ordered so each target is
 * free by its turn. One whose target never frees, as in a swap, is left out.
 */
function renamesWithin(held: Folders, found: Folders): FolderRename[] {
  const named = new Map([...held].map(([name, id]) => [id, name]))
  let waiting = [...found].flatMap(([after, id]) => {
    const before = id === null ? undefined : named.get(id)
    return before === undefined || found.get(before) === id
      ? []
      : [{ before, after }]
  })
  const taken = new Set(held.keys())
  const renames: FolderRename[] = []
  for (;;) {
    const next = waiting.find(({ after }) => !taken.has(after))
    if (!next) return renames
    taken.delete(next.before)
    taken.add(next.after)
    renames.push(next)
    waiting = waiting.filter((rename) => rename !== next)
  }
}
