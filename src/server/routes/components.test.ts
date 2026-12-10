import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { claim } from '@/server/claims/store'
import type { LiftRules } from '@/server/components/lift'
import { contentHash, parseFrame } from '@/server/edit/address'
import { History } from '@/server/history/stack'
import { readNotes } from '@/server/notes/store'
import type { MainFacts } from '@/shared/records/components'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { componentRoutes } from './components'

const TOKEN = 'a'.repeat(64)

/** `fb-button` in two variants, with a default slot. */
const BUTTON = readFileSync(
  join(
    import.meta.dirname,
    '../../../test/fixtures/frames/component-button.html',
  ),
  'utf8',
)

/** `fb-button` exposing an `icon` part and a `label` part. */
const PARTS = readFileSync(
  join(
    import.meta.dirname,
    '../../../test/fixtures/frames/component-parts.html',
  ),
  'utf8',
)

/** The settings frame with its first copy's label overridden. */
const OVERRIDDEN =
  '<!doctype html><html lang="en"><head><title>Settings</title><style>#save::part(label) { color: var(--primary); }</style></head><body><h1>Settings</h1><fb-button id="save" variant="primary">Save changes</fb-button><fb-button variant="ghost">Cancel</fb-button></body></html>'

/**
 * The demo state a reel films: a project holding `fb-button` in two variants
 * and four copies across two frames, and a plain heading to make one from.
 */
function demoBoard(): TempBoard {
  return writeBoard({
    'site/project.json': '{ "version": 1, "pages": ["home"] }\n',
    'site/home/settings.html':
      '<!doctype html><html lang="en"><head><title>Settings</title></head><body><h1>Settings</h1><fb-button variant="primary">Save changes</fb-button><fb-button variant="ghost">Cancel</fb-button></body></html>',
    'site/home/checkout.html':
      '<!doctype html><html lang="en"><head><title>Checkout</title></head><body><fb-button variant="primary">Pay</fb-button><fb-button>Back</fb-button><fb-gone>Old</fb-gone></body></html>',
    'site/assets/components/fb-button.html': BUTTON,
  })
}

