import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PNG_BYTES } from '../../../test/support/comfyui'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { readPicture } from './picture'

describe('readPicture', () => {
  let board: TempBoard
  let project: { path: string }

  beforeEach(() => {
    board = writeBoard({ 'acme/project.json': '{ "version": 1 }\n' })
    project = { path: join(board.root, 'acme') }
    mkdirSync(join(project.path, 'assets'))
  })

  afterEach(() => {
    board.cleanup()
  })

  it('reads a project asset by its assets/ path and carries its license forward', async () => {
    writeFileSync(join(project.path, 'assets/axe.png'), PNG_BYTES)
    writeFileSync(
      join(project.path, 'assets/axe.png.license.json'),
      JSON.stringify({
        version: 1,
        origin: 'found',
        source: 'openverse',
        id: 'o1',
        query: 'axe',
        title: null,
        creator: null,
        creatorUrl: null,
        license: 'by',
        licenseVersion: '4.0',
        licenseUrl: null,
        attribution: null,
        landingUrl: null,
        url: 'https://example.com/axe.png',
        savedAt: '2026-11-19T00:00:00.000Z',
      }),
    )

    const picture = await readPicture('assets/axe.png', board.root, project)

    expect(picture.source).toEqual({
      path: 'axe.png',
      inAssets: true,
      license: { origin: 'found', license: 'by' },
    })
  })

  it('keeps the license a generated picture carries from the one it was made from', async () => {
    writeFileSync(join(project.path, 'assets/night.png'), PNG_BYTES)
    writeFileSync(
      join(project.path, 'assets/night.png.license.json'),
      JSON.stringify({
        version: 1,
        origin: 'generated',
        provider: 'comfyui',
        model: 'flux-2-klein-4b-fp8',
        prompt: 'at night',
        width: 1024,
        height: 1024,
        priceUsd: 0,
        seed: 7,
        picture: {
          path: 'axe.png',
          inAssets: true,
          license: { origin: 'found', license: 'by' },
        },
        savedAt: '2026-12-25T00:00:00.000Z',
      }),
    )

    const picture = await readPicture('night.png', board.root, project)

    expect(picture.source.license).toEqual({
      origin: 'generated',
      license: 'by',
    })
  })

  it('names a picture outside the project by its file name alone', async () => {
    const outside = join(board.root, '..', 'shots')
    mkdirSync(outside)
    writeFileSync(join(outside, 'axe.png'), PNG_BYTES)

    const picture = await readPicture('../shots/axe.png', board.root, project)

    expect(picture.source).toEqual({
      path: 'axe.png',
      inAssets: false,
      license: null,
    })
  })

  it('refuses usage for a file named .png that holds no picture', async () => {
    writeFileSync(join(project.path, 'assets/notes.png'), 'just text')

    await expect(
      readPicture('notes.png', board.root, project),
    ).rejects.toMatchObject({ code: 'usage' })
  })

  it('refuses usage for a path naming no file', async () => {
    await expect(
      readPicture('missing.png', board.root, project),
    ).rejects.toMatchObject({
      code: 'usage',
      details: { picture: 'missing.png' },
    })
  })
})
