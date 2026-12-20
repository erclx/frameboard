import { describe, expect, it } from 'vitest'

import { FrameboardError } from '@/shared/errors'
import type { Finding } from '@/shared/records/check'
import type { FrameRecord, ListResult } from '@/shared/records/list'

import { acrossWidths, createRenderedFindings } from './rendered-findings'

/** A board of one page holding frames by name, each at the box, linked widths, and file time given. */
function boardOf(
  frames: Record<
    string,
    {
      width: number
      height: number
      modifiedAt?: string
      widths?: FrameRecord['widths']
    }
  >,
) {
  const records: FrameRecord[] = Object.entries(frames).map(
    (
      [name, { modifiedAt = '2026-10-19T00:00:00.000Z', widths = [], ...box }],
      order,
    ) => ({
      ref: `site/home/${name}`,
      project: 'site',
      page: 'home',
      name,
      path: `/board/site/home/${name}.html`,
      box: { x: 0, y: 0, ...box },
      order,
      hidden: false,
      locked: false,
      hugWidth: false,
      hugHeight: false,
      scroll: false,
      widths,
      placed: true,
      modifiedAt,
    }),
  )
  const board: ListResult = {
    root: '/board',
    projects: [
      {
        name: 'site',
        path: '/board/site',
        modifiedAt: '2026-10-19T00:00:00.000Z',
        createdAt: null,
        pages: [
          {
            ref: 'site/home',
            project: 'site',
            name: 'home',
            path: '/board/site/home',
            index: 0,
            layoutError: null,
            frames: records,
          },
        ],
      },
    ],
  } as ListResult
  return board
}

function clipped(ref: string, message = 'cut off'): Finding {
  return {
    rule: 'clipped',
    severity: 'error',
    frame: ref,
    path: `${ref}.html`,
    message,
    location: null,
  }
}

function unchecked(ref: string) {
  return expect.objectContaining({
    rule: 'not-checked',
    severity: 'error',
    frame: ref,
    path: `${ref}.html`,
  })
}

/** A check whose every call waits until the test releases it. */
function heldCheck() {
  const calls: {
    frame: FrameRecord
    land: (findings: Finding[] | null) => void
    fail: (error: Error) => void
  }[] = []
  const check = (frame: FrameRecord) =>
    new Promise<Finding[] | null>((resolve, reject) => {
      calls.push({ frame, land: resolve, fail: reject })
    })
  return { calls, check }
}