describe('componentRoutes', () => {
  let board: TempBoard
  let history: History
  let lifted: { ref: string; index: number }[]

  beforeEach(() => {
    board = demoBoard()
    history = new History(board.root)
    lifted = []
  })

  afterEach(() => {
    board.cleanup()
  })

  const lift: LiftRules = async (frame, index) => {
    lifted.push({ ref: frame.ref, index })
    return {
      css: ':host { display: contents; }\nh1 { font-size: 32px; }',
      dropped: [],
      sheets: [],
    }
  }

  function routes(withLift = true) {
    return componentRoutes(
      board.root,
      {
        token: () => TOKEN,
        key: 'b'.repeat(64),
        cookieName: 'frameboard-key-111111111111',
        isOwnOrigin: () => false,
      },
      history,
      withLift ? { lift } : {},
    )
  }

  function get(path: string) {
    return routes().request(path)
  }

  function post(
    path: string,
    body: unknown,
    authorized = true,
    withLift = true,
  ) {
    return routes(withLift).request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorized ? { authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify(body),
    })
  }

  const file = (path: string) => join(board.root, path)
  const hashOf = (path: string) => contentHash(readFileSync(file(path)))
  const SETTINGS = 'site/home/settings.html'
  const MAIN = 'site/assets/components/fb-button.html'
  /** Element indexes in the settings frame, in document order. */
  const HEADING = 4
  const SAVE = 5

  describe('GET /api/components', () => {
    it('lists each main with its variants, slots, and the frames holding a copy', async () => {
      const response = await get('/api/components?project=site')
      const body = await response.json()

      expect(response.status).toBe(200)
      expect(body.data).toEqual({
        project: 'site',
        components: [
          {
            name: 'fb-button',
            path: 'assets/components/fb-button.html',
            frames: ['site/home/checkout', 'site/home/settings'],
            components: [],
            orphaned: false,
            variants: [{ name: 'variant', values: ['primary', 'ghost'] }],
            slots: [''],
          },
          {
            name: 'fb-gone',
            path: 'assets/components/fb-gone.html',
            frames: ['site/home/checkout'],
            components: [],
            orphaned: true,
            variants: [],
            slots: [],
          },
        ],
      })
    })

    it('refuses a project the board does not hold', async () => {
      const response = await get('/api/components?project=nowhere')

      expect(response.status).toBe(404)
      expect((await response.json()).error.code).toBe('project-not-found')
    })
  })

  describe('GET /api/components/copy', () => {
    it("answers a copy's variant values and the element holding each slot's text", async () => {
      const response = await get(
        `/api/components/copy?ref=site/home/settings&index=${SAVE}`,
      )
      const body = await response.json()

      expect(body.data).toEqual({
        ref: 'site/home/settings',
        hash: hashOf(SETTINGS),
        index: SAVE,
        name: 'fb-button',
        main: true,
        variants: [{ name: 'variant', values: ['primary', 'ghost'] }],
        values: { variant: 'primary' },
        slots: [{ name: '', index: SAVE, text: 'Save changes' }],
        parts: [],
      })
    })

    it("answers each part of the copy's main with what the copy's own rule sets", async () => {
      writeFileSync(file(MAIN), PARTS)
      writeFileSync(file(SETTINGS), OVERRIDDEN)

      const response = await get(
        `/api/components/copy?ref=site/home/settings&index=${SAVE + 1}`,
      )

      expect((await response.json()).data.parts).toEqual([
        { name: 'icon', style: {} },
        { name: 'label', style: { color: 'var(--primary)' } },
      ])
    })

    it('names a copy whose main is gone, with nothing to set', async () => {
      const response = await get(
        '/api/components/copy?ref=site/home/checkout&index=6',
      )
      const body = await response.json()

      expect(body.data).toMatchObject({
        name: 'fb-gone',
        main: false,
        variants: [],
        slots: [],
        parts: [],
      })
    })

    it('refuses an element that is no copy', async () => {
      const response = await get(
        `/api/components/copy?ref=site/home/settings&index=${HEADING}`,
      )

      expect(response.status).toBe(404)
      expect((await response.json()).error.code).toBe('component-not-found')
    })
  })

  describe('GET /api/components/main', () => {
    it("answers the main's hash, variants, and body elements with their inline styles", async () => {
      const response = await get(
        '/api/components/main?project=site&name=fb-button',
      )
      const body = await response.json()

      expect(body.data).toMatchObject({
        project: 'site',
        name: 'fb-button',
        hash: hashOf(MAIN),
        slots: [''],
        elements: [
          {
            tag: 'button',
            name: 'Button',
            text: null,
            style: { padding: '8px 12px', 'font-weight': '600' },
            part: null,
          },
          { tag: 'slot', name: 'slot', text: 'Button', style: {}, part: null },
        ],
      })
    })

    it('answers the part each element names', async () => {
      writeFileSync(file(MAIN), PARTS)

      const response = await get(
        '/api/components/main?project=site&name=fb-button',
      )

      const { elements } = (await response.json()).data as MainFacts
      expect(elements.map(({ tag, part }) => [tag, part])).toEqual([
        ['button', null],
        ['svg', 'icon'],
        ['circle', null],
        ['span', 'label'],
        ['slot', null],
      ])
    })

    it('refuses a name with no main', async () => {
      const response = await get(
        '/api/components/main?project=site&name=fb-gone',
      )

      expect(response.status).toBe(404)
    })
  })

  describe('POST /api/components/create', () => {
    it('writes a main from the element and swaps a copy into its place', async () => {
      const response = await post('/api/components/create', {
        ref: 'site/home/settings',
        index: HEADING,
        hash: hashOf(SETTINGS),
        name: 'fb-title',
      })
      const body = await response.json()

      expect(response.status).toBe(200)
      expect(body.data).toMatchObject({
        ref: 'site/home/settings',
        name: 'fb-title',
        path: 'assets/components/fb-title.html',
        index: HEADING,
        hash: hashOf(SETTINGS),
      })
      expect(lifted).toEqual([{ ref: 'site/home/settings', index: HEADING }])
      expect(readFileSync(file(SETTINGS), 'utf8')).toContain(
        '<fb-title>Settings</fb-title>',
      )
      expect(
        readFileSync(file('site/assets/components/fb-title.html'), 'utf8'),
      ).toContain('<h1><slot>Settings</slot></h1>')
    })

    it('records one undo step taking back both the swap and the main', async () => {
      const before = readFileSync(file(SETTINGS), 'utf8')
      await post('/api/components/create', {
        ref: 'site/home/settings',
        index: HEADING,
        hash: hashOf(SETTINGS),
        name: 'fb-title',
      })

      await history.undo()

      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(before)
      expect(existsSync(file('site/assets/components/fb-title.html'))).toBe(
        false,
      )
    })

    it('refuses a name a main holds, writing nothing', async () => {
      const before = readFileSync(file(SETTINGS), 'utf8')

      const response = await post('/api/components/create', {
        ref: 'site/home/settings',
        index: HEADING,
        hash: hashOf(SETTINGS),
        name: 'fb-button',
      })

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('component-exists')
      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(before)
    })

    it('refuses a name no custom element may take', async () => {
      const response = await post('/api/components/create', {
        ref: 'site/home/settings',
        index: HEADING,
        hash: hashOf(SETTINGS),
        name: 'Title',
      })

      expect(response.status).toBe(400)
      expect((await response.json()).error.code).toBe('invalid-component-name')
    })

    it('refuses a stale hash, writing nothing', async () => {
      const response = await post('/api/components/create', {
        ref: 'site/home/settings',
        index: HEADING,
        hash: 'c'.repeat(64),
        name: 'fb-title',
      })

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('stale-address')
      expect(existsSync(file('site/assets/components/fb-title.html'))).toBe(
        false,
      )
    })

    it('refuses a board running no browser', async () => {
      const response = await post(
        '/api/components/create',
        {
          ref: 'site/home/settings',
          index: HEADING,
          hash: hashOf(SETTINGS),
          name: 'fb-title',
        },
        true,
        false,
      )

      expect(response.status).toBe(503)
    })

    it('refuses a request with no writer', async () => {
      const response = await post(
        '/api/components/create',
        {
          ref: 'site/home/settings',
          index: HEADING,
          hash: hashOf(SETTINGS),
          name: 'fb-title',
        },
        false,
      )

      expect(response.status).toBe(401)
    })
  })

  describe('POST /api/components/edit', () => {
    const buttonIndex = () =>
      parseFrame(readFileSync(file(MAIN), 'utf8')).elements.findIndex(
        (element) => element.tagName === 'button',
      )

    it("writes an inline style on the main's element and records an undo step", async () => {
      const response = await post('/api/components/edit', {
        project: 'site',
        name: 'fb-button',
        index: buttonIndex(),
        hash: hashOf(MAIN),
        change: { kind: 'style', property: 'border-radius', value: '8px' },
      })
      const body = await response.json()

      expect(response.status).toBe(200)
      expect(body.data).toEqual({
        project: 'site',
        name: 'fb-button',
        index: buttonIndex(),
        hash: hashOf(MAIN),
      })
      expect(readFileSync(file(MAIN), 'utf8')).toContain('border-radius: 8px')
      expect(history.counts().undo).toBe(1)
    })

    it('refuses a stale hash, writing nothing', async () => {
      const before = readFileSync(file(MAIN), 'utf8')
      writeFileSync(file(MAIN), `${before}\n`)

      const response = await post('/api/components/edit', {
        project: 'site',
        name: 'fb-button',
        index: buttonIndex(),
        hash: contentHash(before),
        change: { kind: 'style', property: 'color', value: 'red' },
      })

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('stale-address')
    })

    it('refuses a main that does not exist', async () => {
      const response = await post('/api/components/edit', {
        project: 'site',
        name: 'fb-gone',
        index: 0,
        hash: hashOf(MAIN),
        change: { kind: 'text', value: 'x' },
      })

      expect(response.status).toBe(404)
    })

    it("names a part on the main's element", async () => {
      const response = await post('/api/components/edit', {
        project: 'site',
        name: 'fb-button',
        index: buttonIndex(),
        hash: hashOf(MAIN),
        change: { kind: 'part', value: ' box  label ' },
      })

      expect(response.status).toBe(200)
      expect(readFileSync(file(MAIN), 'utf8')).toMatch(
        /<button [^>]*part="box label">/,
      )
    })

    it('drops the attribute for a part named nothing', async () => {
      writeFileSync(file(MAIN), PARTS.replace('<button', '<button part="box"'))

      await post('/api/components/edit', {
        project: 'site',
        name: 'fb-button',
        index: buttonIndex(),
        hash: hashOf(MAIN),
        change: { kind: 'part', value: '' },
      })

      expect(readFileSync(file(MAIN), 'utf8')).toBe(PARTS)
    })

    it('refuses a part name CSS would read as syntax, writing nothing', async () => {
      const response = await post('/api/components/edit', {
        project: 'site',
        name: 'fb-button',
        index: buttonIndex(),
        hash: hashOf(MAIN),
        change: { kind: 'part', value: 'label a)b' },
      })

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('invalid-edit')
      expect(readFileSync(file(MAIN), 'utf8')).toBe(BUTTON)
    })
  })

  describe('POST /api/components/part', () => {
    const set = (property: string, value: string) => ({
      kind: 'style',
      property,
      value,
    })

    function override(change: object, overrides: object = {}) {
      return post('/api/components/part', {
        ref: 'site/home/settings',
        index: SAVE,
        hash: hashOf(SETTINGS),
        part: 'label',
        change,
        ...overrides,
      })
    }

    beforeEach(() => {
      writeFileSync(file(MAIN), PARTS)
    })

    it("writes the copy's rule into its frame, answering where the copy moved", async () => {
      const response = await override(set('color', 'var(--primary)'))

      expect(response.status).toBe(200)
      expect((await response.json()).data).toEqual({
        ref: 'site/home/settings',
        index: SAVE + 1,
        hash: hashOf(SETTINGS),
      })
      const written = readFileSync(file(SETTINGS), 'utf8')
      expect(written).toContain(
        '#fb-button-1::part(label) {\n  color: var(--primary);\n}',
      )
      expect(written).toContain(
        '<fb-button variant="primary" id="fb-button-1">Save changes</fb-button><fb-button variant="ghost">Cancel</fb-button>',
      )
    })

    it('clears a part, keeping the copy', async () => {
      writeFileSync(file(SETTINGS), OVERRIDDEN)

      const response = await override({ kind: 'clear' }, { index: SAVE + 1 })

      expect(response.status).toBe(200)
      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(
        OVERRIDDEN.replace('#save::part(label) { color: var(--primary); }', ''),
      )
    })

    it('takes one undo step to restore the file', async () => {
      const before = readFileSync(file(SETTINGS), 'utf8')
      await override(set('color', 'red'))
      expect(history.counts().undo).toBe(1)

      await history.undo()

      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(before)
    })

    it('records no step for a clear with nothing to drop', async () => {
      const response = await override({ kind: 'clear' })

      expect(response.status).toBe(200)
      expect(history.counts().undo).toBe(0)
    })

    it('carries a note on the copy to where the new sheet moved it', async () => {
      const notes = file('site/home/notes.json')
      writeFileSync(
        notes,
        JSON.stringify({
          version: 1,
          notes: [
            {
              id: 'n_00000001',
              number: 1,
              frame: 'settings',
              anchor: { index: SAVE, hash: hashOf(SETTINGS) },
              text: 'Louder',
              from: 'developer',
              author: null,
              session: null,
              to: null,
              state: 'open',
              thread: null,
              createdAt: '2026-12-10T00:00:00.000Z',
              updatedAt: '2026-12-10T00:00:00.000Z',
            },
          ],
        }),
      )

      await override(set('color', 'red'))

      const [note] = (await readNotes(notes)).notes
      expect(note?.anchor?.known).toEqual({ [hashOf(SETTINGS)]: SAVE + 1 })
    })

    it('refuses a frame an agent changed since the copy was read', async () => {
      const hash = hashOf(SETTINGS)
      writeFileSync(file(SETTINGS), OVERRIDDEN)

      const response = await override(set('color', 'red'), { hash })

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('stale-address')
      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(OVERRIDDEN)
    })

    it('refuses a frame another session holds', async () => {
      await claim(
        board.root,
        {
          frame: 'site/home/settings',
          session: 'sess-a',
          agent: 'claude',
          tag: 'claude · site',
        },
        new Date(),
      )
      const before = readFileSync(file(SETTINGS), 'utf8')

      const response = await override(set('color', 'red'))

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('frame-claimed')
      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(before)
    })

    it('refuses a value that would end the declaration, writing nothing', async () => {
      const before = readFileSync(file(SETTINGS), 'utf8')

      const response = await override(set('color', 'red; } body { margin: 0'))

      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe('invalid-edit')
      expect(readFileSync(file(SETTINGS), 'utf8')).toBe(before)
    })

    it('refuses a request with no writer', async () => {
      const response = await post(
        '/api/components/part',
        {
          ref: 'site/home/settings',
          index: SAVE,
          hash: hashOf(SETTINGS),
          part: 'label',
          change: { kind: 'clear' },
        },
        false,
      )

      expect(response.status).toBe(401)
    })
  })
})
