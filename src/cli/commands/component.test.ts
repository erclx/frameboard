import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { contentHash } from '@/server/edit/address'

import { cli } from '../../../test/support/cli'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'

describe('component', () => {
  let board: TempBoard

  beforeEach(() => {
    board = writeBoard({
      'site/project.json': '{ "version": 1, "pages": ["home"] }\n',
      'site/home/hero.html':
        '<!doctype html><html lang="en"><head><title>hero</title></head><body><fb-chip>Draft</fb-chip><button>Go</button></body></html>',
      'site/home/list.html': '<fb-card></fb-card>',
      'site/assets/components/fb-chip.html': '<span><slot></slot></span>',
      'site/assets/components/fb-card.html': '<fb-chip></fb-chip>',
      'site/assets/components/fb-spare.html': '<b></b>',
    })
  })

  afterEach(() => {
    board.cleanup()
  })

  function run(...argv: string[]) {
    return cli([...argv, '--json'], { cwd: board.root })
  }

  const main = (name: string) =>
    join(board.root, `site/assets/components/${name}.html`)

  it('list answers each component by tag with the frames and components holding a copy', async () => {
    const result = await run('component', 'list')

    expect(result.exitCode).toBe(0)
    expect(result.json().data).toEqual({
      project: 'site',
      components: [
        {
          name: 'fb-card',
          path: 'assets/components/fb-card.html',
          frames: ['site/home/list'],
          components: [],
          orphaned: false,
        },
        {
          name: 'fb-chip',
          path: 'assets/components/fb-chip.html',
          frames: ['site/home/hero'],
          components: ['fb-card'],
          orphaned: false,
        },
        {
          name: 'fb-spare',
          path: 'assets/components/fb-spare.html',
          frames: [],
          components: [],
          orphaned: false,
        },
      ],
    })
  })

  it('remove deletes a main no copy holds', async () => {
    const result = await run('component', 'remove', 'fb-spare')

    expect(result.exitCode).toBe(0)
    expect(result.json().data).toEqual({
      project: 'site',
      name: 'fb-spare',
      path: 'assets/components/fb-spare.html',
      frames: [],
      components: [],
    })
    expect(existsSync(main('fb-spare'))).toBe(false)
  })

  it('remove refuses component-in-use with exit 4, naming each holder, and deletes nothing', async () => {
    const result = await run('component', 'remove', 'fb-chip')

    expect(result.exitCode).toBe(4)
    expect(result.json().error).toMatchObject({
      code: 'component-in-use',
      details: { frames: ['site/home/hero'], components: ['fb-card'] },
    })
    expect(existsSync(main('fb-chip'))).toBe(true)
  })

  it('remove --force deletes a main copies still hold, naming them', async () => {
    const result = await run('component', 'remove', 'fb-chip', '--force')

    expect(result.exitCode).toBe(0)
    expect(result.json().data).toMatchObject({
      frames: ['site/home/hero'],
      components: ['fb-card'],
    })
    expect(existsSync(main('fb-chip'))).toBe(false)
  })

  it('list names a tag left with no main after remove --force as orphaned', async () => {
    await run('component', 'remove', 'fb-chip', '--force')

    const result = await run('component', 'list')

    expect(result.json().data).toMatchObject({
      components: expect.arrayContaining([
        expect.objectContaining({
          name: 'fb-chip',
          frames: ['site/home/hero'],
          components: ['fb-card'],
          orphaned: true,
        }),
      ]),
    })
  })

  it('remove refuses component-not-found for an orphaned tag, which has no main to delete', async () => {
    await run('component', 'remove', 'fb-chip', '--force')

    const result = await run('component', 'remove', 'fb-chip')

    expect(result.exitCode).toBe(3)
    expect(result.json().error?.code).toBe('component-not-found')
  })

  it('remove refuses component-not-found with exit 3 for a tag with no main', async () => {
    const result = await run('component', 'remove', 'fb-gone')

    expect(result.exitCode).toBe(3)
    expect(result.json().error?.code).toBe('component-not-found')
  })

  describe('add', () => {
    const hash = () =>
      contentHash(readFileSync(join(board.root, 'site/home/hero.html')))

    it('refuses invalid-component-name with exit 2 before reading the page', async () => {
      const result = await run(
        'component',
        'add',
        'home/hero',
        '--index',
        '5',
        '--hash',
        hash(),
        '--name',
        'Go',
      )

      expect(result.exitCode).toBe(2)
      expect(result.json().error?.code).toBe('invalid-component-name')
    })

    it('refuses component-exists with exit 4 for a name the project holds', async () => {
      const result = await run(
        'component',
        'add',
        'home/hero',
        '--index',
        '5',
        '--hash',
        hash(),
        '--name',
        'fb-chip',
      )

      expect(result.exitCode).toBe(4)
      expect(result.json().error?.code).toBe('component-exists')
    })

    it('refuses stale-address with exit 7 once the frame differs from the hash', async () => {
      const result = await run(
        'component',
        'add',
        'home/hero',
        '--index',
        '5',
        '--hash',
        contentHash('<p>old</p>'),
        '--name',
        'fb-go',
      )

      expect(result.exitCode).toBe(7)
      expect(result.json().error?.code).toBe('stale-address')
    })
  })
})
