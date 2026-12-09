import { join } from 'node:path'

import { listFrames, listPageFolders } from '@/server/board/scan'
import {
  type FrameSource,
  type FrameTarget,
  readFrame,
} from '@/server/checks/frame-source'

import { listMains, readMain } from './mains'

/** A component by its tag, with the frames and the other mains holding a copy of it. */
export interface ComponentUsage {
  name: string
  /** Refs of the frames whose own file holds its tag, in page then frame order. */
  frames: string[]
  /** The other mains whose file holds its tag, by tag. */
  components: string[]
}

/** Every component of a project with where its copies stand, sorted by tag. */
export async function componentUsage(
  root: string,
  project: string,
): Promise<ComponentUsage[]> {
  const projectDir = join(root, project)
  const names = await listMains(projectDir)
  const usage = new Map<string, ComponentUsage>(
    names.map((name) => [name, { name, frames: [], components: [] }]),
  )
  const record = (
    source: FrameSource,
    holder: (entry: ComponentUsage) => string[],
    by: string,
  ): void => {
    const held = new Set(source.elements.map((element) => element.name))
    for (const [name, entry] of usage) {
      if (name !== by && held.has(name)) holder(entry).push(by)
    }
  }
  for (const target of await projectFrames(root, project)) {
    const source = readOrNull(target)
    if (source !== null) record(source, (entry) => entry.frames, source.ref)
  }
  for (const name of names) {
    const main = readMain(root, project, name)
    if (main !== null) record(main, (entry) => entry.components, name)
  }
  return [...usage.values()]
}

async function projectFrames(
  root: string,
  project: string,
): Promise<FrameTarget[]> {
  const projectDir = join(root, project)
  const pages = await listPageFolders(projectDir)
  const listed = await Promise.all(
    pages.map(async (page) =>
      (await listFrames(join(projectDir, page))).map((name) => ({
        root,
        project,
        page,
        name,
      })),
    ),
  )
  return listed.flat()
}

/** The frame's source, null for one deleted or unreadable since the listing. */
function readOrNull(target: FrameTarget): FrameSource | null {
  try {
    return readFrame(target)
  } catch {
    return null
  }
}
