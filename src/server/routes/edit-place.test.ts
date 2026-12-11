import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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
/** The `<h1>` in the fixture's hero, by `querySelectorAll('*')` order. */
const HEADLINE = 5
const CAPTION = 6

describe('editRoutes place', () => {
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

  /** Writes the file as an agent would, behind the hash a placement was read at. */
  function agentWrites(next: string) {
    writeFileSync(path(), next)
  }

  describe('POST /api/frames/place', () => {
    /** The `<code>` inside the caption, a static `<p>`. */
    const COMMAND = 7

    function place(body: unknown) {
      return editRoutes(
        board.root,
        {
          token: () => TOKEN,
          key: 'b'.repeat(64),
          cookieName: 'frameboard-key-111111111111',
          isOwnOrigin: () => false,
        },
        history,
      ).request('/api/frames/place', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${TOKEN}`,
        },
        body: JSON.stringify(body),
      })
    }

    const commandAt = () => ({
      ref: HERO,
      hash: hash(),
      index: COMMAND,
      spot: { left: 12, top: 8 },
    })

    describe('several at once', () => {
      it('places every element as one step one undo puts back', async () => {
        const original = read()

        const response = await place({
          ref: HERO,
          hash: hash(),
          places: [
            { index: HEADLINE, spot: { left: 1, top: 2 } },
            { index: CAPTION, spot: { left: 3, top: 4 } },
          ],
        })

        expect(await response.json()).toMatchObject({
          ok: true,
          data: {
            index: CAPTION,
            placed: [{ index: HEADLINE }, { index: CAPTION }],
          },
        })
        expect(read()).toContain('left: 1px')
        expect(read()).toContain('left: 3px')
        expect(read().match(/position: absolute/g)).toHaveLength(2)
        expect(history.counts().undo).toBe(1)
        await history.undo()
        expect(read()).toBe(original)
      })

      it('undoes a child picked ahead of the static parent also placed', async () => {
        const original = read()

        const response = await place({
          ref: HERO,
          hash: hash(),
          places: [
            { index: COMMAND, spot: { left: 1, top: 2 } },
            { index: CAPTION, spot: { left: 3, top: 4 } },
          ],
        })

        expect(await response.json()).toMatchObject({
          ok: true,
          data: {
            index: CAPTION,
            placed: [{ index: COMMAND }, { index: CAPTION }],
          },
        })
        expect(read()).not.toContain('position: relative')
        await history.undo()
        expect(read()).toBe(original)
      })

      it('writes a static parent the siblings share once', async () => {
        writeFileSync(
          path(),
          read().replace(
            '</body>',
            '<div data-name="Box"><span>a</span><span>b</span></div>\n  </body>',
          ),
        )
        const original = read()
        const spans = parseFrame(original).elements.flatMap((element, index) =>
          element.tagName === 'span' ? [index] : [],
        )

        await place({
          ref: HERO,
          hash: hash(),
          places: spans.map((index) => ({
            index,
            spot: { left: 1, top: 2 },
          })),
        })

        expect(read().match(/position: relative/g)).toHaveLength(1)
        expect(read().match(/position: absolute/g)).toHaveLength(2)
        await history.undo()
        expect(read()).toBe(original)
      })

      it('freezes a parent the siblings each held once, which one undo puts back', async () => {
        writeFileSync(
          path(),
          read().replace(
            '</body>',
            '<div data-name="Box" style="display: inline-flex"><span>a</span><span>b</span></div>\n  </body>',
          ),
        )
        const original = read()
        const spans = parseFrame(original).elements.flatMap((element, index) =>
          element.tagName === 'span' ? [index] : [],
        )

        await place({
          ref: HERO,
          hash: hash(),
          places: spans.map((index) => ({
            index,
            spot: { left: 1, top: 2, parent: { width: 40.5 } },
          })),
        })

        expect(read()).toContain(
          '<div data-name="Box" style="display: inline-flex; position: relative; width: 40.5px">',
        )
        expect(history.counts().undo).toBe(1)
        await history.undo()
        expect(read()).toBe(original)
      })

      it('writes the container styles and places its children as one step one undo puts back', async () => {
        const ROW =
          '<div data-name="Row" style="display: flex; flex-direction: row; gap: 70px"><span>a</span><span>b</span><span>c</span></div>'
        writeFileSync(path(), read().replace('</body>', `${ROW}\n  </body>`))
        const original = read()
        const elements = parseFrame(original).elements
        const row = elements.findIndex((element) =>
          element.attrs.some(
            ({ name, value }) => name === 'data-name' && value === 'Row',
          ),
        )
        const spans = elements.flatMap((element, index) =>
          element.tagName === 'span' ? [index] : [],
        )

        const response = await place({
          ref: HERO,
          hash: hash(),
          styles: {
            index: row,
            declarations: [
              { property: 'display', value: 'block' },
              { property: 'flex-direction', value: '' },
              { property: 'gap', value: '' },
              { property: 'height', value: '87px' },
            ],
          },
          places: spans.map((index, at) => ({
            index,
            spot: { left: at * 120, top: 0 },
          })),
        })

        expect(response.status).toBe(200)
        expect(read()).toContain(
          '<div data-name="Row" style="display: block; height: 87px; position: relative"><span style="position: absolute; left: 0px; top: 0px">a</span>',
        )
        expect(read()).not.toContain('flex-direction')
        expect(history.counts().undo).toBe(1)
        await history.undo()
        expect(read()).toBe(original)
      })

      it('refuses whole on one bad index, writing nothing', async () => {
        const original = read()

        const response = await place({
          ref: HERO,
          hash: hash(),
          places: [
            { index: HEADLINE, spot: { left: 1, top: 2 } },
            { index: 999, spot: { left: 3, top: 4 } },
          ],
        })

        expect(response.status).toBe(409)
        expect(read()).toBe(original)
        expect(history.counts().undo).toBe(0)
      })
    })

    it('writes the static parent and the element, answering the hash written', async () => {
      const original = read()

      const response = await place(commandAt())

      expect(await response.json()).toEqual({
        ok: true,
        data: { ref: HERO, index: COMMAND, hash: hash(), sized: [] },
      })
      expect(read()).toBe(
        original
          .replace(
            '<p data-name="Caption">',
            '<p data-name="Caption" style="position: relative">',
          )
          .replace(
            'style="font-family: var(--font-mono)"',
            'style="font-family: var(--font-mono); position: absolute; left: 12px; top: 8px"',
          ),
      )
    })

    it('records both tags as one step, which one undo puts back', async () => {
      const original = read()
      await place(commandAt())

      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(read()).toBe(original)
    })

    it('refuses the whole undo once an agent changed the parent, keeping both tags', async () => {
      await place(commandAt())
      writeFileSync(
        path(),
        read().replace('data-name="Caption"', 'data-name="Note"'),
      )
      const agent = read()

      await expect(history.undo()).rejects.toMatchObject({
        code: 'undo-overtaken',
      })

      expect(read()).toBe(agent)
    })

    it('puts the element back in the flow as its own step', async () => {
      await place(commandAt())
      const placed = read()

      await place({ ...commandAt(), spot: null })

      expect(read()).toBe(
        placed.replace('; position: absolute; left: 12px; top: 8px', ''),
      )
      expect(history.counts().undo).toBe(2)
    })

    it('answers the sizes a placement wrote, and drops them back in flow', async () => {
      const original = read()
      // The Caption holds an element, so a placement sizes it, where text alone it would not.
      const response = await place({
        ...commandAt(),
        index: CAPTION,
        spot: { left: 12, top: 8, width: 120 },
      })
      const answered = (await response.json()) as { data: { sized: string[] } }

      await place({
        ...commandAt(),
        index: CAPTION,
        spot: null,
        drop: answered.data.sized,
      })

      expect([answered.data.sized, read()]).toEqual([['width'], original])
    })

    it('releases the parent it froze back in flow, leaving the frame as it was', async () => {
      const original = read()
      await place({
        ...commandAt(),
        spot: { left: 12, top: 8, parent: { width: 274.77, height: 161 } },
      })

      await place({
        ...commandAt(),
        spot: null,
        release: { parent: { width: '274.77px', height: '161px' } },
      })

      expect(read()).toBe(
        original.replace(
          '<p data-name="Caption">',
          '<p data-name="Caption" style="position: relative">',
        ),
      )
    })

    it('refuses stale-address on the old hash, writing nothing', async () => {
      const sent = commandAt()
      agentWrites(read().replace('hero</h1>', 'Agent</h1>'))
      const agent = read()

      const response = await place(sent)

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'stale-address' },
      })
      expect(read()).toBe(agent)
      expect(history.counts().undo).toBe(0)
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

      const response = await place(commandAt())

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'frame-claimed' },
      })
      expect(read()).toBe(original)
    })
  })
})
