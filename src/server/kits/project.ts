import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { matchName } from '@/server/board/refs'
import { ASSETS_FOLDER } from '@/shared/board-files'
import { FrameboardError } from '@/shared/errors'
import {
  KIT_FILE,
  type KitModifier,
  modifiersOf,
  PROJECT_KITS,
} from '@/shared/kits'
import { isValidName } from '@/shared/names'
import type { PageRecord, ProjectKitRecord } from '@/shared/records/list'

/** The folder a project keeps the kit named `kit` in, which a caller checks is a valid name first. */
export function projectKitDir(projectDir: string, kit: string): string {
  return join(projectDir, ASSETS_FOLDER, PROJECT_KITS, kit)
}

/**
 * The kits a project added, sorted by name, being each folder under its
 * `assets/kits/` a frame could name. A hand-built folder counts, since a
 * kit reaches a frame only where the frame names it.
 */
export async function projectKitNames(projectDir: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(join(projectDir, ASSETS_FOLDER, PROJECT_KITS), {
      withFileTypes: true,
    })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory() && isValidName(entry.name))
    .map((entry) => entry.name)
    .sort()
}

/** The project's kit `name` answers to, refusing `kit-not-found` with the kits it holds. */
export async function heldKit(
  project: { name: string; path: string },
  name: string,
): Promise<string> {
  const known = await projectKitNames(project.path)
  const found = matchName(known, name)
  if (found) return found
  throw new FrameboardError(
    'kit-not-found',
    `${project.name} holds no kit named ${name}. Add one with \`frameboard kit add ${project.name} <kit>\`.`,
    { kit: name, project: project.name, known },
  )
}

/**
 * A project's kits as `list --json` answers them, each with how many of
 * `pages`' frames name it. The pages come scanned, so a scan never reads
 * a layout twice.
 */
export async function projectKits(
  projectDir: string,
  pages: readonly Pick<PageRecord, 'frames'>[],
): Promise<ProjectKitRecord[]> {
  const named = pages.flatMap((page) => page.frames.map((frame) => frame.kit))
  const names = await projectKitNames(projectDir)
  return Promise.all(
    names.map(async (name) => ({
      name,
      ...(await readKitNames(projectKitDir(projectDir, name), name)),
      frameCount: named.filter((kit) => kit === name).length,
    })),
  )
}

/** The title and modifiers a kit's `kit.json` gives, or its folder name and none where the file gives neither. */
async function readKitNames(
  kitDir: string,
  name: string,
): Promise<{ title: string; modifiers: KitModifier[] }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(join(kitDir, KIT_FILE), 'utf8'))
  } catch {
    return { title: name, modifiers: [] }
  }
  const { title, modifiers } = Object(parsed) as Record<string, unknown>
  return {
    title:
      typeof title === 'string' && title.trim() !== '' ? title.trim() : name,
    modifiers: modifiersOf(modifiers),
  }
}
