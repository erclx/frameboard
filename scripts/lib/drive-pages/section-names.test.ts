import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { scanPage } from '@/server/board/scan'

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

describe('the section-names page', () => {
  it('stacks three rounds 80 px apart, the middle one picked, beside one a phone wide', async () => {
    await seedDrive(root, new Date())

    const { sections } = await scanPage(root, 'webapp', 'section-names', 0)

    const rounds = sections.filter(({ name }) => name !== 'phone-only')
    expect(
      rounds.map(({ name, tone, frames }) => [name, tone, frames]),
    ).toEqual([
      ['question-box', null, ['question-box-1920', 'question-box-768']],
      ['long-question', 'picked', ['long-question-1920', 'long-question-768']],
      ['empty-box', null, ['empty-box-1920', 'empty-box-768']],
    ])
    // Each 1320 tall, being 1080 with 200 above and 40 below.
    expect(rounds.map(({ box }) => box.y)).toEqual([-200, 1200, 2600])
    expect(sections.find(({ name }) => name === 'phone-only')).toMatchObject({
      box: { width: 470 },
      frames: ['phone-390'],
    })
  })
})
