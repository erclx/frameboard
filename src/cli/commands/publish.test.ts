import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { publishResultSchema } from '@/shared/records/publish'

import { cli } from '../../../test/support/cli'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'

// The renders stand in for the browser, so these cases run the verb's own
// flags, folder rules, and envelope with no browser installed.
vi.mock('@/server/publish/thumbnails', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('@/server/publish/thumbnails')>()
  return {
    ...real,
    renderThumbnails: (
      _options: unknown,
      board: Parameters<typeof real.renderThumbnails>[1],
      write: Parameters<typeof real.renderThumbnails>[2],
    ) =>
      real.writeThumbnails(board, write, () =>
        Promise.resolve(Buffer.from('png')),
      ),
  }
})

const LAYOUT = JSON.stringify({
  version: 1,
  frames: { hero: { x: 0, y: 0, width: 640, height: 400, order: 0 } },
})

describe('publish', () => {
  let board: TempBoard
  let out: string

  beforeEach(() => {
    board = writeBoard({
      'studio/project.json': '{ "version": 1, "pages": ["home"] }\n',
      'studio/home/layout.json': LAYOUT,
      'studio/home/hero.html': '<h1>Studio</h1>',
      'other/project.json': '{ "version": 1, "pages": ["home"] }\n',
      'other/home/layout.json': LAYOUT,
      'other/home/hero.html': '<h1>Other</h1>',
    })
    out = join(board.root, '..', 'site')
  })

  afterEach(() => {
    board.cleanup()
  })

  const publish = (...flags: string[]) =>
    cli(['publish', '--root', board.root, '--out', out, '--json', ...flags], {
      cwd: board.root,
    })

  it('answers the record of what it wrote', async () => {
    const run = await publish()

    expect(run.exitCode).toBe(0)
    const data = publishResultSchema.parse(run.json().data)
    expect(data).toMatchObject({
      out,
      projects: ['other', 'studio'],
      frames: 2,
      warnings: [],
    })
  })

  it("writes home's thumbnails and stamps them in the snapshot", async () => {
    await publish('--project', 'studio')

    expect(
      readFileSync(join(out, 'thumbnails/dark/studio/home/hero.png'), 'utf8'),
    ).toBe('png')
    const snapshot = JSON.parse(
      readFileSync(join(out, 'snapshot.json'), 'utf8'),
    ) as { thumbnails: unknown }
    expect(snapshot.thumbnails).toEqual({
      light: { 'studio/home/hero': 'published' },
      dark: { 'studio/home/hero': 'published' },
    })
  })

  it('resolves --out against the working folder', async () => {
    const run = await cli(
      ['publish', '--root', board.root, '--out', '../site', '--json'],
      { cwd: board.root },
    )

    expect(run.exitCode).toBe(0)
    expect(existsSync(join(out, 'snapshot.json'))).toBe(true)
  })

  it('publishes only each project named', async () => {
    const run = await publish('--project', 'studio')

    expect(publishResultSchema.parse(run.json().data).projects).toEqual([
      'studio',
    ])
    expect(existsSync(join(out, 'frames/studio/home/hero.html'))).toBe(true)
    expect(existsSync(join(out, 'frames/other'))).toBe(false)
  })

  it('refuses a project the board does not hold', async () => {
    const run = await publish('--project', 'missing')

    expect(run.exitCode).toBe(3)
    expect(run.json().error?.code).toBe('project-not-found')
  })

  describe('--group', () => {
    const grouped = (group: string, extra = '') =>
      `{ "version": 1, "pages": ["home"], "group": "${group}"${extra} }\n`

    beforeEach(() => {
      board.cleanup()
      board = writeBoard({
        'alpha/project.json': grouped('Client'),
        'alpha/home/layout.json': LAYOUT,
        'alpha/home/hero.html': '<h1>Alpha</h1>',
        'beta/project.json': grouped(' client '),
        'beta/home/layout.json': LAYOUT,
        'beta/home/hero.html': '<h1>Beta</h1>',
        'shelved/project.json': grouped('Client', ', "archived": true'),
        'shelved/home/layout.json': LAYOUT,
        'shelved/home/hero.html': '<h1>Shelved</h1>',
        'solo/project.json': '{ "version": 1, "pages": ["home"] }\n',
        'solo/home/layout.json': LAYOUT,
        'solo/home/hero.html': '<h1>Solo</h1>',
      })
      out = join(board.root, '..', 'site')
    })

    it('publishes every project home files in that folder, whatever the case', async () => {
      const run = await publish('--group', 'CLIENT')

      expect(run.exitCode).toBe(0)
      expect(publishResultSchema.parse(run.json().data).projects).toEqual([
        'alpha',
        'beta',
      ])
    })

    it('leaves out an archived project, which home shows apart from its folder', async () => {
      const run = await publish('--group', 'Client')

      expect(run.exitCode).toBe(0)
      expect(existsSync(join(out, 'frames/shelved'))).toBe(false)
      expect(existsSync(join(out, 'frames/alpha/home/hero.html'))).toBe(true)
    })

    it('publishes the union of a group and a project', async () => {
      const run = await publish('--group', 'Client', '--project', 'solo')

      expect(publishResultSchema.parse(run.json().data).projects).toEqual([
        'alpha',
        'beta',
        'solo',
      ])
    })

    it('lists a project named twice, by group and by name, once', async () => {
      const run = await publish(
        '--group',
        'Client',
        '--group',
        'client',
        '--project',
        'alpha',
      )

      expect(publishResultSchema.parse(run.json().data).projects).toEqual([
        'alpha',
        'beta',
      ])
    })

    it('refuses a group the board does not hold, naming the held ones and writing nothing', async () => {
      const run = await publish('--group', 'Clients')

      expect(run.exitCode).toBe(3)
      expect(run.json().error).toMatchObject({
        code: 'group-not-found',
        details: { group: 'Clients', groups: ['Client'] },
      })
      expect(existsSync(out)).toBe(false)
    })

    it('says an empty folder holds no project rather than that there is none', async () => {
      writeFileSync(
        join(board.root, 'board.json'),
        '{ "version": 1, "folders": [{ "name": "Dev" }] }\n',
      )

      const run = await publish('--group', 'dev')

      expect(run.exitCode).toBe(3)
      expect(run.json().error).toMatchObject({
        code: 'group-not-found',
        message: 'The home folder Dev holds no project to publish.',
        details: { group: 'dev', groups: ['Client', 'Dev'] },
      })
      expect(existsSync(out)).toBe(false)
    })
  })

  it('refuses a folder already holding files, exiting 4', async () => {
    mkdirSync(out)
    writeFileSync(join(out, 'keep.txt'), 'mine')

    const run = await publish()

    expect(run.exitCode).toBe(4)
    expect(run.json().error?.code).toBe('out-not-empty')
    expect(existsSync(join(out, 'snapshot.json'))).toBe(false)
  })

  it('writes over its own copy with --clean, keeping a file the developer added', async () => {
    await publish()
    writeFileSync(join(out, '_redirects'), 'mine')

    const run = await publish('--clean', '--project', 'other')

    expect(run.exitCode).toBe(0)
    expect(readFileSync(join(out, '_redirects'), 'utf8')).toBe('mine')
    expect(existsSync(join(out, 'frames/studio'))).toBe(false)
    expect(existsSync(join(out, 'frames/other/home/hero.html'))).toBe(true)
  })

  it('requires --out', async () => {
    const run = await cli(['publish', '--root', board.root, '--json'], {
      cwd: board.root,
    })

    expect(run.exitCode).toBe(2)
  })
})
