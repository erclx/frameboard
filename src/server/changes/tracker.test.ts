import { cpSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Claim } from '@/shared/records/claims'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { scanBoard } from '../board/scan'
import { moveElement } from '../edit/insert'
import type { Step } from '../history/stack'
import { createChangeTracker } from './tracker'

const NOW = new Date('2026-10-19T12:00:00.000Z')

function claimOn(frame: string): Claim {
  return {
    frame,
    session: 's-1',
    agent: 'claude',
    tag: 'claude · basic',
    claimedAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
  }
}

function stepOn(
  frames: string[],
  page: Step['page'] = null,
  changes: Step['changes'] = [],
): Step {
  return { id: 1, changes, page, frames }
}

describe('createChangeTracker', () => {
  let board: FixtureBoard
  let tracker: ReturnType<typeof createChangeTracker>

  beforeEach(async () => {
    board = copyFixtureBoard('basic')
    tracker = createChangeTracker(board.root, { now: () => NOW })
    await tracker.prime(await scanBoard(board.root))
  })

  afterEach(() => {
    board.cleanup()
  })

  const at = (path: string) => join(board.root, path)
  const hero = () => readFileSync(at('webapp/home/hero.html'), 'utf8')

  async function batch(paths: string[], claims: Claim[] = []) {
    return tracker.update(await scanBoard(board.root), paths.map(at), claims)
  }

  it("marks an agent's write with its claim's author", async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )

    const changes = await batch(
      ['webapp/home/hero.html'],
      [claimOn('webapp/home/hero')],
    )

    expect(changes).toMatchObject([
      {
        frame: 'webapp/home/hero',
        at: NOW.toISOString(),
        author: { session: 's-1', agent: 'claude', tag: 'claude · basic' },
        elements: [5],
        removed: 0,
        whole: false,
        created: false,
      },
    ])
  })

  it('marks a write to an unclaimed frame with no author', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )

    const [change] = await batch(['webapp/home/hero.html'])

    expect(change?.author).toBeNull()
  })

  it('carries the hash the write left the file at', async () => {
    writeFileSync(at('webapp/home/hero.html'), '<p>one</p>')

    const [change] = await batch(['webapp/home/hero.html'])
    const [again] = await batch(['webapp/home/hero.html'])
    writeFileSync(at('webapp/home/hero.html'), '<p>two</p>')
    const [next] = await batch(['webapp/home/hero.html'])

    expect(again).toBeUndefined()
    expect(next?.hash).not.toBe(change?.hash)
  })

  it('marks nothing for a hand write the history told it of', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )

    await tracker.own(stepOn(['webapp/home/hero']))
    const changes = await batch(['webapp/home/hero.html'])

    expect(changes).toEqual([])
  })

  it('withdraws a held change the history then tells it wrote', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )
    const held = await batch(['webapp/home/hero.html'])

    await tracker.own(
      stepOn(['webapp/home/hero'], null, [
        {
          kind: 'element',
          path: at('webapp/home/hero.html'),
          ref: 'webapp/home/hero',
          span: {
            scope: 'element',
            index: 5,
            count: 8,
            before: '<h1 data-name="Headline">hero</h1>',
            after: '<h1 data-name="Headline">Hi</h1>',
          },
        },
      ]),
    )

    expect(held).toHaveLength(1)
    expect(tracker.settle(held)).toEqual([])
    expect(tracker.log()).toEqual([])
  })

  it('withdraws a held change the history then tells it placed an element in', async () => {
    const markup = '<p data-name="Text">Text</p>'
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('<h1', `${markup}<h1`),
    )
    const held = await batch(['webapp/home/hero.html'])

    await tracker.own(
      stepOn(['webapp/home/hero'], null, [
        {
          kind: 'inserted',
          path: at('webapp/home/hero.html'),
          ref: 'webapp/home/hero',
          span: {
            markup,
            index: 5,
            count: 9,
            placement: { parent: 4, before: 5 },
            parent: { tagName: 'body', tag: '<body>' },
            next: '<h1 data-name="Headline">',
            lead: '',
          },
          present: 'after',
        },
      ]),
    )

    expect(tracker.settle(held)).toEqual([])
  })

  it('withdraws a held change the history then tells it moved an element in', async () => {
    const moved = moveElement(hero(), 5, { parent: 4, before: null })
    if (!moved.ok) throw new Error(moved.detail)
    writeFileSync(at('webapp/home/hero.html'), moved.html)
    const held = await batch(['webapp/home/hero.html'])

    await tracker.own(
      stepOn(['webapp/home/hero'], null, [
        {
          kind: 'relocated',
          path: at('webapp/home/hero.html'),
          ref: 'webapp/home/hero',
          span: moved.span,
        },
      ]),
    )

    expect(tracker.settle(held)).toEqual([])
  })

  it('keeps a held change when the step only moved its frame', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )
    const held = await batch(['webapp/home/hero.html'])

    await tracker.own(
      stepOn(['webapp/home/hero'], null, [
        {
          kind: 'entry',
          layout: at('webapp/home/layout.json'),
          frame: 'hero',
          before: undefined,
          after: undefined,
        },
      ]),
    )

    expect(tracker.settle(held).map((change) => change.frame)).toEqual([
      'webapp/home/hero',
    ])
  })

  it('keeps a held change when a page step names its page', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )
    const held = await batch(['webapp/home/hero.html'])
    cpSync(at('webapp/home'), at('webapp/home-copy'), { recursive: true })

    await tracker.own(
      stepOn([], { before: 'webapp/home', after: 'webapp/home-copy' }, [
        {
          kind: 'path',
          path: at('webapp/home-copy'),
          present: 'after',
          hash: 'h',
          slot: at('.trash/1'),
        },
      ]),
    )

    expect(tracker.settle(held).map((change) => change.frame)).toEqual([
      'webapp/home/hero',
    ])
  })

  describe('a frame the board creates', () => {
    const BYTES = '<!doctype html><html><body><p>card</p></body></html>\n'
    const CARD = 'webapp/home/card.html'

    function created(path: string): Step {
      return stepOn([], null, [
        { kind: 'path', path: at(path), present: 'after', hash: '', slot: '' },
      ])
    }

    const settledFrames = (held: Awaited<ReturnType<typeof batch>>) =>
      tracker.settle(held).map((change) => change.frame)

    it.each([
      ['empty', Buffer.from(''), BYTES],
      ['half written', Buffer.from(BYTES.slice(0, 20)), BYTES],
      [
        'cut inside a character',
        Buffer.from('<p>é</p>').subarray(0, 4),
        '<p>é</p>',
      ],
    ])('marks nothing when a batch reads it %s', async (_, read, bytes) => {
      writeFileSync(at(CARD), read)
      const held = await batch([CARD])
      writeFileSync(at(CARD), bytes)

      await tracker.own({ ...created(CARD), frames: ['webapp/home/card'] })
      held.push(...(await batch([CARD])))

      expect(settledFrames(held)).toEqual([])
    })

    it('marks nothing when two batches each read it partway', async () => {
      writeFileSync(at(CARD), '')
      const held = await batch([CARD])
      writeFileSync(at(CARD), BYTES.slice(0, 20))
      held.push(...(await batch([CARD])))
      writeFileSync(at(CARD), BYTES)

      await tracker.own({ ...created(CARD), frames: ['webapp/home/card'] })

      expect(held).toHaveLength(2)
      expect(settledFrames(held)).toEqual([])
    })

    it('marks nothing when a batch reads one half written in a copied page', async () => {
      cpSync(at('webapp/home'), at('webapp/copy'), { recursive: true })
      writeFileSync(at('webapp/copy/hero.html'), hero().slice(0, 20))
      const held = await batch(['webapp/copy/hero.html'])
      writeFileSync(at('webapp/copy/hero.html'), hero())

      await tracker.own({
        ...created('webapp/copy'),
        page: { before: null, after: 'webapp/copy' },
      })

      expect(held.length).toBeGreaterThan(0)
      expect(settledFrames(held)).toEqual([])
    })

    it('still marks bytes its file does not begin with', async () => {
      writeFileSync(at(CARD), '<p>an agent wrote this</p>')
      const held = await batch([CARD])
      writeFileSync(at(CARD), BYTES)

      await tracker.own({ ...created(CARD), frames: ['webapp/home/card'] })

      expect(settledFrames(held)).toEqual(['webapp/home/card'])
    })
  })

  it('keeps a half-read new frame a step moved but did not create', async () => {
    writeFileSync(at('webapp/home/card.html'), '<p>')
    const held = await batch(['webapp/home/card.html'])
    writeFileSync(at('webapp/home/card.html'), '<p>card</p>')

    await tracker.own(
      stepOn(['webapp/home/card'], null, [
        { kind: 'moved', from: at('webapp/old'), to: at('webapp/home') },
      ]),
    )

    expect(tracker.settle(held).map((change) => change.frame)).toEqual([
      'webapp/home/card',
    ])
  })

  it('keeps a prefix read of a frame that stood before the step', async () => {
    writeFileSync(at('webapp/home/hero.html'), '<p>')
    const held = await batch(['webapp/home/hero.html'])
    writeFileSync(at('webapp/home/hero.html'), '<p>card</p>')

    await tracker.own(
      stepOn(['webapp/home/hero'], null, [
        {
          kind: 'path',
          path: at('webapp/home/hero.html'),
          present: 'after',
          hash: '',
          slot: '',
        },
      ]),
    )

    expect(tracker.settle(held).map((change) => change.frame)).toEqual([
      'webapp/home/hero',
    ])
  })

  it('logs a held change nothing withdrew once it settles', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )
    const held = await batch(['webapp/home/hero.html'])

    const settled = tracker.settle(held)

    expect(settled.map((change) => change.frame)).toEqual(['webapp/home/hero'])
    expect(tracker.log()).toEqual(settled)
  })

  it('marks nothing for a page renamed on disk', async () => {
    renameSync(at('webapp/home'), at('webapp/start'))

    const changes = await batch([
      'webapp/home/hero.html',
      'webapp/home/about.html',
      'webapp/start/hero.html',
      'webapp/start/about.html',
    ])

    expect(changes).toEqual([])
  })

  it('marks nothing for a page duplicate the history told it of', async () => {
    cpSync(at('webapp/home'), at('webapp/home-copy'), { recursive: true })

    await tracker.own(stepOn([], { before: null, after: 'webapp/home-copy' }))
    const changes = await batch([
      'webapp/home-copy/hero.html',
      'webapp/home-copy/about.html',
    ])

    expect(changes).toEqual([])
  })

  it('marks nothing for an asset write', async () => {
    writeFileSync(at('webapp/tokens.css'), ':root { --space: 2px; }')

    const changes = await batch(['webapp/tokens.css'])

    expect(changes).toEqual([])
  })

  it('marks a new frame as created and whole', async () => {
    writeFileSync(at('webapp/home/pricing.html'), '<h1>Pricing</h1>')

    const changes = await batch(['webapp/home/pricing.html'])

    expect(changes).toMatchObject([
      { frame: 'webapp/home/pricing', created: true, whole: true },
    ])
  })

  it('marks a new frame and a written one landing in one batch', async () => {
    writeFileSync(at('webapp/home/pricing.html'), '<h1>Pricing</h1>')
    writeFileSync(
      at('webapp/home/hero.html'),
      hero().replace('>hero</h1>', '>Hi</h1>'),
    )

    const changes = await batch([
      'webapp/home/pricing.html',
      'webapp/home/hero.html',
    ])

    expect(changes.map((change) => change.frame).sort()).toEqual([
      'webapp/home/hero',
      'webapp/home/pricing',
    ])
  })

  it('reports a rewrite of the whole frame as whole', async () => {
    writeFileSync(
      at('webapp/home/hero.html'),
      '<section><h2>a</h2><ul><li>b</li><li>c</li></ul></section>',
    )

    const [change] = await batch(['webapp/home/hero.html'])

    expect(change?.whole).toBe(true)
  })

  it('keeps every settled change in the log in the order it landed', async () => {
    writeFileSync(at('webapp/home/hero.html'), '<p>one</p>')
    tracker.settle(await batch(['webapp/home/hero.html']))
    writeFileSync(at('webapp/home/about.html'), '<p>two</p>')
    tracker.settle(await batch(['webapp/home/about.html']))

    expect(tracker.log().map((change) => change.frame)).toEqual([
      'webapp/home/hero',
      'webapp/home/about',
    ])
  })
})

