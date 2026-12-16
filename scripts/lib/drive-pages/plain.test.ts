import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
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

describe('the plain frame page', () => {
  it('lays a frame whose shapes sit in no auto layout', async () => {
    const seeded = await seedDrive(root, new Date())

    const html = readFileSync(join(root, 'webapp/plain/plain.html'), 'utf8')
    expect(seeded.seeds.plain).toBe('laid')
    expect(html).not.toMatch(/display|position/)
  })

  it('leaves the page alone on a second seed', async () => {
    await seedDrive(root, new Date())

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.plain).toBe('kept')
  })
})
