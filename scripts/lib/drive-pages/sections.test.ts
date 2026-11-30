import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { scanBoard } from '@/server/board/scan'
import { checkFrame } from '@/server/checks/frame'

import { seedDrive } from '../drive-seed.ts'

const FIXTURE = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'boards',
  'basic',
)

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drive-seed-'))
  cpSync(FIXTURE, root, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('the sections page', () => {
  it('lays a picked, a muted, a current, and a plain section, one around each frame', async () => {
    const seeded = await seedDrive(root, new Date())
    const { projects } = await scanBoard(root, { project: 'webapp' })
    const page = projects[0]?.pages.find(({ name }) => name === 'sections')

    expect(seeded.seeds.sections).toBe('laid')
    expect(
      page?.sections.map(({ name, tone, frames }) => [name, tone, frames]),
    ).toEqual([
      ['pick', 'picked', ['chosen']],
      ['set-aside', 'muted', ['parked']],
      ['next-round', 'current', ['working']],
      ['plain', null, ['untouched']],
    ])
  })

  it('lays frames that pass every check', async () => {
    await seedDrive(root, new Date())

    const findings = ['chosen', 'parked', 'working', 'untouched'].flatMap(
      (name) =>
        checkFrame({ root, project: 'webapp', page: 'sections', name })
          .findings,
    )

    expect(findings).toEqual([])
  })

  it('leaves a hand-edited sections page alone on a second seed', async () => {
    await seedDrive(root, new Date())
    const edited = join(root, 'webapp/sections/chosen.html')
    writeFileSync(edited, '<p>edited</p>')

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.sections).toBe('kept')
    expect(readFileSync(edited, 'utf8')).toBe('<p>edited</p>')
  })
})