describe('the versions an agent write replaced', () => {
  let board: FixtureBoard
  let tracker: ReturnType<typeof createChangeTracker>

  beforeEach(async () => {
    board = copyFixtureBoard('basic')
    tracker = createChangeTracker(board.root, { now: () => NOW, logCap: 2 })
    await tracker.prime(await scanBoard(board.root))
  })

  afterEach(() => {
    board.cleanup()
  })

  const at = (path: string) => join(board.root, path)

  async function write(path: string, source: string) {
    writeFileSync(at(path), source)
    return tracker.update(await scanBoard(board.root), [at(path)], [])
  }

  it('keeps the source a write replaced under the hash it had', async () => {
    const original = readFileSync(at('webapp/home/hero.html'), 'utf8')

    const [change] = tracker.settle(
      await write('webapp/home/hero.html', '<p>one</p>'),
    )

    expect(change?.before).toEqual(expect.any(String))
    expect(tracker.version('webapp/home/hero', change?.before ?? '')).toBe(
      original,
    )
  })

  it('names no before for a created frame', async () => {
    const [change] = tracker.settle(
      await write('webapp/home/pricing.html', '<h1>Pricing</h1>'),
    )

    expect(change?.created).toBe(true)
    expect(change).not.toHaveProperty('before')
  })

  it('answers no version under another frame', async () => {
    const [change] = tracker.settle(
      await write('webapp/home/hero.html', '<p>one</p>'),
    )

    expect(
      tracker.version('webapp/home/about', change?.before ?? ''),
    ).toBeNull()
  })

  it('keeps no version for a write the history told it of', async () => {
    const original = readFileSync(at('webapp/home/hero.html'), 'utf8')
    const held = await write(
      'webapp/home/hero.html',
      original.replace('>hero</h1>', '>Hi</h1>'),
    )
    await tracker.own(
      stepOn(['webapp/home/hero'], null, [
        {
          kind: 'element',
          path: at('webapp/home/hero.html'),
          ref: 'webapp/home/hero',
          span: {
            scope: 'element',
            index: 5,
            count: 8,
            before: '<h1 data-name="Headline">hero</h1>',
            after: '<h1 data-name="Headline">Hi</h1>',
          },
        },
      ]),
    )

    tracker.settle(held)

    expect(
      tracker.version('webapp/home/hero', held[0]?.before ?? ''),
    ).toBeNull()
  })

  it('drops a version once no logged change names it', async () => {
    const [first] = tracker.settle(
      await write('webapp/home/hero.html', '<p>one</p>'),
    )
    tracker.settle(await write('webapp/home/hero.html', '<p>two</p>'))
    tracker.settle(await write('webapp/home/hero.html', '<p>three</p>'))

    expect(tracker.version('webapp/home/hero', first?.before ?? '')).toBeNull()
    expect(tracker.version('webapp/home/hero', first?.hash ?? '')).toBe(
      '<p>one</p>',
    )
  })
})

