import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { scanPage } from '@/server/board/scan'
import { notesPath, readNotes } from '@/server/notes/store'

import { seedDrive } from '../drive-seed.ts'

const FIXTURE = join(import.meta.dirname, '../../../test/fixtures/boards/basic')

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drive-seed-'))
  cpSync(FIXTURE, root, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('the talk page', () => {
  it('holds a phone between two slides in one plain section', async () => {
    await seedDrive(root, new Date())

    const { frames, sections } = await scanPage(root, 'webapp', 'talk', 0)

    expect(frames.map(({ name, device }) => [name, device ?? null])).toEqual([
      ['01-intro', null],
      ['02-phone', 'phone'],
      ['03-closing', null],
    ])
    expect(sections).toMatchObject([
      { tone: null, frames: ['01-intro', '02-phone', '03-closing'] },
    ])
  })

  it('gathers 40 notes on the first slide and one thread of 13 on the last', async () => {
    await seedDrive(root, new Date())

    const { notes } = await readNotes(notesPath(root, 'webapp', 'talk'))

    const on = (frame: string) => notes.filter((note) => note.frame === frame)
    expect(on('01-intro').filter(({ thread }) => thread === null)).toHaveLength(
      40,
    )
    expect(on('03-closing')).toHaveLength(13)
  })
})
