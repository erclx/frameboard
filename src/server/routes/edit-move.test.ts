import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { setFrameFlag } from '../board/frames'
import { claim } from '../claims/store'
import { contentHash } from '../edit/address'
import { History } from '../history/stack'
import { editRoutes } from './edit'

const TOKEN = 'a'.repeat(64)
const HERO = 'webapp/home/hero'
const ABOUT = 'webapp/home/about'
const BODY = 2
const FIRST = 3
const SHAPE = (left: number) =>
  `<div style="position: absolute; left: ${left}px; top: 0px; width: 10px; height: 10px"></div>`
const PAGE = (body: string) =>
  `<!doctype html><html><head></head><body>\n  ${body}\n</body></html>\n`

describe('POST /api/frames/move into another frame', () => {
  let board: FixtureBoard
  let history: History

  beforeEach(() => {
    board = copyFixtureBoard('basic')
    history = new History(board.root)
    writeFileSync(path(HERO), PAGE(SHAPE(0) + SHAPE(20)))
    writeFileSync(path(ABOUT), PAGE('<p>about</p>'))
  })

  afterEach(() => {
    board.cleanup()
  })

  const path = (ref: string) => join(board.root, `${ref}.html`)
  const read = (ref: string) => readFileSync(path(ref), 'utf8')
  const hash = (ref: string) => contentHash(readFileSync(path(ref)))
  const both = () => [read(HERO), read(ABOUT)]

  function post(body: object) {
    return editRoutes(
      board.root,
      {
        token: () => TOKEN,
        key: 'b'.repeat(64),
        cookieName: 'frameboard-key-111111111111',
        isOwnOrigin: () => false,
      },
      history,
    ).request('/api/frames/move', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(body),
    })
  }

  const gap = () => ({
    ref: HERO,
    hash: hash(HERO),
    parent: BODY,
    before: null,
    to: { ref: ABOUT, hash: hash(ABOUT) },
  })
  const one = () => ({
    ...gap(),
    index: FIRST,
    to: { ...gap().to, at: { left: 40, top: 30 } },
  })
  const two = () => ({
    ...gap(),
    items: [
      { index: FIRST, at: { left: 40, top: 30 } },
      { index: FIRST + 1, at: { left: 60, top: 30 } },
    ],
  })

  it('lands one at its offsets and answers both frames', async () => {
    const response = await post(one())

    expect(await response.json()).toEqual({
      ok: true,
      data: {
        ref: HERO,
        index: FIRST + 1,
        hash: hash(HERO),
        to: { ref: ABOUT, hash: hash(ABOUT), indexes: [FIRST + 1] },
      },
    })
    expect(read(HERO)).toBe(PAGE(SHAPE(20)))
    expect(read(ABOUT)).toContain(SHAPE(40).replace('top: 0px', 'top: 30px'))
  })

  it.each([
    ['one', one],
    ['several', two],
  ])('undoes and redoes a move of %s as one step', async (_case, body) => {
    const original = both()
    await post(body())
    const moved = both()

    expect(history.counts().undo).toBe(1)
    await history.undo()
    expect(both()).toEqual(original)
    await history.redo()
    expect(both()).toEqual(moved)
  })

  it('undoes a move that made its new parent the box it counts from', async () => {
    writeFileSync(path(ABOUT), PAGE('<main><p>x</p></main><main></main>'))
    const original = both()
    await post({ ...two(), parent: FIRST, before: null })

    expect(read(ABOUT)).toContain('<main style="position: relative">')
    await history.undo()

    expect(both()).toEqual(original)
  })

  describe('a refusal leaves both files alone', () => {
    const holder = (frame: string) => ({
      frame,
      session: 'sess-a',
      agent: 'claude',
      tag: 'claude · webapp',
    })

    it.each([
      ['source', HERO],
      ['target', ABOUT],
    ])('for a claimed %s', async (_case, held) => {
      const original = both()
      await claim(board.root, holder(held), new Date())

      const response = await post(one())

      expect(await response.json()).toMatchObject({
        error: { code: 'frame-claimed' },
      })
      expect(both()).toEqual(original)
    })

    it('for a locked target', async () => {
      const original = both()
      await setFrameFlag(board.root, ABOUT, 'locked', {
        on: true,
        cwd: board.root,
      })

      const response = await post(one())

      expect(await response.json()).toMatchObject({
        error: { code: 'frame-locked' },
      })
      expect(both()).toEqual(original)
    })

    it.each([
      ['source', { hash: 'f'.repeat(64) }],
      ['target', { to: { ref: ABOUT, hash: 'f'.repeat(64) } }],
    ])('for a %s an agent wrote since', async (_case, stale) => {
      const original = both()

      const response = await post({ ...one(), ...stale })

      expect(await response.json()).toMatchObject({
        error: { code: 'stale-address' },
      })
      expect(both()).toEqual(original)
    })

    it('for a frame of another page', async () => {
      const original = both()

      const response = await post({
        ...one(),
        to: { ref: 'webapp/settings/profile', hash: 'f'.repeat(64) },
      })

      expect(await response.json()).toMatchObject({
        error: { code: 'invalid-container' },
      })
      expect(both()).toEqual(original)
    })

    it('for its own frame', async () => {
      const original = both()

      const response = await post({
        ...one(),
        to: { ref: HERO, hash: hash(HERO) },
      })

      expect(await response.json()).toMatchObject({
        error: { code: 'invalid-container' },
      })
      expect(both()).toEqual(original)
    })
  })
})
