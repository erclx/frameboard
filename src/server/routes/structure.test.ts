import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { renameFolder } from '../board/folders'
import { boardTitle, renameBoard } from '../board/root'
import { scanBoard, scanProject } from '../board/scan'
import { claim, release, reserve } from '../claims/store'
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

describe('structureRoutes', () => {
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

  function post(
    path: string,
    body: unknown,
    headers: Record<string, string> = BEARER,
  ) {
    return app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  }

  const pageOrder = () =>
    JSON.parse(readFileSync(join(board.root, 'studio/project.json'), 'utf8'))
      .pages

  it('refuses a request with no writer and writes nothing', async () => {
    const response = await post('/api/page/add', { ref: 'studio/billing' }, {})

    expect(response.status).toBe(401)
    expect(existsSync(join(board.root, 'studio/billing'))).toBe(false)
  })

  it('answers usage for a body missing its ref', async () => {
    const response = await post('/api/page/rename', { name: 'start' })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      ok: false,
      error: { code: 'usage' },
    })
  })

  it('answers name-taken with 409 and records nothing', async () => {
    const response = await post('/api/page/rename', {
      ref: 'studio/home',
      name: 'pricing',
    })

    expect(response.status).toBe(409)
    expect(history.counts().undo).toBe(0)
  })

  it('adds a page, answering its record, and records one step', async () => {
    const response = await post('/api/page/add', {
      ref: 'studio/billing',
      index: 1,
    })

    expect(await response.json()).toMatchObject({
      ok: true,
      data: { ref: 'studio/billing', index: 1 },
    })
    expect(history.counts()).toEqual({ undo: 1, redo: 0 })
  })

  it('undoes an add back to the page beside it', async () => {
    await post('/api/page/add', { ref: 'studio/billing', index: 1 })

    const answer = await history.undo()

    expect(answer.page).toBe('studio/home')
    expect(existsSync(join(board.root, 'studio/billing'))).toBe(false)
    expect(pageOrder()).toEqual(['home', 'pricing'])
  })

  it('duplicates a page and undoes it back to the source', async () => {
    await post('/api/page/duplicate', { ref: 'studio/home' })

    const answer = await history.undo()

    expect(answer.page).toBe('studio/home')
    expect(existsSync(join(board.root, 'studio/home-2'))).toBe(false)
  })

  it('renames a page and undoes it back to the old name', async () => {
    await post('/api/page/rename', { ref: 'studio/home', name: 'start' })

    const answer = await history.undo()

    expect(answer.page).toBe('studio/home')
    expect(pageOrder()).toEqual(['home', 'pricing'])
  })

  it('records a page rename as a rename, for the board to keep its frames', async () => {
    const wrote: unknown[] = []
    history = new History(board.root, undefined, (step) =>
      wrote.push(step.renamed),
    )
    app = structureRoutes(board.root, ACCESS, history)

    await post('/api/page/rename', { ref: 'studio/home', name: 'start' })

    expect(wrote).toEqual([{ before: 'studio/home', after: 'studio/start' }])
  })

  it('records no rename for a page duplicate', async () => {
    const wrote: unknown[] = []
    history = new History(board.root, undefined, (step) =>
      wrote.push(step.renamed),
    )
    app = structureRoutes(board.root, ACCESS, history)

    await post('/api/page/duplicate', { ref: 'studio/home' })

    expect(wrote).toEqual([undefined])
  })

  it('moves a page and undoes the order', async () => {
    await post('/api/page/move', { ref: 'studio/pricing', index: 0 })
    expect(pageOrder()).toEqual(['pricing', 'home'])

    await history.undo()

    expect(pageOrder()).toEqual(['home', 'pricing'])
  })

  it('records no step for a move onto its own place', async () => {
    await post('/api/page/move', { ref: 'studio/home', index: 0 })

    expect(history.counts().undo).toBe(0)
  })

  it('deletes a page, answering the page beside it after redo', async () => {
    const response = await post('/api/page/delete', { ref: 'studio/home' })
    expect(await response.json()).toEqual({
      ok: true,
      data: { deleted: 'studio/home' },
    })

    expect((await history.undo()).page).toBe('studio/home')
    expect(existsSync(join(board.root, 'studio/home/hero.html'))).toBe(true)
    expect((await history.redo()).page).toBe('studio/pricing')
  })

  describe('section routes', () => {
    const BOX = { x: -40, y: -40, width: 2000, height: 1000 }
    const sections = () =>
      JSON.parse(
        readFileSync(join(board.root, 'studio/home/layout.json'), 'utf8'),
      ).sections

    it('refuses a section add with no writer and writes nothing', async () => {
      const response = await post(
        '/api/section/add',
        { page: 'studio/home', box: BOX },
        {},
      )

      expect(response.status).toBe(401)
      expect(sections()).toBeUndefined()
    })

    it('adds a section answering its members, and undoes it away', async () => {
      const response = await post('/api/section/add', {
        page: 'studio/home',
        name: 'flow',
        box: BOX,
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: { name: 'flow', frames: ['hero', 'mobile'] },
      })
      await history.undo()
      expect(sections()).toEqual({})
    })

    it('renames a section and undoes it back', async () => {
      await post('/api/section/add', {
        page: 'studio/home',
        name: 'flow',
        box: BOX,
      })

      await post('/api/section/rename', {
        page: 'studio/home',
        section: 'flow',
        name: 'signup',
      })
      await history.undo()

      expect(Object.keys(sections())).toEqual(['flow'])
    })

    it('deletes a section and undoes it back', async () => {
      await post('/api/section/add', {
        page: 'studio/home',
        name: 'flow',
        box: BOX,
      })

      await post('/api/section/delete', {
        page: 'studio/home',
        section: 'flow',
      })
      await history.undo()

      expect(sections().flow).toEqual({ ...BOX, order: 0 })
    })

    const addNamed = async (...names: string[]) => {
      for (const name of names) {
        await post('/api/section/add', { page: 'studio/home', name, box: BOX })
      }
    }

    it('deletes several sections as one step, which one undo brings back', async () => {
      await addNamed('flow', 'signup', 'kept')

      const response = await post('/api/section/delete', {
        page: 'studio/home',
        sections: ['flow', 'signup'],
      })

      expect(await response.json()).toEqual({
        ok: true,
        data: { deleted: ['flow', 'signup'] },
      })
      expect(Object.keys(sections())).toEqual(['kept'])
      await history.undo()
      expect(Object.keys(sections()).toSorted()).toEqual([
        'flow',
        'kept',
        'signup',
      ])
    })

    it('deletes none of several when one is unknown', async () => {
      await addNamed('flow', 'signup')

      const response = await post('/api/section/delete', {
        page: 'studio/home',
        sections: ['flow', 'nope', 'signup'],
      })

      expect(response.status).toBe(404)
      expect(Object.keys(sections())).toEqual(['flow', 'signup'])
    })

    it('refuses an empty list of sections', async () => {
      const response = await post('/api/section/delete', {
        page: 'studio/home',
        sections: [],
      })

      expect(response.status).toBe(400)
    })

    it('answers section-not-found with 404', async () => {
      const response = await post('/api/section/delete', {
        page: 'studio/home',
        section: 'nope',
      })

      expect(response.status).toBe(404)
    })
  })

  describe('frame routes', () => {
    const pageLayout = () =>
      JSON.parse(
        readFileSync(join(board.root, 'studio/home/layout.json'), 'utf8'),
      )
    const layout = () => pageLayout().frames
    const frameFile = (name: string) =>
      join(board.root, `studio/home/${name}.html`)

    it('adds a frame at a preset and point, and undoes it away', async () => {
      const response = await post('/api/frame/add', {
        ref: 'studio/home/card',
        size: 'tablet',
        x: 40,
        y: 60,
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: {
          ref: 'studio/home/card',
          box: { x: 40, y: 60, width: 834, height: 1194 },
        },
      })
      await history.undo()
      expect(existsSync(frameFile('card'))).toBe(false)
      expect(layout().card).toBeUndefined()
    })

    it('adds a frame at a width and height that hugs neither axis', async () => {
      await post('/api/frame/add', {
        ref: 'studio/home/card',
        width: 1440,
        height: 900,
        x: 0,
        y: 0,
      })

      expect(layout().card).toMatchObject({
        width: 1440,
        height: 900,
        hugWidth: false,
        hugHeight: false,
      })
    })

    describe('add with an asset', () => {
      const writeAsset = (name: string) => {
        const assets = join(board.root, 'studio', 'assets')
        mkdirSync(assets, { recursive: true })
        writeFileSync(join(assets, name), 'x')
      }

      it('writes one file holding the media at the frame size', async () => {
        writeAsset('demo.mp4')

        const response = await post('/api/frame/add', {
          ref: 'studio/home/demo',
          asset: 'demo.mp4',
          width: 320,
          height: 180,
          x: 40,
          y: 60,
        })

        expect(await response.json()).toMatchObject({
          ok: true,
          data: {
            ref: 'studio/home/demo',
            box: { x: 40, y: 60, width: 320, height: 180 },
          },
        })
        expect(readFileSync(frameFile('demo'), 'utf8')).toContain(
          '<video data-name="demo.mp4" src="../assets/demo.mp4"',
        )
        expect(layout().demo).toMatchObject({
          hugWidth: false,
          hugHeight: false,
        })
      })

      it('writes a model with the script its viewer needs in the head', async () => {
        writeAsset('phone.glb')

        await post('/api/frame/add', {
          ref: 'studio/home/phone',
          asset: 'phone.glb',
          width: 240,
          height: 135,
        })

        const written = readFileSync(frameFile('phone'), 'utf8')
        expect(written).toContain(
          '<title>phone</title>\n    <script type="module" src="../assets/model-viewer.min.js"></script>\n  </head>',
        )
        expect(written).toContain(
          '<model-viewer data-name="phone.glb" src="../assets/phone.glb" alt="" style="width: 240px; height: 135px"></model-viewer>',
        )
        expect(
          existsSync(join(board.root, 'studio/assets/model-viewer.min.js')),
        ).toBe(true)
      })

      it('undoes the frame and its media as one step', async () => {
        writeAsset('hero.png')
        await post('/api/frame/add', {
          ref: 'studio/home/hero-shot',
          asset: 'hero.png',
          width: 320,
          height: 180,
        })

        const recorded = history.counts().undo

        await history.undo()

        expect(recorded).toBe(1)
        expect(existsSync(frameFile('hero-shot'))).toBe(false)
        expect(layout()['hero-shot']).toBeUndefined()
      })

      it('gives an audio the width alone and hugs its height', async () => {
        writeAsset('voice.ogg')

        await post('/api/frame/add', {
          ref: 'studio/home/voice',
          asset: 'voice.ogg',
          width: 300,
        })

        expect(readFileSync(frameFile('voice'), 'utf8')).toContain(
          '<audio data-name="voice.ogg" src="../assets/voice.ogg" controls style="width: 300px"></audio>',
        )
        expect(layout().voice).toMatchObject({
          width: 300,
          hugWidth: false,
          hugHeight: true,
        })
      })

      it.each([
        ['an unknown asset', 'gone.png', 'asset-missing'],
        [
          'a path out of the assets folder',
          '../home/hero.html',
          'asset-missing',
        ],
        ['a font', 'Inter.woff2', 'asset-not-placeable'],
      ])('refuses %s and writes nothing', async (_case, asset, code) => {
        writeAsset('Inter.woff2')

        const response = await post('/api/frame/add', {
          ref: 'studio/home/card',
          asset,
          width: 320,
          height: 180,
        })

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({
          ok: false,
          error: { code },
        })
        expect(existsSync(frameFile('card'))).toBe(false)
        expect(layout().card).toBeUndefined()
      })

      it('refuses an image with no height as usage and writes nothing', async () => {
        writeAsset('hero.png')

        const response = await post('/api/frame/add', {
          ref: 'studio/home/card',
          asset: 'hero.png',
          width: 320,
        })

        expect(await response.json()).toMatchObject({
          ok: false,
          error: { code: 'usage' },
        })
        expect(existsSync(frameFile('card'))).toBe(false)
      })
    })

    it('duplicates several frames as one step', async () => {
      const response = await post('/api/frame/duplicate', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: [{ ref: 'studio/home/hero-2' }, { ref: 'studio/home/mobile-2' }],
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()
      expect(existsSync(frameFile('hero-2'))).toBe(false)
      expect(existsSync(frameFile('mobile-2'))).toBe(false)
    })

    it('lands a copy at an offset from its source and undoes it in one step', async () => {
      const { x, y, width, height } = layout().hero
      const source = { x, y, width, height }

      const response = await post('/api/frame/duplicate', {
        refs: ['studio/home/hero'],
        offset: { x: 30, y: -20 },
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: [
          {
            ref: 'studio/home/hero-2',
            box: { ...source, x: source.x + 30, y: source.y - 20 },
          },
        ],
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()
      expect(existsSync(frameFile('hero-2'))).toBe(false)
    })

    it('lands a copy beside its source with no offset', async () => {
      const { x, y, width, height } = layout().hero
      const source = { x, y, width, height }

      const response = await post('/api/frame/duplicate', {
        refs: ['studio/home/hero'],
      })
      const [copy] = (await response.json()).data

      expect([copy.box.x > source.x + source.width, copy.box.y]).toEqual([
        true,
        source.y,
      ])
    })

    it('refuses an offset that is not two whole coordinates', async () => {
      const response = await post('/api/frame/duplicate', {
        refs: ['studio/home/hero'],
        offset: { x: 1.5 },
      })

      expect(response.status).toBe(400)
    })

    it('renames a frame and undoes it back', async () => {
      await post('/api/frame/rename', { ref: 'studio/home/hero', name: 'top' })
      expect(existsSync(frameFile('top'))).toBe(true)

      await history.undo()

      expect(existsSync(frameFile('hero'))).toBe(true)
      expect(existsSync(frameFile('top'))).toBe(false)
    })

    it('records a frame rename as a rename, for the board to keep its state', async () => {
      const wrote: unknown[] = []
      history = new History(board.root, undefined, (step) =>
        wrote.push(step.renamed),
      )
      app = structureRoutes(board.root, ACCESS, history)

      await post('/api/frame/rename', { ref: 'studio/home/hero', name: 'top' })

      expect(wrote).toEqual([
        { before: 'studio/home/hero', after: 'studio/home/top' },
      ])
    })

    it('records no rename for a frame renamed to its own name', async () => {
      const wrote: unknown[] = []
      history = new History(board.root, undefined, (step) =>
        wrote.push(step.renamed),
      )
      app = structureRoutes(board.root, ACCESS, history)

      await post('/api/frame/rename', {
        ref: 'studio/home/hero',
        name: 'hero',
      })

      expect(wrote).toEqual([undefined])
    })

    it('orders a frame to the bottom of the stack', async () => {
      await post('/api/frame/order', { ref: 'studio/home/mobile', index: 0 })

      expect(layout()).toMatchObject({
        mobile: { order: 0 },
        hero: { order: 1 },
      })
    })

    it('sets a flag on several frames as one step', async () => {
      await post('/api/frame/flag', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        flag: 'hidden',
        on: true,
      })

      expect(layout()).toMatchObject({
        hero: { hidden: true },
        mobile: { hidden: true },
      })
      expect(history.counts().undo).toBe(1)
    })

    it('shows several frames past their edges as one step and undoes it', async () => {
      const bytes = readFileSync(frameFile('hero'))

      await post('/api/frame/flag', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        flag: 'showOverflow',
        on: true,
      })
      expect(layout()).toMatchObject({
        hero: { showOverflow: true },
        mobile: { showOverflow: true },
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(layout().hero).not.toHaveProperty('showOverflow')
      expect(layout().mobile).not.toHaveProperty('showOverflow')
      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
    })

    it('sets a device on several frames as one step and undoes it', async () => {
      const bytes = readFileSync(frameFile('hero'))

      await post('/api/frame/device', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        show: true,
      })
      expect(layout()).toMatchObject({
        hero: { showDevice: true },
        mobile: { showDevice: true },
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(layout().hero).not.toHaveProperty('showDevice')
      expect(layout().mobile).not.toHaveProperty('showDevice')
      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
    })

    it('turns two phones in a row as one step, the first pushing the second, and undoes both', async () => {
      const held = pageLayout()
      Object.assign(held.frames.hero, {
        width: 390,
        height: 844,
        showDevice: true,
      })
      Object.assign(held.frames.mobile, { x: 500, showDevice: true })
      writeFileSync(
        join(board.root, 'studio/home/layout.json'),
        JSON.stringify(held),
      )

      await post('/api/frame/device', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        turn: 'left',
      })
      expect(layout().hero).toMatchObject({ turn: 'left', width: 844 })
      expect(layout().mobile.x).toBeGreaterThan(500)
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(layout().hero).toMatchObject({ x: 0, width: 390 })
      expect(layout().mobile).toMatchObject({ x: 500, width: 390 })
      expect(layout().mobile).not.toHaveProperty('turn')
    })

    it('folds a named foldable as one step and unfolds it on undo', async () => {
      await post('/api/frame/device', {
        refs: ['studio/home/hero'],
        foldable: true,
        pose: 'closed',
      })

      await post('/api/frame/device', {
        refs: ['studio/home/hero'],
        pose: 'open',
      })
      expect(layout().hero).toMatchObject({
        pose: 'open',
        width: 890,
        height: 626,
      })
      expect(history.counts().undo).toBe(2)
      await history.undo()

      expect(layout().hero).toMatchObject({
        foldable: true,
        pose: 'closed',
        width: 466,
        height: 678,
      })
    })

    it('refuses a pose no device has and writes nothing', async () => {
      const response = await post('/api/frame/device', {
        refs: ['studio/home/hero'],
        foldable: true,
        pose: 'tent',
      })

      expect(response.status).toBe(400)
      expect(layout().hero).not.toHaveProperty('foldable')
    })

    it('refuses a show that is not a boolean and writes nothing', async () => {
      const response = await post('/api/frame/device', {
        refs: ['studio/home/hero'],
        show: 'phone',
      })

      expect(response.status).toBe(400)
      expect(layout().hero).not.toHaveProperty('showDevice')
    })

    it('picks the wide island as one step and drops it on undo', async () => {
      await post('/api/frame/device', {
        refs: ['studio/home/mobile'],
        show: true,
      })

      await post('/api/frame/device', {
        refs: ['studio/home/mobile'],
        island: 'wide',
      })
      expect(layout().mobile).toMatchObject({
        showDevice: true,
        island: 'wide',
      })
      await history.undo()

      expect(layout().mobile).not.toHaveProperty('island')
    })

    it('refuses an island no phone has and writes nothing', async () => {
      const response = await post('/api/frame/device', {
        refs: ['studio/home/mobile'],
        island: 'huge',
      })

      expect(response.status).toBe(400)
      expect(layout().mobile).not.toHaveProperty('island')
    })

    describe('widths', () => {
      const HERO = 'studio/home/hero'
      const setHero = (fields: Record<string, unknown>) => {
        const page = pageLayout()
        Object.assign(page.frames.hero, fields)
        writeFileSync(
          join(board.root, 'studio/home/layout.json'),
          JSON.stringify(page),
        )
      }
      const setWidths = (widths: number[], expected: number[] = []) =>
        post('/api/frame/widths', {
          refs: [HERO],
          widths,
          expected: { [HERO]: expected },
        })

      it('writes a list with a reference height per new width, keeping a held height, as one step', async () => {
        setHero({ widths: [{ width: 390, height: 1200 }] })
        const bytes = readFileSync(frameFile('hero'))

        const response = await setWidths([390, 834], [390])

        expect(await response.json()).toMatchObject({
          ok: true,
          data: [
            {
              ref: HERO,
              widths: [
                { width: 390, height: 1200 },
                { width: 834, height: 1194 },
              ],
            },
          ],
        })
        expect(layout().hero.widths).toEqual([
          { width: 390, height: 1200 },
          { width: 834, height: 1194 },
        ])
        expect(readFileSync(frameFile('hero'))).toEqual(bytes)
        expect(history.counts().undo).toBe(1)
        await history.undo()
        expect(layout().hero.widths).toEqual([{ width: 390, height: 1200 }])
      })

      it('drops the widths key when the last width is removed', async () => {
        setHero({ widths: [{ width: 390, height: 844 }] })

        await setWidths([], [390])

        expect(layout().hero).not.toHaveProperty('widths')
      })

      it.each([
        ['a repeated width', [390, 390], {}],
        ["the frame's own width", [1440], {}],
        ['a frame hugging its width', [390], { hugWidth: true }],
      ])('refuses usage for %s, writing nothing', async (_, widths, hero) => {
        setHero(hero)

        const response = await setWidths(widths)

        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({
          error: { code: 'usage' },
        })
        expect(layout().hero).not.toHaveProperty('widths')
        expect(history.counts().undo).toBe(0)
      })

      it('refuses a locked frame with 423, writing nothing', async () => {
        setHero({ locked: true })

        const response = await setWidths([390])

        expect(response.status).toBe(423)
        expect(layout().hero).not.toHaveProperty('widths')
      })

      it('refuses stale-layout when the stored list differs from expected, writing nothing', async () => {
        setHero({ widths: [{ width: 390, height: 844 }] })

        const response = await setWidths([834], [])

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({
          error: { code: 'stale-layout' },
        })
        expect(layout().hero.widths).toEqual([{ width: 390, height: 844 }])
        expect(history.counts().undo).toBe(0)
      })

      it('refuses usage for a frame the body gives no expected list', async () => {
        const response = await post('/api/frame/widths', {
          refs: [HERO],
          widths: [390],
          expected: {},
        })

        expect(response.status).toBe(400)
        expect(layout().hero).not.toHaveProperty('widths')
      })
    })

    it('sets a transition on several frames as one step and undoes it', async () => {
      const bytes = readFileSync(frameFile('hero'))

      await post('/api/frame/transition', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        transition: { name: 'push', direction: 'up' },
      })
      expect(layout()).toMatchObject({
        hero: { transition: { name: 'push', direction: 'up' } },
        mobile: { transition: { name: 'push', direction: 'up' } },
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(layout().hero).not.toHaveProperty('transition')
      expect(layout().mobile).not.toHaveProperty('transition')
      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
    })

    it('refuses an unknown transition and writes nothing', async () => {
      const response = await post('/api/frame/transition', {
        refs: ['studio/home/hero'],
        transition: { name: 'cube' },
      })

      expect(response.status).toBe(400)
      expect(layout().hero).not.toHaveProperty('transition')
    })

    it('sets a kit on several frames as one step and undoes it, leaving each file alone', async () => {
      mkdirSync(join(board.root, 'studio/assets/kits/sketch'), {
        recursive: true,
      })
      const bytes = readFileSync(frameFile('hero'))

      const response = await post('/api/frame/kit', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        kit: 'sketch',
      })
      expect(await response.json()).toMatchObject({
        ok: true,
        data: [
          { ref: 'studio/home/hero', kit: 'sketch' },
          { ref: 'studio/home/mobile', kit: 'sketch' },
        ],
      })
      expect(layout()).toMatchObject({
        hero: { kit: 'sketch' },
        mobile: { kit: 'sketch' },
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(layout().hero).not.toHaveProperty('kit')
      expect(layout().mobile).not.toHaveProperty('kit')
      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
    })

    it('clears the kit on null', async () => {
      mkdirSync(join(board.root, 'studio/assets/kits/sketch'), {
        recursive: true,
      })
      await post('/api/frame/kit', {
        refs: ['studio/home/hero'],
        kit: 'sketch',
      })

      await post('/api/frame/kit', { refs: ['studio/home/hero'], kit: null })

      expect(layout().hero).not.toHaveProperty('kit')
    })

    it('refuses a kit the project lacks with kit-not-found, writing no frame and no step', async () => {
      mkdirSync(join(board.root, 'studio/assets/kits/sketch'), {
        recursive: true,
      })

      const response = await post('/api/frame/kit', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
        kit: 'wireframe',
      })

      const body = (await response.json()) as { error: { code: string } }
      expect(body.error.code).toBe('kit-not-found')
      expect(layout().hero).not.toHaveProperty('kit')
      expect(history.counts().undo).toBe(0)
    })

    it('sets a speaker note as one step and undoes it, leaving the file alone', async () => {
      const bytes = readFileSync(frameFile('hero'))

      const response = await post('/api/frame/speaker-notes', {
        ref: 'studio/home/hero',
        speakerNotes: 'Open on the price.\nThen the demo.',
        expected: '',
      })
      expect(await response.json()).toMatchObject({
        ok: true,
        data: { speakerNotes: 'Open on the price.\nThen the demo.' },
      })
      expect(layout().hero.speakerNotes).toBe(
        'Open on the price.\nThen the demo.',
      )
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(layout().hero).not.toHaveProperty('speakerNotes')
      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
    })

    it('refuses a speaker note with 409 when the note moved since the edit began', async () => {
      await post('/api/frame/speaker-notes', {
        ref: 'studio/home/hero',
        speakerNotes: 'Set by an agent.',
        expected: '',
      })

      const response = await post('/api/frame/speaker-notes', {
        ref: 'studio/home/hero',
        speakerNotes: 'Typed by hand.',
        expected: '',
      })

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        error: { code: 'stale-layout' },
      })
      expect(layout().hero.speakerNotes).toBe('Set by an agent.')
    })

    it('refuses a speaker note with no writer and writes nothing', async () => {
      const response = await post(
        '/api/frame/speaker-notes',
        {
          ref: 'studio/home/hero',
          speakerNotes: 'Open on the price.',
          expected: '',
        },
        {},
      )

      expect(response.status).toBe(401)
      expect(layout().hero).not.toHaveProperty('speakerNotes')
    })

    it('sets a page transition as one step and undoes it', async () => {
      await post('/api/page/transition', {
        ref: 'studio/home',
        transition: { name: 'fade', ms: 800 },
      })
      expect(pageLayout().present).toEqual({
        transition: { name: 'fade', ms: 800 },
      })
      expect(history.counts().undo).toBe(1)
      await history.undo()

      expect(pageLayout()).not.toHaveProperty('present')
    })

    it('deletes frames and undoes them back byte for byte', async () => {
      const bytes = readFileSync(frameFile('hero'))

      await post('/api/frame/delete', { refs: ['studio/home/hero'] })
      expect(existsSync(frameFile('hero'))).toBe(false)
      await history.undo()

      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
    })

    it('refuses to delete a locked frame and writes nothing', async () => {
      await post('/api/frame/flag', {
        refs: ['studio/home/hero'],
        flag: 'locked',
        on: true,
      })

      const response = await post('/api/frame/delete', {
        refs: ['studio/home/mobile', 'studio/home/hero'],
      })

      expect(response.status).toBe(423)
      expect(existsSync(frameFile('mobile'))).toBe(true)
      expect(history.counts().undo).toBe(1)
    })

    it('copies frames and pastes them beside the source as one step', async () => {
      await post('/api/clipboard/copy', {
        refs: ['studio/home/hero', 'studio/home/mobile'],
      })

      const response = await post('/api/clipboard/paste', {
        ref: 'studio/home',
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: [{ ref: 'studio/home/hero-2' }, { ref: 'studio/home/mobile-2' }],
      })
      expect(history.counts().undo).toBe(1)
    })

    it('pastes a frame with its top left at the point the body names', async () => {
      await post('/api/clipboard/copy', { refs: ['studio/home/hero'] })

      const response = await post('/api/clipboard/paste', {
        ref: 'studio/home',
        at: { x: -40, y: 300 },
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: [{ ref: 'studio/home/hero-2', box: { x: -40, y: 300 } }],
      })
    })

    it('refuses a paste at a point off the pixel grid', async () => {
      await post('/api/clipboard/copy', { refs: ['studio/home/hero'] })

      const response = await post('/api/clipboard/paste', {
        ref: 'studio/home',
        at: { x: 10.5, y: 0 },
      })

      expect(response.status).toBe(400)
      expect(history.counts().undo).toBe(0)
    })

    it('refuses a paste with nothing held', async () => {
      const response = await post('/api/clipboard/paste', {
        ref: 'studio/home',
      })

      expect(response.status).toBe(400)
      expect(history.counts().undo).toBe(0)
    })

    it('cuts a frame as one step and pastes it onto another page', async () => {
      const bytes = readFileSync(frameFile('hero'))

      await post('/api/clipboard/cut', { refs: ['studio/home/hero'] })
      expect(existsSync(frameFile('hero'))).toBe(false)
      await post('/api/clipboard/paste', { ref: 'studio/pricing' })

      expect(
        readFileSync(join(board.root, 'studio/pricing/hero.html')),
      ).toEqual(bytes)
      expect(history.counts().undo).toBe(2)
    })

    it('undoes a cut, restoring the frame byte for byte', async () => {
      const bytes = readFileSync(frameFile('hero'))
      const entry = layout().hero

      await post('/api/clipboard/cut', { refs: ['studio/home/hero'] })
      await history.undo()

      expect(readFileSync(frameFile('hero'))).toEqual(bytes)
      expect(layout().hero).toEqual(entry)
    })

    it('refuses to cut a locked frame and holds nothing', async () => {
      await post('/api/frame/flag', {
        refs: ['studio/home/hero'],
        flag: 'locked',
        on: true,
      })

      const response = await post('/api/clipboard/cut', {
        refs: ['studio/home/hero'],
      })

      expect(response.status).toBe(423)
      expect(existsSync(frameFile('hero'))).toBe(true)
      expect(
        (await post('/api/clipboard/paste', { ref: 'studio/home' })).status,
      ).toBe(400)
    })

    it('refuses a frame write with no writer', async () => {
      const response = await post(
        '/api/frame/delete',
        { refs: ['studio/home/hero'] },
        {},
      )

      expect(response.status).toBe(401)
      expect(existsSync(frameFile('hero'))).toBe(true)
    })
  })

  describe('project routes', () => {
    it('adds the next free untitled project on each call', async () => {
      const first = await post('/api/project/add', {})
      const second = await post('/api/project/add', {})

      expect(await first.json()).toMatchObject({
        ok: true,
        data: { name: 'untitled' },
      })
      expect(await second.json()).toMatchObject({
        ok: true,
        data: { name: 'untitled-2' },
      })
      expect(history.counts()).toEqual({ undo: 2, redo: 0 })
    })

    it('adds a project by name and undoes it away, staying on home', async () => {
      await post('/api/project/add', { name: 'brand' })

      const answer = await history.undo()

      expect(answer.page).toBeNull()
      expect(existsSync(join(board.root, 'brand'))).toBe(false)
    })

    it('renames a project and undoes it back on disk', async () => {
      const response = await post('/api/project/rename', {
        ref: 'studio',
        name: 'atelier',
      })
      expect(await response.json()).toMatchObject({
        ok: true,
        data: { name: 'atelier' },
      })

      await history.undo()

      expect(existsSync(join(board.root, 'studio/home/hero.html'))).toBe(true)
      expect(existsSync(join(board.root, 'atelier'))).toBe(false)
    })

    it('records a project rename as a rename, for the board to follow its route', async () => {
      const wrote: unknown[] = []
      history = new History(board.root, undefined, (step) =>
        wrote.push(step.renamed),
      )
      app = structureRoutes(board.root, ACCESS, history)

      await post('/api/project/rename', { ref: 'studio', name: 'atelier' })

      expect(wrote).toEqual([{ before: 'studio', after: 'atelier' }])
    })

    it('titles a project, moves its folder, and undoes both back on disk', async () => {
      const response = await post('/api/project/title', {
        ref: 'studio',
        title: 'Manual drive',
      })
      expect(await response.json()).toMatchObject({
        ok: true,
        data: { name: 'manual-drive', title: 'Manual drive' },
      })

      await history.undo()

      expect([
        existsSync(join(board.root, 'manual-drive')),
        JSON.parse(
          readFileSync(join(board.root, 'studio/project.json'), 'utf8'),
        ).title,
      ]).toEqual([false, undefined])
    })

    it('records a title that moved the folder as a rename', async () => {
      const wrote: unknown[] = []
      history = new History(board.root, undefined, (step) =>
        wrote.push(step.renamed),
      )
      app = structureRoutes(board.root, ACCESS, history)

      await post('/api/project/title', { ref: 'studio', title: 'Atelier' })
      await post('/api/project/title', { ref: 'atelier', title: 'ATELIER' })

      expect(wrote).toEqual([{ before: 'studio', after: 'atelier' }, undefined])
    })

    it('renames a project to its own name in another case', async () => {
      const response = await post('/api/project/rename', {
        ref: 'studio',
        name: 'Studio',
      })

      expect(await response.json()).toMatchObject({
        ok: true,
        data: { name: 'Studio' },
      })
    })

    it('duplicates a project and undoes the copy away', async () => {
      const response = await post('/api/project/duplicate', { ref: 'studio' })
      expect(await response.json()).toMatchObject({
        ok: true,
        data: { name: 'studio-2' },
      })

      await history.undo()

      expect(existsSync(join(board.root, 'studio-2'))).toBe(false)
    })

    it('deletes a project and undoes it back with its assets byte for byte', async () => {
      const asset = readFileSync(join(board.root, 'studio/assets/dot.svg'))

      const response = await post('/api/project/delete', { ref: 'studio' })
      expect(await response.json()).toEqual({
        ok: true,
        data: { deleted: 'studio' },
      })
      expect(existsSync(join(board.root, 'studio'))).toBe(false)
      await history.undo()

      expect(readFileSync(join(board.root, 'studio/assets/dot.svg'))).toEqual(
        asset,
      )
    })

    it('deletes several projects as one undo step and undoes them all back', async () => {
      await post('/api/project/add', { name: 'brand' })
      await post('/api/project/add', { name: 'docs' })
      const before = history.counts().undo

      const response = await post('/api/project/delete', {
        refs: ['studio', 'brand', 'docs'],
      })
      expect(await response.json()).toEqual({
        ok: true,
        data: { deleted: ['studio', 'brand', 'docs'] },
      })
      for (const name of ['studio', 'brand', 'docs']) {
        expect(existsSync(join(board.root, name))).toBe(false)
      }
      expect(history.counts().undo).toBe(before + 1)

      await history.undo()

      for (const name of ['studio', 'brand', 'docs']) {
        expect(existsSync(join(board.root, name))).toBe(true)
      }
    })

    it('refuses to undo a delete once another project took the name', async () => {
      await post('/api/project/delete', { ref: 'studio' })
      mkdirSync(join(board.root, 'studio/agent-page'), { recursive: true })

      await expect(history.undo()).rejects.toMatchObject({
        code: 'undo-overtaken',
      })
      expect(existsSync(join(board.root, 'studio/agent-page'))).toBe(true)
      expect(existsSync(join(board.root, 'studio/home'))).toBe(false)
    })

    describe('filing', () => {
      const projectFile = (name: string) =>
        JSON.parse(readFileSync(join(board.root, name, 'project.json'), 'utf8'))

      const folders = async () =>
        (await scanBoard(board.root)).folders?.map((folder) => folder.name)

      beforeEach(async () => {
        await post('/api/project/add', { name: 'brand' })
      })

      it('files several projects in one folder as one undo step', async () => {
        const response = await post('/api/project/group', {
          refs: ['studio', 'brand'],
          group: 'Client',
        })
        expect(await response.json()).toMatchObject({
          ok: true,
          data: [
            { name: 'studio', group: 'Client' },
            { name: 'brand', group: 'Client' },
          ],
        })

        await history.undo()

        expect([
          projectFile('studio').group,
          projectFile('brand').group,
        ]).toEqual([undefined, undefined])
      })

      it('leaves the Edited time where it was through a filing and its undo', async () => {
        const before = (await scanProject(board.root, 'studio')).modifiedAt

        await post('/api/project/group', { refs: ['studio'], group: 'Client' })
        const filed = (await scanProject(board.root, 'studio')).modifiedAt
        await history.undo()
        const undone = (await scanProject(board.root, 'studio')).modifiedAt

        expect([filed, undone]).toEqual([before, before])
      })

      it.each([
        ['a checks value that is not an object', 'strict'],
        ['an empty checks object', {}],
      ])('keeps %s through a filing and its undo', async (_, checks) => {
        writeFileSync(
          join(board.root, 'studio/project.json'),
          JSON.stringify({ ...projectFile('studio'), checks }),
        )
        await post('/api/project/group', { refs: ['studio'], group: 'Client' })
        const filed = projectFile('studio')

        await history.undo()

        expect(filed).toMatchObject({ group: 'Client', checks })
        expect(projectFile('studio').checks).toEqual(checks)
        expect(projectFile('studio').group).toBeUndefined()
      })

      it('takes projects out of their folder on a null group', async () => {
        await post('/api/project/group', {
          refs: ['studio', 'brand'],
          group: 'Client',
        })

        await post('/api/project/group', { refs: ['studio'], group: null })

        expect([
          projectFile('studio').group,
          projectFile('brand').group,
        ]).toEqual([undefined, 'Client'])
      })

      it('adds an empty folder as one undo step', async () => {
        const response = await post('/api/folder/add', { name: 'Dev' })
        expect(await response.json()).toMatchObject({
          ok: true,
          data: { name: 'Dev' },
        })
        expect(await folders()).toEqual(['Dev'])

        await history.undo()

        expect(await folders()).toEqual([])
      })

      it('adds a folder holding projects as one undo step', async () => {
        await post('/api/folder/add', { name: 'Dev', refs: ['studio'] })
        expect(projectFile('studio').group).toBe('Dev')

        await history.undo()

        expect(projectFile('studio').group).toBeUndefined()
        expect(await folders()).toEqual([])
      })

      it('renames a folder and its projects as one undo step', async () => {
        await post('/api/folder/add', { name: 'Dev', refs: ['studio'] })

        await post('/api/folder/rename', { folder: 'Dev', name: 'Build' })
        expect(projectFile('studio').group).toBe('Build')
        expect(await folders()).toEqual(['Build'])
        await history.undo()

        expect(projectFile('studio').group).toBe('Dev')
        expect(await folders()).toEqual(['Dev'])
      })

      it('ungroups a folder as one undo step', async () => {
        await post('/api/folder/add', { name: 'Dev', refs: ['studio'] })

        await post('/api/folder/remove', { folders: ['Dev'] })
        expect(projectFile('studio').group).toBeUndefined()
        expect(await folders()).toEqual([])
        await history.undo()

        expect(projectFile('studio').group).toBe('Dev')
        expect(await folders()).toEqual(['Dev'])
      })

      it('deletes a folder with its projects as one step, and undo brings back the folder, the projects, and their filing', async () => {
        await post('/api/folder/add', {
          name: 'Dev',
          refs: ['studio', 'brand'],
        })
        await post('/api/project/archive', { refs: ['brand'], archived: true })
        const before = history.counts().undo

        const response = await post('/api/folder/remove', {
          folders: ['Dev'],
          refs: ['studio'],
        })
        expect(await response.json()).toEqual({
          ok: true,
          data: { removed: ['Dev'], deleted: ['studio'] },
        })
        expect(existsSync(join(board.root, 'studio'))).toBe(false)
        expect(projectFile('brand').group).toBeUndefined()
        expect(history.counts().undo).toBe(before + 1)
        await history.undo()

        expect(projectFile('studio').group).toBe('Dev')
        expect(projectFile('brand').group).toBe('Dev')
        expect(await folders()).toEqual(['Dev'])
      })

      it('redoes a folder delete it undid', async () => {
        await post('/api/folder/add', { name: 'Dev', refs: ['studio'] })
        await post('/api/folder/remove', { folders: ['Dev'], refs: ['studio'] })
        await history.undo()

        await history.redo()

        expect(existsSync(join(board.root, 'studio'))).toBe(false)
        expect(await folders()).toEqual([])
      })

      it('undoes a folder add past a board title written since', async () => {
        await post('/api/folder/add', { name: 'Dev' })
        await renameBoard(board.root, 'Bakery')

        await history.undo()

        expect(await folders()).toEqual([])
        expect(await boardTitle(board.root)).toBe('Bakery')
      })

      it('drops an undo once the folder was renamed outside the board', async () => {
        await post('/api/folder/add', { name: 'Dev' })
        await renameFolder(board.root, 'Dev', 'DEV')

        await expect(history.undo()).rejects.toMatchObject({
          code: 'undo-overtaken',
          message:
            'An agent changed the folder Dev after your edit, so that step was dropped.',
        })
      })

      it.each([
        [
          'a taken name',
          '/api/folder/add',
          { name: 'client' },
          409,
          'name-taken',
        ],
        ['a blank name', '/api/folder/add', { name: ' ' }, 400, 'invalid-name'],
        [
          'a rename of no folder',
          '/api/folder/rename',
          { folder: 'Dev', name: 'Build' },
          404,
          'group-not-found',
        ],
        [
          'a removal of no folder',
          '/api/folder/remove',
          { folders: ['Dev'] },
          404,
          'group-not-found',
        ],
      ])(
        'refuses %s and records nothing',
        async (_case, path, body, status, code) => {
          await post('/api/folder/add', { name: 'Client' })
          const before = history.counts().undo

          const response = await post(path, body)

          expect(response.status).toBe(status)
          expect((await response.json()).error.code).toBe(code)
          expect(history.counts().undo).toBe(before)
        },
      )

      it('refuses a reading tab and adds nothing', async () => {
        const response = await post('/api/folder/add', { name: 'Dev' }, {})

        expect(response.status).toBe(401)
        expect(await folders()).toEqual([])
      })

      it('archives a project and restores it', async () => {
        const archived = await post('/api/project/archive', {
          refs: ['studio'],
          archived: true,
        })
        expect(await archived.json()).toMatchObject({
          ok: true,
          data: [{ name: 'studio', archived: true }],
        })

        await post('/api/project/archive', {
          refs: ['studio'],
          archived: false,
        })

        expect(projectFile('studio').archived).toBeUndefined()
      })

      it('answers usage for an empty ref list and records nothing', async () => {
        const undo = history.counts().undo

        const response = await post('/api/project/group', {
          refs: [],
          group: 'Client',
        })

        expect(response.status).toBe(400)
        expect(history.counts().undo).toBe(undo)
      })
    })

    describe('rule switch', () => {
      const projectFile = () =>
        JSON.parse(
          readFileSync(join(board.root, 'studio/project.json'), 'utf8'),
        )

      it('turns a rule off for the project and undoes it back on', async () => {
        const before = projectFile()

        const response = await post('/api/project/rule', {
          project: 'studio',
          rule: 'generic-font',
          off: true,
        })
        expect(await response.json()).toEqual({
          ok: true,
          data: { project: 'studio', off: ['generic-font'] },
        })
        expect(projectFile().checks).toEqual({ off: ['generic-font'] })

        await history.undo()

        expect(projectFile()).toEqual(before)
      })

      it('undoes a rule switch and keeps the checks written beside it', async () => {
        writeFileSync(
          join(board.root, 'studio/project.json'),
          JSON.stringify({ ...projectFile(), checks: { noUppercase: true } }),
        )
        await post('/api/project/rule', {
          project: 'studio',
          rule: 'theme',
          off: true,
        })

        await history.undo()
        const undone = projectFile().checks
        await history.redo()

        expect(undone).toEqual({ noUppercase: true })
        expect(projectFile().checks).toEqual({
          noUppercase: true,
          off: ['theme'],
        })
      })

      it('still undoes a filing made after a rule was turned off', async () => {
        await post('/api/project/rule', {
          project: 'studio',
          rule: 'theme',
          off: true,
        })
        await post('/api/project/group', { refs: ['studio'], group: 'Client' })

        await history.undo()

        expect(projectFile()).toMatchObject({ checks: { off: ['theme'] } })
        expect(projectFile().group).toBeUndefined()
      })

      it('records nothing for a rule already off', async () => {
        await post('/api/project/rule', {
          project: 'studio',
          rule: 'theme',
          off: true,
        })
        const undo = history.counts().undo

        await post('/api/project/rule', {
          project: 'studio',
          rule: 'theme',
          off: true,
        })

        expect(history.counts().undo).toBe(undo)
      })

      it('turns on a rule no check declares, written by hand', async () => {
        writeFileSync(
          join(board.root, 'studio/project.json'),
          JSON.stringify({
            ...projectFile(),
            checks: { off: ['retired-rule', 'theme'] },
          }),
        )

        const response = await post('/api/project/rule', {
          project: 'studio',
          rule: 'retired-rule',
          off: false,
        })

        expect(await response.json()).toEqual({
          ok: true,
          data: { project: 'studio', off: ['theme'] },
        })
        expect(projectFile().checks).toEqual({ off: ['theme'] })
      })

      it.each([
        [
          'a rule no check declares',
          { project: 'studio', rule: 'nope', off: true },
        ],
        ['an empty rule', { project: 'studio', rule: '', off: false }],
        ['no off flag', { project: 'studio', rule: 'theme' }],
      ])('answers usage for %s and writes nothing', async (_, body) => {
        const before = projectFile()

        const response = await post('/api/project/rule', body)

        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({
          ok: false,
          error: { code: 'usage' },
        })
        expect(projectFile()).toEqual(before)
      })

      it('answers project-not-found for a project the board does not hold', async () => {
        const response = await post('/api/project/rule', {
          project: 'nope',
          rule: 'theme',
          off: true,
        })

        expect(await response.json()).toMatchObject({
          ok: false,
          error: { code: 'project-not-found' },
        })
      })

      it('refuses a caller with no write access', async () => {
        const response = await post(
          '/api/project/rule',
          { project: 'studio', rule: 'theme', off: true },
          {},
        )

        expect(response.status).toBeGreaterThanOrEqual(401)
        expect(projectFile().checks).toBeUndefined()
      })
    })

    it('writes a starter token sheet and undoes it away', async () => {
      const response = await post('/api/project/tokens', {
        ref: 'studio',
        accent: 'green',
        font: 'geist',
      })
      expect(await response.json()).toMatchObject({
        ok: true,
        data: { project: 'studio', accent: 'green', font: 'geist' },
      })
      expect(
        readFileSync(join(board.root, 'studio/tokens.css'), 'utf8'),
      ).toContain('--accent: #30a46c;')

      await history.undo()

      expect(existsSync(join(board.root, 'studio/tokens.css'))).toBe(false)
    })

    it('answers usage for an accent outside the presets', async () => {
      const response = await post('/api/project/tokens', {
        ref: 'studio',
        accent: 'teal',
      })

      expect(response.status).toBe(400)
      expect(existsSync(join(board.root, 'studio/tokens.css'))).toBe(false)
    })

    it('refuses tokens-exist with 409 over the server --tokens sheet', async () => {
      const given = join(board.root, 'consumer.css')
      writeFileSync(given, ':root{--a:1px}\n')
      app = structureRoutes(
        board.root,
        {
          token: () => TOKEN,
          key: 'b'.repeat(64),
          cookieName: 'frameboard-key-111111111111',
          isOwnOrigin: () => false,
        },
        history,
        undefined,
        given,
      )

      const response = await post('/api/project/tokens', { ref: 'studio' })

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'tokens-exist' },
      })
      expect(existsSync(join(board.root, 'studio/tokens.css'))).toBe(false)
      expect(history.counts()).toEqual({ undo: 0, redo: 0 })
    })

    it('refuses a project write with no writer', async () => {
      const response = await post('/api/project/delete', { ref: 'studio' }, {})

      expect(response.status).toBe(401)
      expect(existsSync(join(board.root, 'studio'))).toBe(true)
    })
  })

  describe('claimed frames', () => {
    beforeEach(async () => {
      await claim(
        board.root,
        {
          frame: 'studio/home/hero',
          session: 'sess-a',
          agent: 'claude',
          tag: 'claude · studio',
        },
        new Date(),
      )
    })

    it.each([
      [
        'a page rename',
        '/api/page/rename',
        { ref: 'studio/home', name: 'start' },
      ],
      ['a page delete', '/api/page/delete', { ref: 'studio/home' }],
      [
        'a frame rename',
        '/api/frame/rename',
        { ref: 'studio/home/hero', name: 'banner' },
      ],
      [
        'a delete naming it among others',
        '/api/frame/delete',
        { refs: ['studio/home/mobile', 'studio/home/hero'] },
      ],
      ['a cut', '/api/clipboard/cut', { refs: ['studio/home/hero'] }],
      [
        'a speaker note',
        '/api/frame/speaker-notes',
        {
          ref: 'studio/home/hero',
          speakerNotes: 'Open on the price.',
          expected: '',
        },
      ],
      [
        'a project rename',
        '/api/project/rename',
        { ref: 'studio', name: 'site' },
      ],
      [
        'a project title',
        '/api/project/title',
        { ref: 'studio', title: 'Studio site' },
      ],
      ['a project delete', '/api/project/delete', { ref: 'studio' }],
      ['a filing', '/api/project/group', { refs: ['studio'], group: 'Client' }],
      [
        'a folder add taking it in',
        '/api/folder/add',
        { name: 'Client', refs: ['studio'] },
      ],
      [
        'an archive',
        '/api/project/archive',
        { refs: ['studio'], archived: true },
      ],
    ])(
      'refuses %s with frame-claimed and writes nothing',
      async (_, path, body) => {
        const response = await post(path, body)

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({
          ok: false,
          error: {
            code: 'frame-claimed',
            details: { frame: 'studio/home/hero', tag: 'claude · studio' },
          },
        })
        expect(existsSync(join(board.root, 'studio/home/hero.html'))).toBe(true)
        expect(existsSync(join(board.root, 'studio/home/mobile.html'))).toBe(
          true,
        )
        expect(history.counts().undo).toBe(0)
      },
    )

    it.each([
      [
        'a folder rename',
        '/api/folder/rename',
        { folder: 'Client', name: 'Dev' },
      ],
      ['an ungroup', '/api/folder/remove', { folders: ['Client'] }],
    ])(
      'refuses %s over a claimed project it holds',
      async (_case, path, body) => {
        const file = join(board.root, 'studio/project.json')
        const held = { version: 1, pages: ['home'], group: 'Client' }
        writeFileSync(file, JSON.stringify(held))

        const response = await post(path, body)

        expect((await response.json()).error.code).toBe('frame-claimed')
        expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(held)
      },
    )

    it('refuses a batch delete holding one claimed project and deletes none', async () => {
      await post('/api/project/add', { name: 'brand' })
      const before = history.counts().undo

      const response = await post('/api/project/delete', {
        refs: ['brand', 'studio'],
      })

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'frame-claimed' },
      })
      expect(existsSync(join(board.root, 'brand'))).toBe(true)
      expect(existsSync(join(board.root, 'studio'))).toBe(true)
      expect(history.counts().undo).toBe(before)
    })

    it.each([
      ['an add', '/api/frame/add', { ref: 'studio/home/pricing' }],
      [
        'a rename onto it',
        '/api/frame/rename',
        { ref: 'studio/home/mobile', name: 'pricing' },
      ],
    ])(
      'refuses %s naming a reserved frame with frame-claimed',
      async (_, path, body) => {
        await reserve(
          board.root,
          { session: 'sess-b', agent: 'claude', tag: 'claude · other' },
          [
            {
              frame: 'studio/home/pricing',
              box: { x: 0, y: 2000, width: 400, height: 300 },
            },
          ],
          new Date(),
        )

        const response = await post(path, body)

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({
          error: {
            code: 'frame-claimed',
            details: { frame: 'studio/home/pricing' },
          },
        })
        expect(existsSync(join(board.root, 'studio/home/pricing.html'))).toBe(
          false,
        )
      },
    )

    it('holds nothing to paste after a refused cut', async () => {
      await post('/api/clipboard/cut', { refs: ['studio/home/hero'] })

      const response = await post('/api/clipboard/paste', {
        ref: 'studio/pricing',
      })

      expect(response.status).toBe(400)
    })

    it('lets the same write through once the claim is released', async () => {
      await release(board.root, 'sess-a', undefined, new Date())

      const response = await post('/api/frame/rename', {
        ref: 'studio/home/hero',
        name: 'banner',
      })

      expect(response.status).toBe(200)
      expect(existsSync(join(board.root, 'studio/home/banner.html'))).toBe(true)
    })

    it.each([
      [
        'a frame duplicate',
        '/api/frame/duplicate',
        { refs: ['studio/home/hero'] },
      ],
      [
        'a frame flag',
        '/api/frame/flag',
        { refs: ['studio/home/hero'], flag: 'hidden', on: true },
      ],
      ['a page move', '/api/page/move', { ref: 'studio/home', index: 1 }],
      ['a page duplicate', '/api/page/duplicate', { ref: 'studio/home' }],
      ['a project duplicate', '/api/project/duplicate', { ref: 'studio' }],
    ])(
      'lets %s through, since it leaves the claimed frame alone',
      async (_, path, body) => {
        const response = await post(path, body)

        expect(response.status).toBe(200)
      },
    )
  })
})
