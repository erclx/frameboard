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
/** The hero's body, which a placed element goes into, by `querySelectorAll('*')` order. */
const BODY = 4
const HEADLINE = 5

describe('a Text typed in after it was placed', () => {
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
  const agentWrites = (next: string) => writeFileSync(path(), next)

  const send = (route: 'edit' | 'insert', body: unknown) =>
    editRoutes(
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
      body: JSON.stringify(body),
    })

  /** Where the Text lands, past the body's headline, caption, and code. */
  const PLACED = 8

  const place = () =>
    send('insert', {
      ref: HERO,
      hash: hash(),
      parent: BODY,
      before: null,
      element: { kind: 'text', size: '32px' },
      at: { left: 40, top: 30 },
    })
  const edit = (change: object, index = PLACED) =>
    send('edit', { ref: HERO, index, hash: hash(), change })
  const type = (value: string, index = PLACED) =>
    edit({ kind: 'text', value }, index)
  const size = (value: string) =>
    edit({ kind: 'style', property: 'font-size', value })

  it('goes with one undo and comes back typed with one redo', async () => {
    const original = read()
    await place()
    await type('Hello')
    const typed = read()
    expect(typed).toContain('>Hello</p>')

    await history.undo()
    expect(read()).toBe(original)
    expect(history.counts()).toEqual({ undo: 0, redo: 1 })

    await history.redo()
    expect(read()).toBe(typed)
  })

  it('goes with one undo when its words hold line breaks', async () => {
    const original = read()
    await place()
    await send('edit', {
      ref: HERO,
      hash: hash(),
      edits: [
        { index: PLACED, change: { kind: 'text', value: 'One\nTwo' } },
        {
          index: PLACED,
          change: {
            kind: 'style',
            property: 'white-space',
            value: 'pre-line',
          },
        },
      ],
    })
    const typed = read()
    expect(typed).toContain('>One\nTwo</p>')

    await history.undo()
    expect(read()).toBe(original)

    await history.redo()
    expect(read()).toBe(typed)
  })

  it('takes a size set before the first letter with it', async () => {
    const original = read()
    await place()
    await size('48px')
    await type('Hello')
    const typed = read()
    expect(typed).toContain('font-size: 48px')

    await history.undo()
    expect(read()).toBe(original)

    await history.redo()
    expect(read()).toBe(typed)
  })

  it('keeps a size set after the words as a step of its own', async () => {
    await place()
    await type('Hello')
    const typed = read()
    await size('48px')

    await history.undo()

    expect(read()).toBe(typed)
  })

  describe('in a shape', () => {
    beforeEach(() => {
      agentWrites(
        read().replace(
          '<h1',
          '<div style="width: 100px; height: 100px"></div><h1',
        ),
      )
    })

    const placeInShape = () =>
      send('insert', {
        ref: HERO,
        hash: hash(),
        parent: HEADLINE,
        before: null,
        element: { kind: 'text' },
      })

    it('gives the shape back its own style', async () => {
      const original = read()
      await placeInShape()
      expect(read()).toContain('justify-content: center')
      await type('Hello', HEADLINE + 1)
      const typed = read()

      await history.undo()
      expect(read()).toBe(original)

      await history.redo()
      expect(read()).toBe(typed)
    })

    it('still takes the words out once an agent restyled the shape before them', async () => {
      await placeInShape()
      agentWrites(read().replace('width: 100px', 'width: 140px'))
      const restyled = read()
      await type('Hello', HEADLINE + 1)

      await history.undo()

      expect(read()).toBe(restyled)
    })
  })

  it('goes past an agent’s write to another element, keeping it', async () => {
    const original = read()
    await place()
    await type('Hello')
    agentWrites(read().replace('hero</h1>', 'Agent</h1>'))

    await history.undo()

    expect(read()).toBe(original.replace('hero</h1>', 'Agent</h1>'))
  })

  it('goes past an element an agent added after it before the words', async () => {
    const original = read()
    const RULE = '<hr />\n  </body>'
    await place()
    agentWrites(read().replace('</body>', RULE))
    await type('Hello')

    await history.undo()

    expect(read()).toBe(original.replace('</body>', RULE))
  })

  it('keeps two steps once an agent added an element ahead of it', async () => {
    await place()
    agentWrites(read().replace('<h1', '<hr /><h1'))

    await type('Hello', PLACED + 1)

    expect(history.counts().undo).toBe(2)
    await history.undo()
    expect(read()).toContain('data-name="Text"')
    expect(read()).not.toContain('Hello')
  })
})
