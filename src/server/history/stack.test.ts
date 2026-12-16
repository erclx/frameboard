import {
  existsSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { moveFrame, setBoxes } from '../board/frames'
import { addPage, movePage, renamePage } from '../board/pages'
import { renameProject, retitleProject } from '../board/projects'
import { addSection } from '../board/sections'
import { contentHash } from '../edit/address'
import { editFrameFile } from '../edit/frame-file'
import { History, HISTORY_CAP, type HistoryCounts, type Step } from './stack'

describe('History', () => {
  let board: FixtureBoard
  let history: History
  let told: HistoryCounts[]

  beforeEach(() => {
    board = copyFixtureBoard('basic')
    told = []
    history = new History(board.root, (counts) => told.push(counts))
  })

  afterEach(() => {
    board.cleanup()
  })

  const at = (path: string) => join(board.root, path)
  const pageOrder = () =>
    JSON.parse(readFileSync(at('webapp/project.json'), 'utf8')).pages
  const heroX = () =>
    JSON.parse(readFileSync(at('webapp/home/layout.json'), 'utf8')).frames.hero
      .x

  async function moveHero(x: number): Promise<void> {
    const journal = history.journal()
    await moveFrame(board.root, 'webapp/home/hero', {
      cwd: board.root,
      x,
      journal,
    })
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: ['webapp/home/hero'],
    })
  }

  async function renameHome(to: string): Promise<void> {
    const journal = history.journal()
    await renamePage(board.root, 'webapp/home', to, {
      cwd: board.root,
      journal,
    })
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: { before: 'webapp/home', after: `webapp/${to}` },
      frames: [],
    })
  }

  async function retitleWebapp(title: string): Promise<void> {
    const journal = history.journal()
    await retitleProject(board.root, 'webapp', title, { journal })
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [],
    })
  }

  describe('a title that moved the folder', () => {
    const projectFile = (name: string) =>
      JSON.parse(readFileSync(at(`${name}/project.json`), 'utf8'))

    it('undoes into the old folder with no title', async () => {
      await retitleWebapp('Web app')

      await history.undo()

      expect([existsSync(at('web-app')), projectFile('webapp')]).toEqual([
        false,
        { version: 1, pages: ['settings', 'home'] },
      ])
    })

    it("keeps the project file's time through the undo and the redo", async () => {
      const past = new Date('2026-01-01T00:00:00.000Z')
      utimesSync(at('webapp/project.json'), past, past)
      await retitleWebapp('Web app')

      await history.undo()
      const undone = statSync(at('webapp/project.json')).mtime.toISOString()
      await history.redo()
      const redone = statSync(at('web-app/project.json')).mtime.toISOString()

      expect([undone, redone]).toEqual([past.toISOString(), past.toISOString()])
    })

    it('redoes into the new folder with the title', async () => {
      await retitleWebapp('Web app')
      await history.undo()

      await history.redo()

      expect([existsSync(at('webapp')), projectFile('web-app').title]).toEqual([
        false,
        'Web app',
      ])
    })
  })

  it('undoes a step and answers the page to show', async () => {
    await renameHome('start')

    const answer = await history.undo()

    expect(answer).toEqual({ page: 'webapp/home', frames: [] })
    expect(existsSync(at('webapp/home'))).toBe(true)
    expect(pageOrder()).toEqual(['settings', 'home'])
  })

  async function editHeadline(text: string): Promise<void> {
    const edited = editFrameFile(
      at('webapp/home/hero.html'),
      { index: 5 },
      { kind: 'text', value: text },
    )
    if (!edited.ok) throw new Error(edited.detail)
    const journal = history.journal()
    journal.element(
      at('webapp/home/hero.html'),
      'webapp/home/hero',
      edited.span,
    )
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: ['webapp/home/hero'],
    })
  }

  it('answers the hash an undone hand edit left its frame at', async () => {
    const original = contentHash(readFileSync(at('webapp/home/hero.html')))
    await editHeadline('Welcome')

    const answer = await history.undo()

    expect(answer.hashes).toEqual({ 'webapp/home/hero': original })
  })

  it('answers the edited hash on redo', async () => {
    await editHeadline('Welcome')
    const edited = contentHash(readFileSync(at('webapp/home/hero.html')))
    await history.undo()

    const answer = await history.redo()

    expect(answer.hashes).toEqual({ 'webapp/home/hero': edited })
  })

  it('refuses an undo of a hand edit once an agent wrote the frame', async () => {
    await editHeadline('Welcome')
    writeFileSync(at('webapp/home/hero.html'), '<p>agent</p>')

    await expect(history.undo()).rejects.toMatchObject({
      code: 'undo-overtaken',
    })
    expect(readFileSync(at('webapp/home/hero.html'), 'utf8')).toBe(
      '<p>agent</p>',
    )
  })

  it('undoes a hand edit after an agent wrote another element, answering the hash on disk', async () => {
    await editHeadline('Welcome')
    const hero = at('webapp/home/hero.html')
    writeFileSync(
      hero,
      readFileSync(hero, 'utf8').replace(
        'data-name="Caption"',
        'title="agent" data-name="Caption"',
      ),
    )

    const answer = await history.undo()

    expect(readFileSync(hero, 'utf8')).toContain(
      '<h1 data-name="Headline">hero</h1>',
    )
    expect(readFileSync(hero, 'utf8')).toContain('title="agent"')
    expect(answer.hashes).toEqual({
      'webapp/home/hero': contentHash(readFileSync(hero)),
    })
  })

  it('refuses an undo of an element an agent changed since', async () => {
    await editHeadline('Welcome')
    const hero = at('webapp/home/hero.html')
    const agent = readFileSync(hero, 'utf8').replace('Welcome', 'Hello')
    writeFileSync(hero, agent)

    await expect(history.undo()).rejects.toMatchObject({
      code: 'undo-overtaken',
      details: { change: 'element' },
    })
    expect(readFileSync(hero, 'utf8')).toBe(agent)
  })

  it('redoes an undone step', async () => {
    await renameHome('start')
    await history.undo()

    const answer = await history.redo()

    expect(answer.page).toBe('webapp/start')
    expect(pageOrder()).toEqual(['settings', 'start'])
  })

  it('tells the counts after each change to the stacks', async () => {
    await moveHero(40)
    await history.undo()

    expect(told).toEqual([
      { undo: 1, redo: 0 },
      { undo: 0, redo: 1 },
    ])
  })

  it('refuses nothing-to-undo on an empty stack', async () => {
    await expect(history.undo()).rejects.toMatchObject({
      code: 'nothing-to-undo',
    })
  })

  it('records nothing for a write that changed nothing', async () => {
    const journal = history.journal()
    await movePage(board.root, 'webapp/home', {
      cwd: board.root,
      index: 1,
      journal,
    })

    history.record({ id: journal.id, changes: [], page: null, frames: [] })

    expect(history.counts()).toEqual({ undo: 0, redo: 0 })
  })

  it('refuses and drops a step an agent overtook', async () => {
    await moveHero(40)
    await moveFrame(board.root, 'webapp/home/hero', { cwd: board.root, x: 80 })

    await expect(history.undo()).rejects.toMatchObject({
      code: 'undo-overtaken',
      message: expect.stringContaining('changed hero after your edit'),
    })
    expect(history.counts()).toEqual({ undo: 0, redo: 0 })
    expect(heroX()).toBe(80)
  })

  describe('a section move', () => {
    const box = { x: -40, y: -40, width: 2000, height: 1000 }
    const hero = { x: 0, y: 0, width: 1440, height: 900 }
    const sectionX = () =>
      JSON.parse(readFileSync(at('webapp/home/layout.json'), 'utf8')).sections
        .flow.x

    beforeEach(async () => {
      await addSection(board.root, 'webapp/home', {
        cwd: board.root,
        name: 'flow',
        box,
      })
      const journal = history.journal()
      await setBoxes(
        board.root,
        'webapp/home',
        { hero: { ...hero, x: 100 } },
        { hero },
        {
          cwd: board.root,
          journal,
          sections: { flow: { ...box, x: 60 } },
          expectedSections: { flow: box },
        },
      )
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: ['webapp/home/hero'],
      })
    })

    it('undoes the box and its members as one step', async () => {
      await history.undo()

      expect([sectionX(), heroX()]).toEqual([-40, 0])
    })

    it('refuses whole once an agent moved a member', async () => {
      await moveFrame(board.root, 'webapp/home/hero', {
        cwd: board.root,
        x: 300,
      })

      await expect(history.undo()).rejects.toMatchObject({
        code: 'undo-overtaken',
      })
      expect([sectionX(), heroX()]).toEqual([60, 300])
    })
  })

  it('drops a step whose layout an agent left unreadable', async () => {
    await moveHero(40)
    writeFileSync(at('webapp/home/layout.json'), '{ not json')

    await expect(history.undo()).rejects.toMatchObject({
      code: 'undo-overtaken',
    })
    expect(history.counts()).toEqual({ undo: 0, redo: 0 })
  })

  it('checks the whole step before writing any of it', async () => {
    await renameHome('start')
    // The order still holds, but the old name is taken, so neither is written.
    writeFileSync(at('webapp/home'), '')

    await expect(history.undo()).rejects.toMatchObject({
      code: 'undo-overtaken',
    })
    expect(pageOrder()).toEqual(['settings', 'start'])
  })

  it('lets a rename undo through when an agent drew into the page', async () => {
    await renameHome('start')
    writeFileSync(at('webapp/start/extra.html'), '<p>agent</p>')

    await history.undo()

    expect(existsSync(at('webapp/home/extra.html'))).toBe(true)
    expect(pageOrder()).toEqual(['settings', 'home'])
  })

  it('refuses a rename undo once an agent added a page', async () => {
    await renameHome('start')
    await addPage(board.root, 'webapp/billing', { cwd: board.root })

    await expect(history.undo()).rejects.toMatchObject({
      code: 'undo-overtaken',
    })
    expect(existsSync(at('webapp/start'))).toBe(true)
  })

  it('clears redo on a new record', async () => {
    await moveHero(40)
    await history.undo()

    await moveHero(60)

    expect(history.counts()).toEqual({ undo: 1, redo: 0 })
  })

  it('keeps the newest steps up to the cap', async () => {
    for (let x = 1; x <= HISTORY_CAP + 1; x++) await moveHero(x)

    expect(history.counts().undo).toBe(HISTORY_CAP)
  })

  describe('onWrite', () => {
    let wrote: Step[]

    beforeEach(() => {
      wrote = []
      history = new History(board.root, undefined, (step) => wrote.push(step))
    })

    it('tells the step a record pushed', async () => {
      await moveHero(40)

      expect(wrote.map((step) => step.frames)).toEqual([['webapp/home/hero']])
    })

    it('tells the step an undo and a redo wrote', async () => {
      await renameHome('start')
      wrote = []

      await history.undo()
      await history.redo()

      expect(wrote.map((step) => step.page)).toEqual([
        { before: 'webapp/home', after: 'webapp/start' },
        { before: 'webapp/home', after: 'webapp/start' },
      ])
    })

    it('tells the side each write left', async () => {
      const sides: string[] = []
      history = new History(board.root, undefined, (_, side) =>
        sides.push(side),
      )

      await renameHome('start')
      await history.undo()
      await history.redo()

      expect(sides).toEqual(['after', 'before', 'after'])
    })

    it('tells nothing for a step that recorded nothing', () => {
      history.record({ id: 1, changes: [], page: null, frames: ['x/y/z'] })

      expect(wrote).toEqual([])
    })

    it('tells nothing for an undo an agent overtook', async () => {
      await moveHero(40)
      wrote = []
      await moveFrame(board.root, 'webapp/home/hero', {
        cwd: board.root,
        x: 80,
      })

      await expect(history.undo()).rejects.toMatchObject({
        code: 'undo-overtaken',
      })
      expect(wrote).toEqual([])
    })
  })

  describe('peek', () => {
    it('names the frames of the top undo step', async () => {
      await moveHero(40)

      expect(history.peek('undo')).toEqual(['webapp/home/hero'])
    })

    it('names the page a rename moved, on both sides', async () => {
      await renameHome('start')

      expect(history.peek('undo')).toEqual(
        expect.arrayContaining(['webapp/home', 'webapp/start']),
      )
    })

    it('names the project a project rename moved, on both sides', async () => {
      const journal = history.journal()
      await renameProject(board.root, 'webapp', 'site', { journal })
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [],
      })

      expect(history.peek('undo')).toEqual(
        expect.arrayContaining(['webapp', 'site']),
      )
    })

    it('names the top redo step once it is undone', async () => {
      await moveHero(40)
      await history.undo()

      expect(history.peek('redo')).toEqual(['webapp/home/hero'])
    })

    it('names nothing on an empty stack', () => {
      expect(history.peek('undo')).toEqual([])
    })

    it('leaves both stacks as they were', async () => {
      await moveHero(40)

      history.peek('undo')

      expect(history.counts()).toEqual({ undo: 1, redo: 0 })
    })
  })

  it('runs quick undos in order', async () => {
    await moveHero(40)
    await moveHero(60)

    await Promise.all([history.undo(), history.undo()])

    expect(heroX()).toBe(0)
    expect(history.counts()).toEqual({ undo: 0, redo: 2 })
  })

  describe('an element taken out unused', () => {
    const HERO = 'webapp/home/hero'
    const PLACED_ON = 'a'.repeat(64)

    /** A step rewriting one element of a frame, which none of these tests undo. */
    const edit = (id: number, ref = HERO, placedOn?: string): Step => ({
      id,
      changes: [
        {
          kind: 'element',
          path: at(`${ref}.html`),
          ref,
          span: {
            scope: 'start-tag',
            index: 3,
            count: 4,
            before: '',
            after: '',
          },
        },
      ],
      page: null,
      frames: [ref],
      ...(placedOn ? { placedOn } : {}),
    })

    it('drops every step from the one that placed it, telling both listeners', () => {
      const wrote: number[] = []
      history = new History(
        board.root,
        (counts) => told.push(counts),
        ({ id }) => wrote.push(id),
      )
      history.record(edit(1))
      history.record(edit(2, HERO, PLACED_ON))
      history.record(edit(3))

      history.recordUnused(edit(4), 2, PLACED_ON)

      expect(history.counts()).toEqual({ undo: 1, redo: 0 })
      expect(told.at(-1)).toEqual({ undo: 1, redo: 0 })
      expect(wrote).toEqual([1, 2, 3, 4])
    })

    it.each([
      ['its frame reads otherwise', HERO, 'b'.repeat(64)],
      ['a step between touched another frame', 'webapp/home/about', PLACED_ON],
    ])('records as any removal does once %s', (_name, between, hash) => {
      history.record(edit(2, HERO, PLACED_ON))
      history.record(edit(3, between))

      history.recordUnused(edit(4), 2, hash)

      expect(history.counts().undo).toBe(3)
    })

    it('keeps a move of the frame itself another tab made between', async () => {
      history.record(edit(900, HERO, PLACED_ON))
      await moveHero(400)

      history.recordUnused(edit(901), 900, PLACED_ON)

      expect(history.counts().undo).toBe(3)
    })
  })

  describe('the first words of a placed Text', () => {
    const HERO = 'webapp/home/hero'
    const PLACED_ON = 'a'.repeat(64)
    const TAG = '<p data-name="Text">'
    const BLANK = `${TAG}</p>`
    const WORDS = `${TAG}Hello</p>`
    const BIG = '<p data-name="Text" style="font-size: 48px">'

    /** The step the Text tool records, which none of these tests undo. */
    const place = (id: number, index = 7): Step => ({
      id,
      changes: [
        {
          kind: 'inserted',
          path: at(`${HERO}.html`),
          ref: HERO,
          span: {
            markup: BLANK,
            index,
            count: 8,
            placement: { parent: 4, before: null },
            parent: { tagName: 'body', tag: '<body>' },
            next: null,
            lead: '',
          },
          present: 'after',
        },
      ],
      page: null,
      frames: [HERO],
      placedOn: PLACED_ON,
    })

    /** A step rewriting the Text, or another element where `over` names one. */
    const edit = (
      id: number,
      before: string,
      after: string,
      { ref = HERO, index = 7 } = {},
    ): Step => ({
      id,
      changes: [
        {
          kind: 'element',
          path: at(`${ref}.html`),
          ref,
          span: {
            scope: before.endsWith('</p>') ? 'element' : 'start-tag',
            index,
            count: 8,
            before,
            after,
          },
        },
      ],
      page: null,
      frames: [ref],
    })

    it('join the step that placed it, telling both listeners', () => {
      const wrote: number[] = []
      history = new History(
        board.root,
        (counts) => told.push(counts),
        ({ id }) => wrote.push(id),
      )
      history.record(place(1))

      history.recordWords(edit(2, BLANK, WORDS))

      expect(history.counts()).toEqual({ undo: 1, redo: 0 })
      expect(told.at(-1)).toEqual({ undo: 1, redo: 0 })
      expect(wrote).toEqual([1, 2])
    })

    it('take the styles set before them along', () => {
      history.record(place(1))
      history.recordWords(edit(2, TAG, BIG))
      expect(history.counts().undo).toBe(2)

      history.recordWords(edit(3, `${BIG}</p>`, `${BIG}Hello</p>`))

      expect(history.counts().undo).toBe(1)
    })

    it('are waited for through an edit of the whole element that leaves it blank', () => {
      history.record(place(1))

      history.recordWords(edit(2, BLANK, `${BIG} </p>`))

      expect(history.counts().undo).toBe(2)
    })

    it('leave the next edit of them a step of its own', () => {
      history.record(place(1))
      history.recordWords(edit(2, BLANK, WORDS))

      history.recordWords(edit(3, WORDS, `${TAG}Bye</p>`))

      expect(history.counts().undo).toBe(2)
    })

    it.each([
      [
        'another element',
        () => edit(2, '<h1>', '<h1 class="a">', { index: 5 }),
      ],
      ['another frame', () => edit(2, TAG, BIG, { ref: 'webapp/home/about' })],
      ['a Text placed since', () => place(2, 8)],
    ])('stay a step of their own past an edit of %s', (_name, between) => {
      history.record(place(1))
      history.record(between())

      history.recordWords(edit(3, BLANK, WORDS))

      expect(history.counts().undo).toBe(3)
    })

    it.each([
      ['its index moved', () => edit(2, BLANK, WORDS, { index: 8 })],
      [
        'its bytes were rewritten',
        () => edit(2, `${BIG}</p>`, `${BIG}Hello</p>`),
      ],
    ])('stay a step of their own once %s', (_name, words) => {
      history.record(place(1))

      history.recordWords(words())

      expect(history.counts().undo).toBe(2)
    })

    it('stay a step of their own beside another element in one batch', () => {
      history.record(place(1))
      const words = edit(2, BLANK, WORDS)
      const other = edit(2, '<h1>', '<h1 class="a">', { index: 5 })

      history.recordWords({
        ...words,
        changes: [...words.changes, ...other.changes],
      })

      expect(history.counts().undo).toBe(2)
    })

    it('record alone once the step that placed it fell past the cap', () => {
      history.record(place(1))
      for (let id = 2; id <= HISTORY_CAP + 1; id += 1) {
        history.record(edit(id, TAG, BIG))
      }

      history.recordWords(edit(900, `${BIG}</p>`, `${BIG}Hello</p>`))

      expect(history.counts().undo).toBe(HISTORY_CAP)
      expect(history.placedOn(1)).toBeUndefined()
    })
  })
})
