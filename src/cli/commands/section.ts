import { join } from 'node:path'

import { Argument, type Command, Option } from 'commander'

import { matchName, resolveFrameRef, resolvePageRef } from '@/server/board/refs'
import { type Box, readPageOrder, scanPage } from '@/server/board/scan'
import {
  addSection,
  deleteSection,
  renameSection,
  setSectionTone,
} from '@/server/board/sections'
import { FrameboardError } from '@/shared/errors'
import { SECTION_TONES, type SectionTone } from '@/shared/records/board'
import type { SectionRecord } from '@/shared/records/list'
import { wrapBox } from '@/shared/sections'

import {
  act,
  addVerb,
  boardOf,
  type CommonOptions,
  parseInteger,
  type ProgramContext,
} from '../program'

const PAGE_REF = 'a page ref, <page> or <project>/<page>'
const SECTION = 'the section name'
const ANY_INTEGER = parseInteger(Number.MIN_SAFE_INTEGER)
const TONE_HELP =
  'the word and fill on the name strip above its top edge: picked for a round’s pick, current for the one under work, muted for one set aside, which also dims its frames'

type AddOptions = CommonOptions &
  Partial<Box> & { name?: string; around?: string[]; tone?: SectionTone }

export function registerSection(
  program: Command,
  context: ProgramContext,
): void {
  const { io } = context
  const section = program
    .command('section')
    .description(
      'Manage sections, the named boxes grouping the frames whose center they hold',
    )
  const verb = (name: string, description: string) =>
    addVerb(section, name, description, { project: true }).argument(
      '<page-ref>',
      PAGE_REF,
    )
  const human = (record: SectionRecord, what: string) => {
    const tone = record.tone ? `, ${record.tone}` : ''
    const held = record.frames.length === 1 ? 'frame' : 'frames'
    return `${what} ${record.name}${tone}, holding ${record.frames.length} ${held}`
  }

  act<AddOptions>(
    verb(
      'add',
      'Add a section on top of the page’s sections, at a box or wrapped around frames as the board’s Wrap in section does, writing only layout.json',
    )
      .option('--name <name>', 'its name, defaulting to the next free section')
      .option('--x <n>', 'board x in px', ANY_INTEGER)
      .option('--y <n>', 'board y in px', ANY_INTEGER)
      .option('--width <n>', 'width in px', parseInteger(1))
      .option('--height <n>', 'height in px', parseInteger(1))
      .option(
        '--around <frames...>',
        'frames to wrap, each a frame name on the page or a frame ref, in place of a box',
      )
      .addOption(new Option('--tone <tone>', TONE_HELP).choices(SECTION_TONES)),
    context,
    async ([ref = ''], options) => {
      const root = await boardOf(options, io)
      const refOptions = { project: options.project, cwd: io.cwd }
      const box = await boxFrom(root, ref, options, refOptions)
      const record = await addSection(root, ref, {
        ...refOptions,
        box,
        ...(options.name === undefined ? {} : { name: options.name }),
        ...(options.tone === undefined ? {} : { tone: options.tone }),
      })
      return { data: record, human: human(record, 'Added section') }
    },
  )

  act<CommonOptions>(
    verb('rename', 'Rename a section, keeping its box and tone')
      .argument('<section>', SECTION)
      .argument('<new-name>', 'its new name'),
    context,
    async ([ref = '', name = '', newName = ''], options) => {
      const record = await renameSection(
        await boardOf(options, io),
        ref,
        name,
        newName,
        { ...options, cwd: io.cwd },
      )
      return { data: record, human: human(record, `Renamed ${name} to`) }
    },
  )

  act<CommonOptions>(
    verb(
      'tone',
      'Set the tone a section’s name strip carries above its top edge, or leave the strip plain with none, writing only layout.json',
    )
      .argument('<section>', SECTION)
      .addArgument(
        new Argument('<tone>', `${TONE_HELP}, or none`).choices([
          ...SECTION_TONES,
          'none',
        ]),
      ),
    context,
    async ([ref = '', name = '', tone = ''], options) => {
      const record = await setSectionTone(
        await boardOf(options, io),
        ref,
        name,
        toneOf(tone),
        { ...options, cwd: io.cwd },
      )
      return {
        data: record,
        human: record.tone
          ? `Set ${record.tone} on section ${record.name}`
          : `Cleared the tone on section ${record.name}`,
      }
    },
  )

  act<CommonOptions>(
    verb('delete', 'Delete a section, leaving every frame it held').argument(
      '<section>',
      SECTION,
    ),
    context,
    async ([ref = '', name = ''], options) => {
      const result = await deleteSection(
        await boardOf(options, io),
        ref,
        name,
        {
          ...options,
          cwd: io.cwd,
        },
      )
      return { data: result, human: `Deleted section ${result.deleted}` }
    },
  )
}

function toneOf(value: string): SectionTone | null {
  return SECTION_TONES.find((tone) => tone === value) ?? null
}

/** The box `add` writes: the four flags given, or the wrap around `--around`'s frames. */
async function boxFrom(
  root: string,
  ref: string,
  options: AddOptions,
  refOptions: { project?: string; cwd: string },
): Promise<Box> {
  const { x, y, width, height, around } = options
  const flags = [x, y, width, height]
  if (around !== undefined) {
    if (flags.some((flag) => flag !== undefined)) {
      throw usage('Pass --around or a box, not both.')
    }
    const page = await resolvePageRef(root, ref, refOptions)
    const { pages } = await readPageOrder(join(root, page.project))
    const { frames } = await scanPage(
      root,
      page.project,
      page.name,
      pages.indexOf(page.name),
    )
    const names = frames.map((frame) => frame.name)
    const chosen = await Promise.all(
      around.map(async (held) => {
        const name = held.includes('/')
          ? await onPage(root, held, page, refOptions)
          : matchName(names, held)
        const frame = frames.find((candidate) => candidate.name === name)
        if (!frame) {
          throw new FrameboardError(
            'frame-not-found',
            `No frame ${held} in ${page.project}/${page.name}.`,
            { ref: held, frames: names },
          )
        }
        return frame
      }),
    )
    const wrapped = wrapBox(chosen)
    if (!wrapped) throw usage('--around names no frame.')
    return wrapped
  }
  if (
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined
  ) {
    throw usage(
      'Pass --x, --y, --width, and --height, or --around <frames...>.',
    )
  }
  return { x, y, width, height }
}

/** The name of the frame a frame ref names, read in the page's project and refusing one on another page. */
async function onPage(
  root: string,
  ref: string,
  page: { project: string; name: string },
  { cwd }: { cwd: string },
): Promise<string> {
  const frame = await resolveFrameRef(root, ref, { project: page.project, cwd })
  if (frame.project !== page.project || frame.page !== page.name) {
    throw usage(
      `${ref} sits on ${frame.project}/${frame.page}, not ${page.project}/${page.name}.`,
    )
  }
  return frame.name
}

function usage(message: string): FrameboardError {
  return new FrameboardError('usage', message)
}
