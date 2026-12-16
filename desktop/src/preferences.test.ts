import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { readAutomaticUpdates, writeAutomaticUpdates } from './preferences'

let folder: string
let path: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'frameboard-preferences-'))
  path = join(folder, 'preferences.json')
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

describe('the automatic updates choice', () => {
  it('reads as on with no file', async () => {
    expect(await readAutomaticUpdates(path)).toBe(true)
  })

  it.each([
    ['text that is not JSON', 'not json'],
    ['no choice', '{}'],
    ['a choice of another type', '{ "automaticUpdates": "off" }'],
    ['null', 'null'],
  ])('reads as on from a file holding %s', async (_holding, text) => {
    await writeFile(path, text)

    expect(await readAutomaticUpdates(path)).toBe(true)
  })

  it('keeps the choice, making its folder', async () => {
    const nested = join(folder, 'profile', 'preferences.json')

    await writeAutomaticUpdates(nested, false)

    expect(await readAutomaticUpdates(nested)).toBe(false)
  })

  it('never throws on a file it cannot write', async () => {
    await writeFile(join(folder, 'taken'), '')

    await expect(
      writeAutomaticUpdates(join(folder, 'taken', 'preferences.json'), false),
    ).resolves.toBeUndefined()
  })
})
