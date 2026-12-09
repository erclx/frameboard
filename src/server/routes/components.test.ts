import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { LiftRules } from '@/server/components/lift'
import { contentHash, parseFrame } from '@/server/edit/address'
import { History } from '@/server/history/stack'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { componentRoutes } from './components'

const TOKEN = 'a'.repeat(64)

/** `fb-button` in two variants, with a default slot. */
const BUTTON = [
  '<!doctype html>',
  '<html lang="en">',
  '<head><style>',
  ':host { display: contents; }',
  ':host([variant="primary"]) button { background: var(--primary-fill); }',
  ':host([variant="ghost"]) button { background: none; }',
  '</style></head>',
  '<body>',
  '<button data-name="Button" style="padding: 8px 12px; font-weight: 600"><slot>Button</slot></button>',
  '</body>',
  '</html>',
  '',
].join('\n')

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
      })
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
          },
          { tag: 'slot', name: 'slot', text: 'Button', style: {} },
        ],
      })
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
  })
})
