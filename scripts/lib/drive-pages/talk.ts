import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  addReply,
  addRoot,
  newNoteId,
  notesPath,
  updateNotes,
} from '@/server/notes/store'
import { FRAME_GAP } from '@/shared/frame-sizes'
import type { NotesFile } from '@/shared/records/notes'
import { wrapBox } from '@/shared/sections'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * Three slides in one plain section, the middle one a phone of two steps, whose
 * notes all run past what they show, being a pin list on the first slide, its
 * speaker notes, and a thread on the last. So each scrolls under a wheel.
 */
const PAGE = { project: 'webapp', page: 'talk', section: 'opening-talk' }

const DECK_PAGES = join(import.meta.dirname, '../drive-deck')

const SLIDES = [
  {
    name: '01-intro',
    size: { width: 1280, height: 720 },
    source: join(DECK_PAGES, '01-intro.html'),
  },
  {
    name: '02-phone',
    size: { width: 390, height: 844 },
    source: join(import.meta.dirname, '../drive-talk-phone.html'),
    device: 'phone',
  },
  {
    name: '03-closing',
    size: { width: 1280, height: 720 },
    source: join(DECK_PAGES, '03-closing.html'),
  },
] as const

/** How many notes share the first slide's corner, past what the list shows at 1280 by 800. */
const PINS = 40
const REPLIES = 12
const NOTE_LINES = 40

const AUTHOR = 'Ada Lovelace'

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page, section } = PAGE
  const folder = join(root, project, page)
  if (existsSync(folder)) {
    await relistKept(root, project, page)
    return 'kept'
  }
  await mkdir(folder)

  let x = 0
  const placed = SLIDES.map(({ size, ...slide }) => {
    const box = { x, y: 0, ...size }
    x += size.width + FRAME_GAP * 2
    return { ...slide, box }
  })
  const frames = Object.fromEntries(
    placed.map(({ name, box, ...slide }, order) => [
      name,
      {
        ...box,
        order,
        hidden: false,
        locked: false,
        ...('device' in slide && { showDevice: true }),
        ...(order === 0 && { speakerNotes: numbered('Say line', NOTE_LINES) }),
      },
    ]),
  )
  const sections = { [section]: { ...wrapBox(placed), order: 0 } }
  await Promise.all([
    ...placed.map(({ name, source }) =>
      copyFile(source, join(folder, `${name}.html`)),
    ),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify({ version: 1, frames, sections }, null, 2)}\n`,
    ),
    updateNotes(notesPath(root, project, page), withNotes),
  ])
  await listPage(root, project, page)
  return 'laid'
}

function withNotes(file: NotesFile): NotesFile {
  const stamp = () => ({ now: new Date(), id: newNoteId() })
  const pin = { anchor: null, author: AUTHOR, to: null }
  const pinned = Array.from({ length: PINS }, (_, at) => at + 1).reduce(
    (notes, number) =>
      addRoot(
        notes,
        {
          ...pin,
          frame: '01-intro',
          text: `Check line ${number} of the intro`,
        },
        stamp(),
      ),
    file,
  )
  const thread = stamp()
  const opened = addRoot(
    pinned,
    { ...pin, frame: '03-closing', text: 'End on what to try first.' },
    thread,
  )
  return Array.from({ length: REPLIES }, (_, at) => at + 1).reduce(
    (notes, number) =>
      addReply(
        notes,
        thread.id,
        {
          text: `Reply ${number}. The closing slide now names one thing to try, then where to find the board.`,
          from: 'developer',
          author: AUTHOR,
          session: null,
        },
        stamp(),
      ),
    opened,
  )
}

/** `count` lines reading `words` and their number. */
function numbered(words: string, count: number): string {
  return Array.from({ length: count }, (_, at) => `${words} ${at + 1}.`).join(
    '\n',
  )
}
