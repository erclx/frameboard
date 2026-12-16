import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
/** The first element under the frame's body. */
const FIRST = 3

describe('a copy whose main gives its tag a box', () => {
  let board: FixtureBoard

  beforeEach(() => {
    board = copyFixtureBoard('basic')
    const mains = join(board.root, 'webapp/assets/components')
    mkdirSync(mains, { recursive: true })
    writeFileSync(
      join(mains, 'fb-row.html'),
      '<!doctype html><html><head><style>:host { display: contents; } :host([wide]) { display: flex; }</style></head><body><i></i><i></i></body></html>',
    )
  })

  afterEach(() => {
    board.cleanup()
  })

  const path = () => join(board.root, `${HERO}.html`)
  const COPY =
    '<fb-row wide style="position: absolute; left: 10px; top: 10px"></fb-row>'
  const AT = { left: 50, top: 60 }

  it.each([
    [
      'its first placement',
      'place',
      '<fb-row wide></fb-row>',
      { index: FIRST, spot: AT },
    ],
    [
      'Ctrl+D',
      'insert',
      COPY,
      { element: { kind: 'copies', items: [{ index: FIRST, at: AT }] } },
    ],
    [
      'an Alt drag',
      'insert',
      COPY,
      {
        parent: FIRST - 1,
        before: null,
        element: { kind: 'copy', index: FIRST },
        at: AT,
      },
    ],
    [
      'Remove container',
      'unwrap',
      `<div style="position: absolute; left: 40px; top: 50px">${COPY}</div>`,
      { index: FIRST, places: [{ index: FIRST + 1, ...AT, pin: true }] },
    ],
  ])('keeps that box through %s', async (_case, route, body, request) => {
    writeFileSync(
      path(),
      `<!doctype html><html><head></head><body>${body}</body></html>`,
    )

    const response = await editRoutes(
      board.root,
      {
        token: () => TOKEN,
        key: 'b'.repeat(64),
        cookieName: 'frameboard-key-111111111111',
        isOwnOrigin: () => false,
      },
      new History(board.root),
    ).request(`/api/frames/${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({
        ref: HERO,
        hash: contentHash(readFileSync(path())),
        ...request,
      }),
    })

    expect(response.status).toBe(200)
    expect(readFileSync(path(), 'utf8')).toContain(
      '<fb-row wide style="position: absolute; left: 50px; top: 60px"></fb-row>',
    )
  })
})
