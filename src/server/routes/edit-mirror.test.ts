import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { contentHash } from '../edit/address'
import { History } from '../history/stack'
import { editRoutes } from './edit'

const TOKEN = 'a'.repeat(64)
const HERO = 'webapp/home/hero'
const SHAPE = 3

describe('a text written into or out of a flipped shape', () => {
  let board: FixtureBoard
  let history: History

  beforeEach(() => {
    board = copyFixtureBoard('basic')
    history = new History(board.root)
  })

  afterEach(() => {
    board.cleanup()
  })

  const path = (ref = HERO) => join(board.root, `${ref}.html`)
  const body = (ref = HERO) =>
    readFileSync(path(ref), 'utf8').replace(
      /^[\s\S]*<body>\s*|\s*<\/body>[\s\S]*$/g,
      '',
    )
  const holds = (markup: string) =>
    writeFileSync(
      path(),
      `<!doctype html><html><head></head><body>${markup}</body></html>`,
    )

  async function post(route: string, sent: object) {
    const response = await editRoutes(
      board.root,
      {
        token: () => TOKEN,
        key: 'b'.repeat(64),
        cookieName: 'frameboard-key-111111111111',
        isOwnOrigin: () => false,
      },
      history,
    ).request(`/api/frames/${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({
        ref: HERO,
        hash: contentHash(readFileSync(path())),
        ...sent,
      }),
    })
    const answer = (await response.json()) as { ok: boolean }
    expect(answer).toMatchObject({ ok: true })
    return answer
  }

  const FLIPPED = '<div style="scale: -1 1"></div>'

  it('flips a new Text back, centered in the shape or free in it', async () => {
    holds(FLIPPED)
    await post('insert', {
      parent: SHAPE,
      before: null,
      element: { kind: 'text' },
    })
    expect(body()).toMatch(/<p [^>]*scale: -1 1[^>]*><\/p>/)

    holds(FLIPPED)
    await post('insert', {
      parent: SHAPE,
      before: null,
      element: { kind: 'text' },
      at: { left: 4, top: 5 },
    })
    expect(body()).toMatch(/<p [^>]*left: 4px; top: 5px; scale: -1 1"><\/p>/)
  })

  it('writes no flip on a shape drawn in one', async () => {
    holds(FLIPPED)
    await post('insert', {
      parent: SHAPE,
      before: null,
      element: { kind: 'rectangle' },
      at: { left: 4, top: 5 },
    })

    expect(body().match(/scale/g)).toHaveLength(1)
  })

  it('keeps a text reading as it is moved in and back out, one undo each', async () => {
    const plain = `${FLIPPED}<p>a</p>`
    holds(plain)

    await post('move', { index: 4, parent: SHAPE, before: null })
    const inside = body()
    expect(inside).toBe(
      '<div style="scale: -1 1"><p style="scale: -1 1">a</p></div>',
    )

    await post('move', { index: 4, parent: 2, before: null })
    expect(body()).toBe(plain)

    await history.undo()
    expect(body()).toBe(inside)
    await history.undo()
    expect(body()).toBe(plain)
  })

  it('keeps a copy of a text reading as its original does', async () => {
    holds(`${FLIPPED}<p>a</p>`)

    await post('insert', {
      parent: SHAPE,
      before: null,
      element: { kind: 'copy', index: 4 },
      at: { left: 4, top: 5 },
    })

    expect(body()).toMatch(/left: 4px; top: 5px; scale: -1 1">a<\/p><\/div>/)
  })

  it('drops the flip of a text taken out to a frame of its own', async () => {
    holds('<div style="scale: -1 1"><p style="scale: -1 1">a</p></div>')

    const { data } = (await post('extract', {
      index: 4,
      box: { x: 0, y: 0, width: 40, height: 20 },
    })) as unknown as { data: { frame: string } }

    expect(body(data.frame)).toBe('<p>a</p>')
  })
})