const BOX = { width: 400, height: 300 }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('createRenderedFindings', () => {
  it('sweeps every frame on the first queue, one at a time', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })

    rendered.queue(boardOf({ hero: BOX, about: BOX }), [])
    await tick()
    const startedFirst = calls.map((call) => call.frame.ref)
    calls[0]?.land([])
    await tick()

    expect(startedFirst).toEqual(['site/home/hero'])
    expect(calls.map((call) => call.frame.ref)).toEqual([
      'site/home/hero',
      'site/home/about',
    ])
  })

  it('drops a result for a frame queued again before it landed', async () => {
    const { calls, check } = heldCheck()
    const landed: [string, Finding[]][] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref, findings) => landed.push([ref, findings]),
    })
    const board = boardOf({ hero: BOX })
    rendered.queue(board, [])
    await tick()

    rendered.queue(board, ['site/home/hero'])
    calls[0]?.land([clipped('site/home/hero', 'older file')])
    await tick()
    calls[1]?.land([])
    await tick()

    expect(landed).toEqual([['site/home/hero', []]])
  })

  it('lands nothing for a reading its file has moved past', async () => {
    const { calls, check } = heldCheck()
    const landed: string[] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref) => landed.push(ref),
    })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()

    calls[0]?.land(null)
    await tick()

    expect(landed).toEqual([])
  })

  it('queues a frame whose box changed with no file write', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()
    calls[0]?.land([])
    await tick()

    rendered.queue(boardOf({ hero: { width: 400, height: 120 } }), [])
    await tick()

    expect(calls.map((call) => call.frame.box.height)).toEqual([300, 120])
  })

  it('queues a frame whose linked widths changed with no file write', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()
    calls[0]?.land([])
    await tick()

    rendered.queue(
      boardOf({ hero: { ...BOX, widths: [{ width: 390, height: 844 }] } }),
      [],
    )
    await tick()

    expect(calls.map((call) => call.frame.widths.length)).toEqual([0, 1])
  })

  it('queues a frame whose file changed before any batch named it', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()
    calls[0]?.land([])
    await tick()

    rendered.queue(
      boardOf({ hero: { ...BOX, modifiedAt: '2026-10-19T00:00:05.000Z' } }),
      [],
    )
    await tick()

    expect(calls).toHaveLength(2)
  })

  it('lands one board-relative not-checked error for a frame whose recheck failed', async () => {
    const { calls, check } = heldCheck()
    const landed: [string, Finding[]][] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref, findings) => landed.push([ref, findings]),
    })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()

    calls[0]?.fail(new Error('Page crashed.\nCall log: none'))
    await rendered.settle(['site/home/hero'])

    expect(landed).toEqual([['site/home/hero', [unchecked('site/home/hero')]]])
  })

  it('lands nothing for a failed recheck of a frame written since', async () => {
    const { calls, check } = heldCheck()
    const landed: string[] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref) => landed.push(ref),
    })
    const board = boardOf({ hero: BOX })
    rendered.queue(board, [])
    await tick()

    rendered.queue(board, ['site/home/hero'])
    calls[0]?.fail(new Error('Page crashed.'))
    await tick()

    expect(landed).toEqual([])
  })

  it('lands nothing for a frame no browser launched for', async () => {
    const { calls, check } = heldCheck()
    const landed: string[] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref) => landed.push(ref),
    })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()

    calls[0]?.fail(new FrameboardError('browser-not-found', 'No shell.'))
    await rendered.settle(['site/home/hero'])

    expect(landed).toEqual([])
  })

  it('queues every frame again once a browser launches after one did not', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ hero: BOX, about: BOX }), [])
    await tick()
    calls[0]?.fail(new FrameboardError('browser-not-found', 'No shell.'))
    await tick()
    calls[1]?.fail(new FrameboardError('browser-not-found', 'No shell.'))
    await tick()

    rendered.queue(boardOf({ hero: BOX, about: BOX }), ['site/home/hero'])
    await tick()
    calls[2]?.land([])
    await tick()

    expect(calls.map((call) => call.frame.ref)).toEqual([
      'site/home/hero',
      'site/home/about',
      'site/home/hero',
      'site/home/about',
    ])
  })

  it('queues nothing for a batch that names no frame and moves no box', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    const board = boardOf({ hero: BOX })
    rendered.queue(board, [])
    await tick()
    calls[0]?.land([])
    await tick()

    rendered.queue(board, [])
    await tick()

    expect(calls).toHaveLength(1)
  })

  it('settles once the asked frames have landed', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ hero: BOX, about: BOX }), [])
    let settled = false
    const settling = rendered.settle(['site/home/hero']).then(() => {
      settled = true
    })
    await tick()
    const beforeLanding = settled

    calls[0]?.land([])
    await settling

    expect(beforeLanding).toBe(false)
    expect(settled).toBe(true)
  })

  it('settles at once for frames with nothing queued', async () => {
    const rendered = createRenderedFindings({
      check: async () => [],
      onResult: () => {},
    })

    await expect(rendered.settle(['site/home/none'])).resolves.toBeUndefined()
  })

  it('queues no primed frame, and queues one whose box moved since', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    const board = boardOf({ hero: BOX, about: BOX })
    rendered.prime(board, ['site/home/hero', 'site/home/gone'])

    rendered.queue(board, [])
    await tick()
    calls[0]?.land([])
    await tick()
    const swept = calls.map((call) => call.frame.ref)
    rendered.queue(
      boardOf({ hero: { width: 400, height: 120 }, about: BOX }),
      [],
    )
    await tick()

    expect(swept).toEqual(['site/home/about'])
    expect(calls.map((call) => call.frame.ref)).toEqual([
      'site/home/about',
      'site/home/hero',
    ])
  })

  it('checks a fronted frame ahead of a queued sweep', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ a: BOX, b: BOX, c: BOX, d: BOX }), [])
    await tick()

    rendered.front(['site/home/d', 'site/home/none'])
    calls[0]?.land([])
    await tick()
    calls[1]?.land([])
    await tick()

    expect(calls.map((call) => call.frame.name)).toEqual(['a', 'd', 'b'])
  })

  it('checks no primed frame once a browser launches after one did not', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    const board = boardOf({ hero: BOX, about: BOX })
    rendered.prime(board, ['site/home/about'])
    rendered.queue(board, [])
    await tick()
    calls[0]?.fail(new FrameboardError('browser-not-found', 'No shell.'))
    await tick()

    rendered.queue(board, ['site/home/hero'])
    await tick()
    calls[1]?.land([])
    await tick()

    expect(calls.map((call) => call.frame.name)).toEqual(['hero', 'hero'])
  })

  it('tells a failed recheck from one that found nothing', async () => {
    const { calls, check } = heldCheck()
    const landed: [string, boolean][] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref, _findings, ran) => landed.push([ref, ran]),
    })
    rendered.queue(boardOf({ hero: BOX, about: BOX }), [])
    await tick()

    calls[0]?.fail(new Error('Timeout 10000ms exceeded.'))
    await tick()
    calls[1]?.land([])
    await rendered.settle(['site/home/about'])

    expect(landed).toEqual([
      ['site/home/hero', false],
      ['site/home/about', true],
    ])
  })

  it('reports browser-not-found while the browser does not launch', async () => {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    rendered.queue(boardOf({ hero: BOX }), [])
    await tick()

    calls[0]?.fail(new FrameboardError('browser-not-found', 'No shell.'))
    await rendered.settle(['site/home/hero'])

    expect(rendered.unavailable()).toBe('browser-not-found')
  })

  it('lands nothing and settles every wait once closed', async () => {
    const { calls, check } = heldCheck()
    const landed: string[] = []
    const rendered = createRenderedFindings({
      check,
      onResult: (ref) => landed.push(ref),
    })
    rendered.queue(boardOf({ hero: BOX, about: BOX }), [])
    const settling = rendered.settle(['site/home/about'])
    await tick()

    rendered.close()
    calls[0]?.land([])
    await settling

    expect(landed).toEqual([])
  })
})

