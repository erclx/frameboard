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

describe('the components page', () => {
  it('lays two frames holding four copies of a main in two variants, exposing two parts', async () => {
    const seeded = await seedDrive(root, new Date())

    const settings = readFileSync(
      join(root, 'webapp/components/settings.html'),
      'utf8',
    )
    const checkout = readFileSync(
      join(root, 'webapp/components/checkout.html'),
      'utf8',
    )
    const main = readFileSync(
      join(root, 'webapp/assets/components/fb-button.html'),
      'utf8',
    )
    expect(seeded.seeds.components).toBe('laid')
    expect(`${settings}${checkout}`.match(/<fb-button/g)).toHaveLength(4)
    expect(main).toMatch(/:host\(\[variant=['"]primary['"]\]\)/)
    expect(main).toMatch(/:host\(\[variant=['"]ghost['"]\]\)/)
    expect(main).toContain('part="icon"')
    expect(main).toContain('part="label"')
  })

  it('leaves a main a reel edited alone on a second seed', async () => {
    await seedDrive(root, new Date())
    const main = join(root, 'webapp/assets/components/fb-button.html')
    rmSync(join(root, 'webapp/components'), { recursive: true })
    writeFileSync(main, '<b><slot></slot></b>')

    await seedDrive(root, new Date())

    expect(readFileSync(main, 'utf8')).toBe('<b><slot></slot></b>')
    expect(existsSync(join(root, 'webapp/components/settings.html'))).toBe(true)
  })
})