describe('a log saved across a restart', () => {
  let board: FixtureBoard

  beforeEach(() => {
    board = copyFixtureBoard('basic')
  })

  afterEach(() => {
    board.cleanup()
  })

  const at = (path: string) => join(board.root, path)

  async function started() {
    const tracker = createChangeTracker(board.root, { now: () => NOW })
    await tracker.prime(await scanBoard(board.root))
    return tracker
  }

  async function write(
    tracker: ReturnType<typeof createChangeTracker>,
    path: string,
    source: string,
  ) {
    writeFileSync(at(path), source)
    return tracker.settle(
      await tracker.update(await scanBoard(board.root), [at(path)], []),
    )
  }

  it('answers the same log and versions from a saved one', async () => {
    const original = readFileSync(at('webapp/home/hero.html'), 'utf8')
    const first = await started()
    await write(first, 'webapp/home/hero.html', '<p>one</p>')
    await first.save()

    const next = await started()

    expect(next.log()).toEqual(first.log())
    expect(next.version('webapp/home/hero', next.log()[0]?.before ?? '')).toBe(
      original,
    )
  })

  it('numbers a change after the saved ones', async () => {
    const first = await started()
    await write(first, 'webapp/home/hero.html', '<p>one</p>')
    await write(first, 'webapp/home/about.html', '<p>two</p>')
    await first.save()

    const next = await started()
    const [change] = await write(next, 'webapp/home/hero.html', '<p>three</p>')

    expect(change?.id).toBe('c3')
  })
})

