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

describe('the flipped shapes page', () => {
  it('lays two shapes flipped beside two upright ones', async () => {
    const seeded = await seedDrive(root, new Date())

    const html = readFileSync(join(root, 'webapp/flipped/cards.html'), 'utf8')
    expect(seeded.seeds.flipped).toBe('laid')
    expect(html.match(/scale: -1 1/g)).toHaveLength(2)
    expect(html.match(/justify-content: center/g)).toHaveLength(1)
  })

  it('leaves a hand-edited flipped page alone on a second seed', async () => {
    await seedDrive(root, new Date())
    const edited = join(root, 'webapp/flipped/cards.html')
    writeFileSync(edited, '<p>edited by a reel</p>')

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds.flipped).toBe('kept')
    expect(readFileSync(edited, 'utf8')).toBe('<p>edited by a reel</p>')
  })
})
