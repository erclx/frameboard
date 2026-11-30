import { resolve } from 'node:path'

import type { Command } from 'commander'

import { resolveProject } from '@/server/board/refs'
import { publishSite } from '@/server/publish/site'
import { renderThumbnails } from '@/server/publish/thumbnails'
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
      '--clean',
      'replace what a publish writes in a folder already holding files, keeping the rest',
    )

  act<PublishOptions>(command, context, async (_args, options) => {
    const root = await boardOf({ root: options.root }, context.io)
    const projects = await Promise.all(
      options.project.map(
        async (name) => (await resolveProject(root, name)).name,
      ),
    )
    const result = await publishSite({
      root,
      out: resolve(context.io.cwd, options.out),
      projects: [...new Set(projects)],
      clientDir: context.clientDir,
      facesDir: context.facesDir,
      clean: options.clean ?? false,
      thumbnails: (board, write) =>
        renderThumbnails({ root, facesDir: context.facesDir }, board, write),
    })
    return { data: result, human: describe(result) }
  })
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
