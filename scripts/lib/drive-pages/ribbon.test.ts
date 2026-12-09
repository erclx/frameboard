import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { bezelBox } from '@/shared/frame-device'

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

interface Box {
  x: number
  y: number
  width: number
  height: number
}

interface Layout {
  frames: { 'arm-b-1280': Box & { showDevice?: boolean } }
  sections: { 'operator-arm-b': Box & { tone?: string } }
}

describe('the ribbon page', () => {
  it('lays a laptop frame in a picked section wrapping its body', async () => {
    const seeded = await seedDrive(root, new Date())
    const layout = JSON.parse(
      readFileSync(join(root, 'webapp/ribbon/layout.json'), 'utf8'),
    ) as Layout
    const frame = layout.frames['arm-b-1280']
    const section = layout.sections['operator-arm-b']
    const body = bezelBox(frame, 'laptop', 'upright')

    expect(seeded.seeds.ribbon).toBe('laid')
    expect([frame.width, frame.showDevice, section.tone]).toEqual([
      1280,
      true,
      'picked',
    ])
    expect(section.x).toBeLessThan(body.x)
    expect(section.x + section.width).toBeGreaterThan(body.x + body.width)
  })

  it('writes a frame carrying two missing files for the checks to report', async () => {
    await seedDrive(root, new Date())

    expect(
      readFileSync(join(root, 'webapp/ribbon/arm-b-1280.html'), 'utf8').match(
        /src="[^"]+\.png"/g,
      ),
    ).toHaveLength(2)
  })
})
