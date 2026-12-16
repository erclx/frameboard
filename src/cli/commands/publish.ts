import { join, resolve } from 'node:path'

import type { Command } from 'commander'

import { resolveProject } from '@/server/board/refs'
import {
  listProjects,
  readBoardFile,
  readPageOrder,
  recordedFolders,
} from '@/server/board/scan'
import { publishSite } from '@/server/publish/site'
import { renderThumbnails } from '@/server/publish/thumbnails'
import { FrameboardError } from '@/shared/errors'
import { folderKey, foldersOf } from '@/shared/folders'
import type { PublishResult } from '@/shared/records/publish'

import {
  act,
  addVerb,
  boardOf,
  type CommonOptions,
  type ProgramContext,
} from '../program'

interface PublishOptions extends Omit<CommonOptions, 'project'> {
  out: string
  project: string[]
  group: string[]
  clean?: boolean
}

export function registerPublish(
  program: Command,
  context: ProgramContext & { clientDir: string; facesDir: string },
): void {
  const command = addVerb(
    program,
    'publish',
    'Write the board as a static view-only copy for a host serving it at its root with a fallback to index.html',
  )
    .requiredOption('--out <dir>', 'the folder the copy is written into')
    .option(
      '--project <name>',
      'a project to publish, repeated for several, the whole board when absent',
      (value: string, previous: string[]) => [...previous, value],
      [],
    )
    .option(
      '--group <name>',
      'a home folder whose projects to publish, in any case, repeated for several, joined with each --project',
      (value: string, previous: string[]) => [...previous, value],
      [],
    )
    .option(
      '--clean',
      'replace what a publish writes in a folder already holding files, keeping the rest',
    )

  act<PublishOptions>(command, context, async (_args, options) => {
    const root = await boardOf({ root: options.root }, context.io)
    const [named, grouped] = await Promise.all([
      Promise.all(
        options.project.map(
          async (name) => (await resolveProject(root, name)).name,
        ),
      ),
      groupMembers(root, options.group),
    ])
    const result = await publishSite({
      root,
      out: resolve(context.io.cwd, options.out),
      projects: [...new Set([...grouped, ...named])],
      clientDir: context.clientDir,
      facesDir: context.facesDir,
      clean: options.clean ?? false,
      thumbnails: (board, write) =>
        renderThumbnails({ root, facesDir: context.facesDir }, board, write),
    })
    return { data: result, human: describe(result) }
  })
}

/**
 * Every unarchived project home files under each folder named, matched through
 * `folderKey` as home matches it. An archived project sits apart from its
 * folder on home, so it stays out here too.
 */
async function groupMembers(
  root: string,
  groups: readonly string[],
): Promise<string[]> {
  if (groups.length === 0) return []
  const names = await listProjects(root)
  const [file, projects] = await Promise.all([
    readBoardFile(root),
    Promise.all(
      names.map(async (name) => ({
        name,
        ...(await readPageOrder(join(root, name))),
      })),
    ),
  ])
  const folders = foldersOf(recordedFolders(file), projects)
  const filed = projects.filter(
    (project): project is typeof project & { group: string } =>
      project.group !== null && !project.archived,
  )
  const held = new Set(filed.map(({ group }) => folderKey(group)))
  for (const group of groups) {
    if (held.has(folderKey(group))) continue
    const empty = folders.find(
      (folder) => folderKey(folder.name) === folderKey(group),
    )
    throw new FrameboardError(
      'group-not-found',
      empty
        ? `The home folder ${empty.name} holds no project to publish.`
        : `No home folder ${group} in ${root}.`,
      { group, groups: folders.map((folder) => folder.name) },
    )
  }
  const wanted = new Set(groups.map(folderKey))
  return filed
    .filter((project) => wanted.has(folderKey(project.group)))
    .map(({ name }) => name)
}

function describe({
  out,
  projects,
  frames,
  files,
  warnings,
}: PublishResult): string {
  const lines = [
    `Published ${projects.length} ${projects.length === 1 ? 'project' : 'projects'} and ${frames} ${frames === 1 ? 'frame' : 'frames'} as ${files} files to ${out}`,
    ...warnings.map(({ message }) => `  warning: ${message}`),
  ]
  return lines.join('\n')
}
