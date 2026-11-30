import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { sectionRecordSchema } from '@/shared/records/list'

import { cli } from '../../../test/support/cli'
import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'

const BOX = ['--x', '-40', '--y', '-40', '--width', '2000', '--height', '1000']

describe('section', () => {
  let board: FixtureBoard
  const run = (...argv: string[]) =>
    cli([...argv, '--json'], { cwd: board.root })

  beforeEach(() => {
    board = copyFixtureBoard('basic')
  })

  afterEach(() => {
    board.cleanup()
  })

  function sections() {
    return JSON.parse(
      readFileSync(join(board.root, 'webapp/home/layout.json'), 'utf8'),
    ).sections
  }

  describe('add', () => {
    it('writes a box and returns the section record', async () => {
      const result = await run(
        'section',
        'add',
        'webapp/home',
        '--name',
        'flow',
        ...BOX,
      )

      expect(result.exitCode).toBe(0)
      expect(sectionRecordSchema.safeParse(result.json().data).success).toBe(
        true,
      )
      expect(result.json().data).toMatchObject({
        name: 'flow',
        tone: null,
        frames: ['hero', 'about'],
      })
      expect(sections()).toEqual({
        flow: { x: -40, y: -40, width: 2000, height: 1000, order: 0 },
      })
    })

    it('wraps --around frames in the box the board wraps them in', async () => {
      const result = await run(
        'section',
        'add',
        'webapp/home',
        '--around',
        'hero',
        'home/about',
        '--tone',
        'picked',
      )

      expect(result.json().error).toBeUndefined()
      expect(result.json().data).toMatchObject({
        name: 'section',
        // hero and about span 0 to 1910 by 0 to 900, padded 40, with 200 on top.
        box: { x: -40, y: -200, width: 1990, height: 1140 },
        tone: 'picked',
        frames: ['hero', 'about'],
      })
    })

    it('fails usage on --around beside a box', async () => {
      const result = await run(
        'section',
        'add',
        'webapp/home',
        '--around',
        'hero',
        '--x',
        '0',
      )

      expect([result.exitCode, result.json().error?.code]).toEqual([2, 'usage'])
    })

    it('fails usage with neither a whole box nor --around', async () => {
      const result = await run('section', 'add', 'webapp/home', '--x', '0')

      expect(result.json().error?.code).toBe('usage')
    })

    it('fails frame-not-found on a frame the page does not hold', async () => {
      const result = await run(
        'section',
        'add',
        'webapp/home',
        '--around',
        'nope',
      )

      expect(result.json().error?.code).toBe('frame-not-found')
      expect(sections()).toBeUndefined()
    })

    it('fails usage on a frame ref on another page', async () => {
      const result = await run(
        'section',
        'add',
        'webapp/home',
        '--around',
        'webapp/settings/profile',
      )

      expect(result.json().error?.code).toBe('usage')
      expect(sections()).toBeUndefined()
    })

    it('fails name-taken on a name another section holds', async () => {
      await run('section', 'add', 'webapp/home', '--name', 'flow', ...BOX)

      const result = await run(
        'section',
        'add',
        'webapp/home',
        '--name',
        'Flow',
        ...BOX,
      )

      expect([result.exitCode, result.json().error?.code]).toEqual([
        4,
        'name-taken',
      ])
    })
  })

  describe('on a section', () => {
    beforeEach(async () => {
      await run('section', 'add', 'webapp/home', '--name', 'flow', ...BOX)
    })

    it('rename moves it to the new name and keeps its tone', async () => {
      await run('section', 'tone', 'webapp/home', 'flow', 'muted')

      const result = await run(
        'section',
        'rename',
        'webapp/home',
        'flow',
        'signup',
      )

      expect(result.json().data).toMatchObject({
        name: 'signup',
        tone: 'muted',
      })
      expect(Object.keys(sections())).toEqual(['signup'])
    })

    it('tone sets the ribbon, and none removes the key', async () => {
      const set = await run('section', 'tone', 'webapp/home', 'flow', 'current')
      const tone = sections().flow.tone

      const cleared = await run(
        'section',
        'tone',
        'webapp/home',
        'flow',
        'none',
      )

      expect([set.json().data, tone, cleared.json().data]).toMatchObject([
        { tone: 'current' },
        'current',
        { tone: null },
      ])
      expect(sections().flow).not.toHaveProperty('tone')
    })

    it('tone fails usage on a tone no reader knows', async () => {
      const result = await run('section', 'tone', 'webapp/home', 'flow', 'loud')

      expect(result.json().error?.code).toBe('usage')
    })

    it('delete removes the box', async () => {
      const result = await run('section', 'delete', 'webapp/home', 'flow')

      expect(result.json().data).toEqual({ deleted: 'flow' })
      expect(sections()).toEqual({})
    })

    it.each([
      ['rename', 'nope', 'other'],
      ['tone', 'nope', 'picked'],
      ['delete', 'nope'],
    ])('%s fails section-not-found on a missing section', async (...args) => {
      const [verb = '', ...rest] = args
      const result = await run('section', verb, 'webapp/home', ...rest)

      expect([result.exitCode, result.json().error?.code]).toEqual([
        3,
        'section-not-found',
      ])
    })
  })
})
