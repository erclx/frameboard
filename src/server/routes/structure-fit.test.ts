import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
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

describe('POST /api/frame/fit', () => {
  let board: FixtureBoard
  let history: History
  let app: ReturnType<typeof structureRoutes>
  /** Whether each measure asked for the content's width. */
  let hugged: boolean[]

  beforeEach(() => {
    board = copyFixtureBoard('live')
    history = new History(board.root)
    hugged = []
    // Content 1200 px wide where its width is measured, and 632 px tall.
    app = structureRoutes(board.root, ACCESS, history, async (frame, box) => {
      const fits = box === undefined && frame.hugWidth
      hugged.push(fits)
      const width = fits ? 1200 : (box ?? frame.box).width
      return { width, height: 632, contentWidth: width, empty: false }
    })
  })

  afterEach(() => {
    board.cleanup()
  })

  function post(body: unknown) {
    return app.request('/api/frame/fit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...BEARER },
      body: JSON.stringify(body),
    })
  }

  const HERO = { x: 0, y: 0, width: 1440, height: 900 }
  const layoutPath = () => join(board.root, 'studio/home/layout.json')
  const frames = () => JSON.parse(readFileSync(layoutPath(), 'utf8')).frames
  const setHero = (fields: Record<string, unknown>) => {
    const layout = JSON.parse(readFileSync(layoutPath(), 'utf8'))
    Object.assign(layout.frames.hero, fields)
    writeFileSync(layoutPath(), JSON.stringify(layout))
  }

  it('hugs both axes in one undoable step', async () => {
    const response = await post({
      refs: ['studio/home/hero'],
      expected: { 'studio/home/hero': HERO },
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      ok: true,
      data: [{ ref: 'studio/home/hero' }],
    })
    expect(hugged).toEqual([true])
    expect(frames().hero).toMatchObject({
      width: 1200,
      height: 632,
      hugWidth: true,
      hugHeight: true,
    })
    expect(history.counts().undo).toBe(1)
    await history.undo()
    expect(frames().hero).toMatchObject({ width: 1440, height: 900 })
    expect(frames().hero.hugWidth).toBeFalsy()
  })

  it('leaves the width of a frame showing its device, fitting its height', async () => {
    const box = { width: 390, height: 844 }
    setHero({ ...box, showDevice: true })

    await post({
      refs: ['studio/home/hero'],
      expected: { 'studio/home/hero': { x: 0, y: 0, ...box } },
    })

    expect(hugged).toEqual([false])
    expect(frames().hero).toMatchObject({
      width: 390,
      height: 686,
      hugHeight: true,
    })
    expect(frames().hero.hugWidth).toBeFalsy()
  })

  it('refuses a frame moved since its expected box with stale-layout, writing nothing', async () => {
    const response = await post({
      refs: ['studio/home/hero'],
      expected: { 'studio/home/hero': { ...HERO, x: 40 } },
    })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      error: { code: 'stale-layout' },
    })
    expect(history.counts().undo).toBe(0)
  })

  it('refuses usage for a frame given no expected box', async () => {
    const response = await post({ refs: ['studio/home/hero'], expected: {} })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: { code: 'usage' } })
  })

  it('refuses with browser-not-found, 503, where no browser runs', async () => {
    app = structureRoutes(board.root, ACCESS, history)

    const response = await post({
      refs: ['studio/home/hero'],
      expected: { 'studio/home/hero': HERO },
    })

    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      error: { code: 'browser-not-found' },
    })
  })
})