describe('createRenderedFindings retries', () => {
  /** Holds hero's failed check, landed, with one more frame still running. */
  async function failedHero() {
    const { calls, check } = heldCheck()
    const rendered = createRenderedFindings({ check, onResult: () => {} })
    const board = boardOf({ hero: BOX, about: BOX })
    rendered.queue(board, [])
    await tick()
    calls[0]?.fail(new Error('Page crashed.'))
    await tick()
    return { calls, rendered, board }
  }
  const BOTH = ['site/home/hero', 'site/home/about']

  it('names an asked frame whose check failed, and none still running', async () => {
    const { rendered } = await failedHero()

    expect(rendered.retries(BOTH)).toEqual(['site/home/hero'])
    expect(rendered.retries(['site/home/about'])).toEqual([])
  })

  it('names no frame once a later check of it lands', async () => {
    const { calls, rendered, board } = await failedHero()
    calls[1]?.land([])
    await tick()

    rendered.queue(board, rendered.retries(BOTH))
    await tick()
    calls[2]?.land([])
    await tick()

    expect(rendered.retries(BOTH)).toEqual([])
  })

  it('names a failure no caller heard only from the second ask on', async () => {
    const { rendered } = await failedHero()
    rendered.unheard(BOTH)

    const first = rendered.retries(BOTH)
    const second = rendered.retries(BOTH)

    expect(first).toEqual([])
    expect(second).toEqual(['site/home/hero'])
  })
})

describe('acrossWidths', () => {
  const frame = {
    ref: 'site/home/hero',
    path: 'site/home/hero.html',
    box: { x: 0, y: 0, width: 1440, height: 900 },
    widths: [
      { width: 834, height: 1194 },
      { width: 390, height: 844 },
    ],
  }

  it('checks the own box, then each linked width at its own box', async () => {
    const boxes: { width: number; height: number }[] = []

    await acrossWidths(frame, async (box) => {
      boxes.push(box)
      return []
    })

    expect(boxes).toEqual([
      { width: 1440, height: 900 },
      { width: 834, height: 1194 },
      { width: 390, height: 844 },
    ])
  })

  it('tags a finding read at a linked width with that width', async () => {
    const findings = await acrossWidths(frame, async (box) =>
      box.width === 390 ? [clipped('site/home/hero', 'narrow')] : [],
    )

    expect(findings).toEqual([
      { ...clipped('site/home/hero', 'narrow'), width: 390 },
    ])
  })

  it('leaves out a linked finding the own box already reported', async () => {
    const findings = await acrossWidths(frame, async () => [
      clipped('site/home/hero'),
    ])

    expect(findings).toEqual([clipped('site/home/hero')])
  })

  it('answers null when any box read a file it has moved past', async () => {
    const findings = await acrossWidths(frame, async (box) =>
      box.width === 834 ? null : [],
    )

    expect(findings).toBeNull()
  })

  it('keeps what the own box found beside the one width whose check failed, reading no width after it', async () => {
    const boxes: number[] = []

    const findings = await acrossWidths(frame, async ({ width }) => {
      boxes.push(width)
      if (width === 834) throw new Error('Page crashed.')
      return [clipped('site/home/hero')]
    })

    expect(findings).toEqual([
      clipped('site/home/hero'),
      expect.objectContaining({ rule: 'not-checked', width: 834 }),
    ])
    expect(boxes).toEqual([1440, 834])
  })

  it('rejects when no browser launches, which is no fault of the frame', async () => {
    const missing = new FrameboardError('browser-not-found', 'No shell.')

    await expect(
      acrossWidths(frame, () => Promise.reject(missing)),
    ).rejects.toBe(missing)
  })
})
