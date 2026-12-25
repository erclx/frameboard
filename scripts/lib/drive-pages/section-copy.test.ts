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

describe('the section-copy page', () => {
  it('lays a plain and a picked round of three devices, and a section of one hidden frame', async () => {
    await seedDrive(root, new Date())

    const { frames, sections } = await scanPage(
      root,
      'webapp',
      'section-copy',
      0,
    )

    expect(
      sections.map(({ name, tone, frames: held }) => [name, tone, held]),
    ).toEqual([
      [
        'plain-round',
        null,
        ['plain-round-390', 'plain-round-834', 'plain-round-1280'],
      ],
      [
        'picked-round',
        'picked',
        ['picked-round-390', 'picked-round-834', 'picked-round-1280'],
      ],
      ['all-hidden', null, ['hidden-390']],
    ])
    expect(
      frames.map(({ device, hidden }) => (hidden ? 'hidden' : device)),
    ).toEqual([
      'phone',
      'tablet',
      'laptop',
      'phone',
      'tablet',
      'laptop',
      'hidden',
    ])
  })
})
