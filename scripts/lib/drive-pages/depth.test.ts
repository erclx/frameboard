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

function read(path: string): string {
  return readFileSync(join(root, path), 'utf8')
}

describe('the selection depth page', () => {
  it('lays card and card2 side by side, each a container holding a text and a box', async () => {
    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.depth).toBe('laid')
    expect(JSON.parse(read('webapp/depth/layout.json'))).toMatchObject({
      frames: { card: { x: 0, y: 0 }, card2: { y: 0 } },
    })
    expect(read('webapp/depth/card2.html')).toMatch(
      /data-name="Group"[\s\S]*data-name="Title"[\s\S]*data-name="Box"/,
    )
    expect(JSON.parse(read('webapp/project.json')).pages).toContain('depth')
  })

  it('leaves the page alone on a second seed', async () => {
    await seedDrive(root, new Date())

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.depth).toBe('kept')
  })
})