describe('a show', () => {
  let board: FixtureBoard
  let tracker: ReturnType<typeof createChangeTracker>

  beforeEach(async () => {
    board = copyFixtureBoard('basic')
    tracker = createChangeTracker(board.root, { now: () => NOW, logCap: 3 })
    await tracker.prime(await scanBoard(board.root))
  })

  afterEach(() => {
    board.cleanup()
  })

  const author = { session: 's-1', agent: 'claude', tag: 'claude · basic' }

  it('logs a shown mark per frame in the order given', () => {
    const marks = tracker.show(
      ['webapp/home/about', 'webapp/home/hero'],
      author,
    )

    expect(marks).toMatchObject([
      {
        frame: 'webapp/home/about',
        author,
        elements: [],
        whole: false,
        created: false,
        shown: true,
      },
      { frame: 'webapp/home/hero', shown: true },
    ])
    expect(marks[0]).not.toHaveProperty('before')
    expect(tracker.log()).toEqual(marks)
  })

  it('marks a frame at the hash an agent write left it at', async () => {
    const path = join(board.root, 'webapp/home/hero.html')
    writeFileSync(path, '<p>one</p>')
    const [write] = tracker.settle(
      await tracker.update(await scanBoard(board.root), [path], []),
    )

    const [mark] = tracker.show(['webapp/home/hero'], null)

    expect(mark?.hash).toBe(write?.hash)
  })

  it('skips a frame with no file', () => {
    expect(tracker.show(['webapp/home/gone'], null)).toEqual([])
  })

  it('drops the oldest marks past the cap', () => {
    tracker.show(['webapp/home/hero', 'webapp/home/about'], null)
    tracker.show(['webapp/home/hero', 'webapp/home/about'], null)

    expect(tracker.log().map((change) => change.id)).toEqual(['c2', 'c3', 'c4'])
  })
})
