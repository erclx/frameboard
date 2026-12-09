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

describe('the inspector sections page', () => {
  it('lays a hugging absolute stack, a container holding its text in a child, and a card a rule shadows', async () => {
    const seeded = await seedDrive(root, new Date())

    const html = readFileSync(
      join(root, 'webapp/inspector-sections/states.html'),
      'utf8',
    )
    expect(seeded.seeds['inspector-sections']).toBe('laid')
    expect(html).toContain('data-name="Badges"')
    expect(html).toContain('data-name="Signup"')
    // Two more placed elements at their own X, and a Rectangle in one token.
    expect(html).toContain('data-name="Pin"')
    expect(html).toContain('data-name="Flag"')
    expect(html).toContain('data-name="Swatch"')
    expect(html).toContain('box-shadow: var(--shadow-sm);')
  })

  it('lays a frame that passes every check', async () => {
    await seedDrive(root, new Date())

    const { findings } = checkFrame({
      root,
      project: 'webapp',
      page: 'inspector-sections',
      name: 'states',
    })

    expect(findings).toEqual([])
  })

  it('leaves a hand-edited sections page alone on a second seed', async () => {
    await seedDrive(root, new Date())
    const edited = join(root, 'webapp/inspector-sections/states.html')
    writeFileSync(edited, '<p>edited by a reel</p>')

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds['inspector-sections']).toBe('kept')
    expect(readFileSync(edited, 'utf8')).toBe('<p>edited by a reel</p>')
  })
})
