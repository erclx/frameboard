import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { START_PAGE } from '@/shared/board-files'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { claim } from '../claims/store'
import { contentHash } from '../edit/address'
import { History } from '../history/stack'
import { structureRoutes } from './structure'

const TOKEN = 'a'.repeat(64)
const BEARER = { authorization: `Bearer ${TOKEN}` }
const ACCESS = {
  token: () => TOKEN,
  key: 'b'.repeat(64),
  cookieName: 'frameboard-key-111111111111',
  isOwnOrigin: () => false,
}

// hero: <body 5><h1 6/><img 7/></body>, mobile: <body 5><h1 6/></body>
const HERO = 'studio/home/hero'
const MOBILE = 'studio/home/mobile'
const BODY = 5
const H1 = 6
const IMG = 7

describe('the element clipboard', () => {
  let board: FixtureBoard
  let history: History
  let app: ReturnType<typeof structureRoutes>

  beforeEach(() => {
    board = copyFixtureBoard('live')
    history = new History(board.root)
    app = structureRoutes(board.root, ACCESS, history)
  })

  afterEach(() => {
    board.cleanup()
  })

  function post(path: string, body: unknown) {
    return app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...BEARER },
      body: JSON.stringify(body),
    })
  }

  const file = (ref: string) => join(board.root, `${ref}.html`)
  const read = (ref: string) => readFileSync(file(ref), 'utf8')
  const hashOf = (ref: string) => contentHash(readFileSync(file(ref)))
  const named = (ref: string, ...indexes: number[]) =>
    indexes.map((index) => ({ ref, hash: hashOf(ref), index }))
  const into = (ref: string, before: number | null = null) => ({
    into: { ref, hash: hashOf(ref), parent: BODY, before },
  })

  it('answers how many elements it holds and that they are elements', async () => {
    const response = await post('/api/clipboard/copy', {
      elements: named(HERO, H1, IMG),
    })

    expect(await response.json()).toEqual({
      ok: true,
      data: { held: 2, kind: 'elements' },
    })
  })

  it('pastes a copied element into another frame of the page as one step', async () => {
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })

    const response = await post('/api/clipboard/paste', into(MOBILE, H1))

    expect(await response.json()).toMatchObject({
      ok: true,
      data: { ref: MOBILE, indexes: [H1], hash: hashOf(MOBILE) },
    })
    expect(read(MOBILE)).toMatch(/<body>\s*<img src="..\/assets\/dot.svg"/)
    expect(read(HERO)).toContain('<img')
    expect(history.counts().undo).toBe(1)
  })

  it('undoes a paste, leaving the frame as it was', async () => {
    const bytes = read(MOBILE)
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })
    await post('/api/clipboard/paste', into(MOBILE))

    await history.undo()

    expect(read(MOBILE)).toBe(bytes)
  })

  it('cuts an element out of its frame as one step, holding it to paste', async () => {
    const response = await post('/api/clipboard/cut', {
      elements: named(HERO, IMG),
    })

    expect(await response.json()).toMatchObject({
      ok: true,
      data: { held: 1, kind: 'elements', ref: HERO, hash: hashOf(HERO) },
    })
    expect(read(HERO)).not.toContain('<img')
    expect(history.counts().undo).toBe(1)
    await post('/api/clipboard/paste', into(MOBILE))
    expect(read(MOBILE)).toContain('<img')
  })

  it('pastes the frames copied after the elements, and the elements copied after the frames', async () => {
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })
    await post('/api/clipboard/copy', { refs: [HERO] })

    const elements = await post('/api/clipboard/paste', into(MOBILE))
    const frames = await post('/api/clipboard/paste', { ref: 'studio/home' })

    expect([elements.status, frames.status]).toEqual([400, 200])
  })

  it('refuses a frame paste while it holds elements, writing nothing', async () => {
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })

    const response = await post('/api/clipboard/paste', { ref: 'studio/home' })

    expect(response.status).toBe(400)
    expect(history.counts().undo).toBe(0)
  })

  it('refuses a copy at bytes the frame no longer holds', async () => {
    const response = await post('/api/clipboard/copy', {
      elements: [{ ref: HERO, hash: 'c'.repeat(64), index: IMG }],
    })

    expect(response.status).toBe(409)
  })

  it('refuses elements named across two frames', async () => {
    const response = await post('/api/clipboard/copy', {
      elements: [...named(HERO, IMG), ...named(MOBILE, H1)],
    })

    expect(response.status).toBe(400)
  })

  it('refuses to cut a locked element, holding and writing nothing', async () => {
    writeFileSync(file(HERO), read(HERO).replace('<img', '<img data-locked'))

    const response = await post('/api/clipboard/cut', {
      elements: named(HERO, IMG),
    })

    expect(response.status).toBe(409)
    expect(read(HERO)).toContain('<img')
    expect(history.counts().undo).toBe(0)
  })

  it('refuses a paste into a frame an agent holds, writing nothing', async () => {
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })
    await claim(
      board.root,
      {
        frame: MOBILE,
        session: 'sess-a',
        agent: 'claude',
        tag: 'claude · studio',
      },
      new Date(),
    )
    const bytes = read(MOBILE)

    const response = await post('/api/clipboard/paste', into(MOBILE))

    expect(response.status).toBe(409)
    expect(read(MOBILE)).toBe(bytes)
  })

  it('refuses a paste into a locked frame', async () => {
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })
    await post('/api/frame/flag', { refs: [MOBILE], flag: 'locked', on: true })

    const response = await post('/api/clipboard/paste', into(MOBILE))

    expect(response.status).toBe(423)
  })

  it('refuses a paste into another project, whose assets the markup does not name', async () => {
    await post('/api/project/add', { name: 'other' })
    const added = await post('/api/frame/add', {
      ref: `other/${START_PAGE}/card`,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
    })
    const { data } = (await added.json()) as { data: { ref: string } }
    await post('/api/clipboard/copy', { elements: named(HERO, IMG) })

    const response = await post('/api/clipboard/paste', {
      into: {
        ref: data.ref,
        hash: hashOf(data.ref),
        parent: BODY,
        before: null,
      },
    })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      error: { message: expect.stringContaining('a frame of studio') },
    })
  })
})
