import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { claim } from '../claims/store'
import { contentHash } from '../edit/address'
import { History } from '../history/stack'
import { editRoutes } from './edit'

const TOKEN = 'a'.repeat(64)
const HERO = 'webapp/home/hero'
/** The first shape under the frame's body. */
const FIRST = 3
const SHAPE = (left: number) =>
  `<div style="position: absolute; left: ${left}px; top: 0px; width: 10px; height: 10px"></div>`

describe('POST /api/frames/insert of several copies', () => {
  let board: FixtureBoard
  let history: History

  beforeEach(() => {
    board = copyFixtureBoard('basic')
    history = new History(board.root)
  })

  afterEach(() => {
    board.cleanup()
  })

  const path = () => join(board.root, `${HERO}.html`)
  const read = () => readFileSync(path(), 'utf8')
  const hash = () => contentHash(readFileSync(path()))
  const write = (body: string) =>
    writeFileSync(
      path(),
      `<!doctype html><html><head></head><body>${body}</body></html>`,
    )

  function copies(items: { index: number; at?: object }[]) {
    return editRoutes(
      board.root,
      {
        token: () => TOKEN,
        key: 'b'.repeat(64),
        cookieName: 'frameboard-key-111111111111',
        isOwnOrigin: () => false,
      },
      history,
    ).request('/api/frames/insert', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({
        ref: HERO,
        hash: hash(),
        element: { kind: 'copies', items },
      }),
    })
  }

  it('lands every copy and answers each index', async () => {
    write(SHAPE(0) + SHAPE(20))

    const response = await copies([
      { index: FIRST, at: { left: 100, top: 0 } },
      { index: FIRST + 1, at: { left: 120, top: 0 } },
    ])

    expect(await response.json()).toEqual({
      ok: true,
      data: { ref: HERO, index: 6, indexes: [5, 6], hash: hash() },
    })
    expect(read()).toContain(SHAPE(0) + SHAPE(20) + SHAPE(100) + SHAPE(120))
  })

  it('records one step, which undo and redo carry byte for byte', async () => {
    write(SHAPE(0) + SHAPE(20))
    const original = read()
    await copies([
      { index: FIRST, at: { left: 100, top: 0 } },
      { index: FIRST + 1, at: { left: 120, top: 0 } },
    ])
    const copied = read()

    expect(history.counts().undo).toBe(1)
    await history.undo()
    expect(read()).toBe(original)
    await history.redo()
    expect(read()).toBe(copied)
  })

  it('undoes copies reading the same as their originals', async () => {
    write('<main><p>x</p><p>x</p></main>')
    const original = read()
    await copies([{ index: 4 }, { index: 5 }])

    await history.undo()

    expect(read()).toBe(original)
  })

  it('refuses the whole batch for a locked source, writing nothing', async () => {
    write(`${SHAPE(0)}<p data-locked="">x</p>`)
    const original = read()

    const response = await copies([{ index: FIRST }, { index: FIRST + 1 }])

    expect(response.status).toBe(409)
    expect(read()).toBe(original)
    expect(history.counts().undo).toBe(0)
  })

  it('refuses a frame another session holds, writing nothing', async () => {
    write(SHAPE(0))
    const original = read()
    await claim(
      board.root,
      {
        frame: HERO,
        session: 'sess-a',
        agent: 'claude',
        tag: 'claude · webapp',
      },
      new Date(),
    )

    const response = await copies([{ index: FIRST }])

    expect(await response.json()).toMatchObject({
      error: { code: 'frame-claimed' },
    })
    expect(read()).toBe(original)
  })
})
