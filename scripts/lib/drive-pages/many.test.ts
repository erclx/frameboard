import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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

describe('the Many folder', () => {
  it('files nine empty projects in one folder', async () => {
    const seeded = await seedDrive(root, new Date())
    const members = readdirSync(root).filter((name) => name.startsWith('many-'))

    expect(seeded.seeds.many).toBe('laid')
    expect(members).toHaveLength(9)
    expect(
      JSON.parse(readFileSync(join(root, 'many-9/project.json'), 'utf8')),
    ).toEqual({ version: 1, pages: ['home'], group: 'Many' })
  })

  it('leaves a folder a reel changed alone on a second seed', async () => {
    await seedDrive(root, new Date())
    rmSync(join(root, 'many-3'), { recursive: true })

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.many).toBe('kept')
    expect(readdirSync(root)).not.toContain('many-3')
  })
})
