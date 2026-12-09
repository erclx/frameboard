import { rm } from 'node:fs/promises'

import type { Command } from 'commander'

import { readFrame } from '@/server/board/frames'
import { resolveProject } from '@/server/board/refs'
import { withFrameHost } from '@/server/capture/host'
import {
  addComponent,
  type LiftRules,
  liftThrough,
} from '@/server/components/lift'
import { mainPath } from '@/server/components/mains'
import { componentUsage } from '@/server/components/usage'
import { followEdit, notesPath } from '@/server/notes/store'
import { ASSETS_FOLDER } from '@/shared/board-files'
import { COMPONENTS_FOLDER } from '@/shared/components'
import { FrameboardError } from '@/shared/errors'
import type {
  ComponentAddResult,
  ComponentEntry,
  ComponentListResult,
  ComponentRemoveResult,
} from '@/shared/records/components'

import {
  act,
  addVerb,
  boardOf,
  type CommonOptions,
  parseInteger,
  type ProgramContext,
} from '../program'
import { parseHash } from './edit'

interface AddOptions extends CommonOptions {
  index: number
  hash: string
  name: string
}

interface RemoveOptions extends CommonOptions {
  force?: boolean
}

export function registerComponent(
  program: Command,
  context: ProgramContext & { facesDir: string },
): void {
  const { io } = context
  const component = program
    .command('component')
    .description(
      "Make a component from an element of a frame, list a project's components with the frames holding copies, or remove one",
    )

  act<AddOptions>(
    addVerb(
      component,
      'add',
      'Lift one element and the frame’s own rules reaching it into assets/components/<name>.html, then swap the element for a <name> copy, a text-only element’s text moving into the copy as slot content. Answers the selectors only an outside element reached as dropped. Refuses invalid-component-name, component-exists, and stale-address once the file differs from the hash',
      { project: true },
    )
      .argument(
        '<frame-ref>',
        'a frame ref, <page>/<frame> or <project>/<page>/<frame>, or a path to its .html file',
      )
      .requiredOption(
        '--index <n>',
        "the element's index in document order, under the body",
        parseInteger(0),
      )
      .requiredOption(
        '--hash <hex>',
        'the frame hash the index was read from, as inspect reports it',
        parseHash,
      )
      .requiredOption(
        '--name <tag>',
        'the component and its tag, lowercase with at least one hyphen, such as fb-button',
      ),
    context,
    async ([ref = ''], options) => {
      const root = await boardOf(options, io)
      const frame = await readFrame(root, ref, {
        project: options.project,
        cwd: io.cwd,
      })
      // The browser starts only once the name and the address pass.
      const lift: LiftRules = (lifted, index) =>
        withFrameHost(
          { root, facesDir: context.facesDir },
          'component add',
          (browser, baseUrl) => liftThrough(browser, baseUrl)(lifted, index),
        )
      const { remap, ...data } = await addComponent(
        root,
        frame,
        { index: options.index, hash: options.hash, name: options.name },
        lift,
      )
      // Notes on the lifted element stay on its copy, and ones inside it fall back to the frame.
      await followEdit(
        notesPath(root, frame.project, frame.page),
        frame.name,
        options.hash,
        data.hash,
        remap,
      )
      const result: ComponentAddResult = data
      const note =
        result.dropped.length === 0
          ? ''
          : `\nDropped, since only an outside element reached or gated them: ${result.dropped.join(', ')}`
      return {
        data: result,
        human: `Wrote ${result.path} and swapped element ${result.index} of ${result.ref} for <${result.name}>, now at hash ${result.hash}${note}`,
      }
    },
  )

  act<CommonOptions>(
    addVerb(
      component,
      'list',
      'List a project’s components by tag, each with the frames and the other components holding a copy of it',
      { project: true },
    ),
    context,
    async (_args, options) => {
      const root = await boardOf(options, io)
      const project = await resolveProject(root, options.project)
      const usage = await componentUsage(root, project.name)
      const data: ComponentListResult = {
        project: project.name,
        components: usage.map((entry) => ({
          ...entry,
          path: relativeMain(entry.name),
        })),
      }
      return { data, human: describe(data.components) }
    },
  )

  act<RemoveOptions>(
    addVerb(
      component,
      'remove',
      'Delete a component’s main file. Refuses component-in-use naming each frame and component holding a copy, unless --force deletes it anyway and leaves each copy drawn as plain text, and component-not-found for a tag the project has no main for',
      { project: true },
    )
      .argument('<name>', 'a component `component list` names')
      .option(
        '--force',
        'delete the main while copies remain, each then drawing its text alone',
      ),
    context,
    async ([name = ''], options) => {
      const root = await boardOf(options, io)
      const project = await resolveProject(root, options.project)
      const usage = await componentUsage(root, project.name)
      const entry = usage.find((each) => each.name === name && !each.orphaned)
      if (entry === undefined) {
        throw new FrameboardError(
          'component-not-found',
          `${project.name} has no component ${name}.`,
          {
            project: project.name,
            name,
            components: usage.map((each) => each.name),
          },
        )
      }
      const held = [...entry.frames, ...entry.components]
      if (held.length > 0 && options.force !== true) {
        throw new FrameboardError(
          'component-in-use',
          `${held.join(', ')} ${held.length === 1 ? 'holds' : 'hold'} a copy of ${name}. Replace each copy first, or pass --force to leave them drawn as plain text. Nothing removed.`,
          {
            project: project.name,
            name,
            frames: entry.frames,
            components: entry.components,
          },
        )
      }
      await rm(mainPath(project.path, name))
      const data: ComponentRemoveResult = {
        project: project.name,
        name,
        path: relativeMain(name),
        frames: entry.frames,
        components: entry.components,
      }
      return {
        data,
        human:
          held.length === 0
            ? `Removed ${data.path} from ${data.project}`
            : `Removed ${data.path} from ${data.project}, leaving ${held.length} ${held.length === 1 ? 'copy' : 'copies'} as plain text`,
      }
    },
  )
}

function relativeMain(name: string): string {
  return `${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/${name}.html`
}

function describe(components: readonly ComponentEntry[]): string {
  if (components.length === 0) return 'No components'
  return components
    .map(({ name, frames, components: within, orphaned }) => {
      const holders = [...frames, ...within]
      const label = orphaned ? `${name} (no main)` : name
      return `${label}\t${holders.length === 0 ? 'no copies' : holders.join(', ')}`
    })
    .join('\n')
}
