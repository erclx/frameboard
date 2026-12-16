import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { InsertResult } from '@/shared/records/edit'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { claim } from '../claims/store'
import { contentHash, parseFrame } from '../edit/address'
import { History } from '../history/stack'
import { editRoutes } from './edit'

const TOKEN = 'a'.repeat(64)
const HERO = 'webapp/home/hero'
const HEADLINE = 5
const CAPTION = 6

describe('POST /api/frames/remove', () => {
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
  /** Writes the file as an agent would. */
  const agentWrites = (next: string) => writeFileSync(path(), next)

  const remove = (body: unknown) => send('remove', body)

  function send(route: 'remove' | 'insert' | 'edit', body: unknown) {
    return editRoutes(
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
  }

  it('takes out the element and answers the hash it wrote', async () => {
    const response = await remove({ ref: HERO, index: CAPTION, hash: hash() })

    expect(await response.json()).toEqual({
      ok: true,
      data: { ref: HERO, hash: hash() },
    })
    expect(read()).not.toContain('data-name="Caption"')
  })

  describe('a Text a shape centers', () => {
    const SHAPE = 'width: 100px; height: 100px'
    const SHAPE_INDEX = 5

    /** Inserts an unused Text in a shape of this style and answers its removal, with what the insert centered. */
    async function placedIn(style: string) {
      agentWrites(read().replace('<h1', `<div style="${style}"></div><h1`))
      const shaped = read()
      const answer = await send('insert', {
        ref: HERO,
        hash: hash(),
        parent: SHAPE_INDEX,
        before: null,
        element: { kind: 'text' },
      })
      const { data } = (await answer.json()) as { data: InsertResult }
      const removal = {
        ref: HERO,
        index: data.index,
        hash: data.hash,
        uncenter: data.centered,
      }
      return { shaped, removal }
    }

    it('leaves the shape as it was before the Text, in one step', async () => {
      const { shaped, removal } = await placedIn(SHAPE)
      const centered = read()

      await remove(removal)

      expect(read()).toBe(shaped)
      await history.undo()
      expect(read()).toBe(centered)
      await history.redo()
      expect(read()).toBe(shaped)
    })

    it('puts back a display the shape stated and keeps the centering it already had', async () => {
      const { shaped, removal } = await placedIn(
        `${SHAPE}; display: block; align-items: center`,
      )

      await remove(removal)

      expect(read()).toBe(shaped)
    })

    it('answers no centering for a shape already centered by hand, which stays', async () => {
      const { shaped, removal } = await placedIn(
        `${SHAPE}; display: flex; align-items: center; justify-content: center`,
      )

      await remove(removal)

      expect(removal.uncenter).toBeUndefined()
      expect(read()).toBe(shaped)
    })

    it('keeps a declaration changed since the Text wrote it', async () => {
      const { removal } = await placedIn(SHAPE)
      agentWrites(read().replace('align-items: center', 'align-items: end'))

      await remove({ ...removal, hash: hash() })

      expect(read()).toContain(`<div style="${SHAPE}; align-items: end">`)
    })

    it('leaves the centering with no record of it, as before', async () => {
      const { removal } = await placedIn(SHAPE)

      await remove({ ...removal, uncenter: undefined })

      expect(read()).toContain('justify-content: center')
    })
  })

  describe('a Text left unused', () => {
    const BODY = 4

    /** Places a Text the way the tool does, answering what its removal sends. */
    async function placed(at?: { left: number; top: number }, parent = BODY) {
      const answer = await send('insert', {
        ref: HERO,
        hash: hash(),
        parent,
        before: null,
        element: { kind: 'text', size: '32px' },
        ...(at ? { at } : {}),
      })
      const { data } = (await answer.json()) as { data: InsertResult }
      return (over: object = {}) =>
        remove({
          ref: HERO,
          index: data.index,
          hash: hash(),
          uncenter: data.centered,
          step: data.step,
          ...over,
        })
    }
    const style = (index: number, value: string) =>
      send('edit', {
        ref: HERO,
        index,
        hash: hash(),
        change: { kind: 'style', property: 'font-size', value },
      })
    const textIndex = () =>
      parseFrame(read()).elements.findIndex((element) =>
        element.attrs.some(({ value }) => value === 'Text'),
      )

    it('leaves the file and the undo stack as they were', async () => {
      await style(HEADLINE, '20px')
      const before = read()

      const unused = await placed({ left: 40, top: 30 })
      const response = await unused()

      expect(response.status).toBe(200)
      expect(read()).toBe(before)
      expect(history.counts()).toEqual({ undo: 1, redo: 0 })
    })

    it('takes the styling set before the first letter with it', async () => {
      const before = read()
      const unused = await placed({ left: 40, top: 30 })
      await style(textIndex(), '40px')
      await style(textIndex(), '48px')
      await history.undo()

      await unused()

      expect(read()).toBe(before)
      expect(history.counts()).toEqual({ undo: 0, redo: 0 })
    })

    it('takes the anchor it wrote on a shape back too', async () => {
      agentWrites(
        read().replace('<h1', '<div style="display: flex"><b>a</b></div><h1'),
      )
      const before = read()
      const unused = await placed({ left: 4, top: 5 }, HEADLINE)
      expect(read()).toContain(
        '<div style="display: flex; position: relative">',
      )

      await unused()

      expect(read()).toBe(before)
      expect(history.counts().undo).toBe(0)
    })

    it('gives a shape back the lines its style was written on', async () => {
      const lines =
        '<div\n      style="\n        width: 100px;\n        height: 100px;\n      "\n    ></div>'
      agentWrites(read().replace('<h1', `${lines}<h1`))
      const before = read()
      const unused = await placed(undefined, HEADLINE)
      expect(read()).toContain('justify-content: center')

      await unused()

      expect(read()).toBe(before)
      expect(history.counts().undo).toBe(0)
    })

    it('leaves the step it always did once an agent changed the frame', async () => {
      const unused = await placed({ left: 40, top: 30 })
      agentWrites(read().replace('hero</h1>', 'Agent</h1>'))

      await unused()

      expect(read()).toContain('Agent</h1>')
      expect(read()).not.toContain('data-name="Text"')
      expect(history.counts().undo).toBe(2)
    })

    it('leaves the step it always did with none named, or one no longer there', async () => {
      const named = await placed({ left: 40, top: 30 })
      await named({ step: undefined })
      expect(history.counts().undo).toBe(2)

      const gone = await placed({ left: 40, top: 30 })
      await gone({ step: 999 })
      expect(history.counts().undo).toBe(4)
    })
  })

  describe('several at once', () => {
    /** A deleted element goes back without the whitespace around it, as one alone does. */
    const unspaced = (html: string) => html.replace(/\s+/g, '')
    /** Look-alike siblings, whose bytes no anchor tells apart. */
    const LIST =
      '<ul data-name="List"><li class="row">one</li><li class="row">two</li><li class="row">three</li></ul>'

    it('takes out every element as one step one undo puts back', async () => {
      const original = read()

      const response = await remove({
        ref: HERO,
        indexes: [HEADLINE, CAPTION],
        hash: hash(),
      })

      expect(response.status).toBe(200)
      expect(read()).not.toContain('Headline')
      expect(read()).not.toContain('Caption')
      expect(history.counts().undo).toBe(1)
      await history.undo()
      expect(unspaced(read())).toBe(unspaced(original))
      await history.redo()
      expect(read()).not.toContain('Headline')
    })

    it('puts back look-alike siblings in their order', async () => {
      writeFileSync(path(), read().replace('</body>', `${LIST}\n  </body>`))
      const original = read()
      const rows = parseFrame(original).elements.flatMap((element, index) =>
        element.tagName === 'li' ? [index] : [],
      )

      await remove({
        ref: HERO,
        indexes: [rows[0], rows[1]],
        hash: hash(),
      })
      await history.undo()

      expect(unspaced(read())).toBe(unspaced(original))
    })

    it('takes one held inside another named with that one', async () => {
      const original = read()

      await remove({
        ref: HERO,
        indexes: [CAPTION, CAPTION + 1],
        hash: hash(),
      })

      expect(read()).not.toContain('Caption')
      expect(read()).not.toContain('Command')
      await history.undo()
      expect(unspaced(read())).toBe(unspaced(original))
    })

    it('refuses whole on one bad index, writing nothing', async () => {
      const original = read()

      const response = await remove({
        ref: HERO,
        indexes: [HEADLINE, 999],
        hash: hash(),
      })

      expect(response.status).toBe(409)
      expect(read()).toBe(original)
      expect(history.counts().undo).toBe(0)
    })
  })

  it('records one step, which undo brings the element back by', async () => {
    await remove({ ref: HERO, index: CAPTION, hash: hash() })

    expect(history.counts().undo).toBe(1)
    await history.undo()

    expect(read()).toContain('data-name="Caption"')
  })

  it('refuses stale-address once the file moved, writing nothing', async () => {
    const sent = { ref: HERO, index: CAPTION, hash: hash() }
    agentWrites(read().replace('hero</h1>', 'Agent</h1>'))
    const agent = read()

    const response = await remove(sent)

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'stale-address' },
    })
    expect(read()).toBe(agent)
    expect(history.counts().undo).toBe(0)
  })

  it('refuses an index outside the body as invalid-address', async () => {
    const response = await remove({ ref: HERO, index: 1, hash: hash() })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'invalid-address' },
    })
  })

  it('refuses a frame another session holds as frame-claimed', async () => {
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

    const response = await remove({ ref: HERO, index: CAPTION, hash: hash() })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'frame-claimed' },
    })
    expect(read()).toBe(original)
  })
})
