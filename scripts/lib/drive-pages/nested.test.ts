import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { checkFrame } from '@/server/checks/frame'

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

describe('the nested page', () => {
  it('lays a card to click through beside an empty frame', async () => {
    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.nested).toBe('laid')
    const { frames } = JSON.parse(
      readFileSync(join(root, 'webapp/nested/layout.json'), 'utf8'),
    )
    expect(Object.keys(frames)).toEqual(['card', 'empty'])
  })

  it.each(['card', 'empty'])(
    'draws a %s frame no rule reports',
    async (name) => {
      await seedDrive(root, new Date())

      const { findings } = checkFrame({
        root,
        project: 'webapp',
        page: 'nested',
        name,
      })

      expect(findings).toEqual([])
    },
  )
})
