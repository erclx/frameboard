import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { scanProject } from '@/server/board/scan'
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

describe('the kit buttons page', () => {
  it('lays a Sketch frame of two buttons, one primary, in a project holding the kit', async () => {
    const seeded = await seedDrive(root, new Date())

    const html = readFileSync(
      join(root, 'webapp/kit-buttons/signup.html'),
      'utf8',
    )
    const { kits, pages } = await scanProject(root, 'webapp')
    expect(seeded.seeds['kit-buttons']).toBe('laid')
    expect(html.match(/class="kit-button[^"]*"/g)).toEqual([
      'class="kit-button kit-primary"',
      'class="kit-button"',
    ])
    expect(
      pages.find(({ name }) => name === 'kit-buttons')?.frames[0]?.kit,
    ).toBe('sketch')
    expect(kits.find(({ name }) => name === 'sketch')?.modifiers).toEqual([
      { class: 'kit-primary', on: 'kit-button', label: 'Primary' },
    ])
  })

  it('lays a frame that passes every check', async () => {
    await seedDrive(root, new Date())

    const { findings } = checkFrame({
      root,
      project: 'webapp',
      page: 'kit-buttons',
      name: 'signup',
    })

    expect(findings).toEqual([])
  })

  it('leaves a hand-edited frame alone on a second seed', async () => {
    await seedDrive(root, new Date())
    const edited = join(root, 'webapp/kit-buttons/signup.html')
    writeFileSync(edited, '<p>edited by a reel</p>')

    const seeded = await seedDrive(root, new Date())

    expect(seeded.seeds['kit-buttons']).toBe('kept')
    expect(readFileSync(edited, 'utf8')).toBe('<p>edited by a reel</p>')
    expect(existsSync(join(root, 'webapp/assets/kits/sketch/kit.css'))).toBe(
      true,
    )
  })
})
