import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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

describe('the drags page', () => {
  it('lays a frame to drag from beside an empty one and a locked one', async () => {
    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.drags).toBe('laid')
    const { frames } = JSON.parse(
      readFileSync(join(root, 'webapp/drags/layout.json'), 'utf8'),
    )
    expect(frames).toMatchObject({
      shapes: { x: 0, locked: false },
      landing: { x: 470, locked: false },
      locked: { x: 940, locked: true },
    })
  })

  it.each(['shapes', 'landing', 'locked'])(
    'draws a %s frame no rule reports',
    async (name) => {
      await seedDrive(root, new Date())

      expect(
        checkFrame({ root, project: 'webapp', page: 'drags', name }).findings,
      ).toEqual([])
    },
  )
})
