import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { LiveLayout } from '@/shared/frame-bridge/live-element'
import { BRIDGE } from '@/test/frame-bridge'

import { request } from '../bridge/channel'
import { shownHashOf } from '../bridge/shown'
import type { ElementKey } from '../selection'
import { heldOutline, holdOutline } from './held'
import { useGhosts, useMeasures } from './measures'
import {
  cornerSize,
  dragSize,
  flipDeclarations,
  placedOffsets,
  resizeDeclarations,
  resizedOffsets,
  resizingStore,
  shownGroup,
  shownResize,
  shownTurn,
  startElementResize,
  startGroupEdit,
  startPlacedMove,
} from './resize'
import { newTextStore } from './text-in-place'

const BOX = { x: 100, y: 100, width: 200, height: 100 }
const UNCROSSED = { x: false, y: false }

/** A drag's size with no axis carried past the pinned side. */
const size = (width: number, height: number) => ({
  width,
  height,
  crossed: UNCROSSED,
})

describe('cornerSize', () => {
  it('grows from the south-east corner by the drag', () => {
    expect(cornerSize(BOX, 'se', 40, 20, false)).toEqual(size(240, 120))
  })

  it('grows from the north-west corner as the drag moves away from it', () => {
    expect(cornerSize(BOX, 'nw', -40, -20, false)).toEqual(size(240, 120))
  })

  it('flips a corner dragged past the opposite one, sizing to the distance past it', () => {
    expect(cornerSize(BOX, 'se', -500, -500, false)).toEqual({
      width: 300,
      height: 400,
      crossed: { x: true, y: true },
    })
  })

  it('holds 1 px at the opposite side, flipping nothing', () => {
    expect(cornerSize(BOX, 'se', -200, -100, false)).toEqual(size(1, 1))
  })

  it('keeps the starting ratio by the side that moved further', () => {
    expect(cornerSize(BOX, 'se', 100, 10, true)).toEqual(size(300, 150))
  })

  it('drops the ratio for a shape drawn with a side at 0 px', () => {
    expect(
      cornerSize({ x: 0, y: 0, width: 200, height: 0 }, 'se', 20, 30, true),
    ).toEqual(size(220, 30))
  })

  it('keeps the ratio at no less than 1 px a side', () => {
    expect(cornerSize(BOX, 'se', -10, -99, true)).toEqual(size(2, 1))
  })

  it('keeps the ratio across a flip, by the axis the pointer moved further', () => {
    expect(cornerSize(BOX, 'se', -400, -150, true)).toEqual({
      width: 200,
      height: 100,
      crossed: { x: true, y: true },
    })
  })

  it('keeps the ratio by the axis the pointer moved further, shrinking too', () => {
    expect(cornerSize(BOX, 'se', -100, 10, true)).toEqual(size(100, 50))
  })

  it("keeps the ratio by an edge's own axis", () => {
    expect(cornerSize(BOX, 's', 80, 50, true)).toEqual(size(300, 150))
  })

  it('grows both sides from the center by the drag', () => {
    expect(cornerSize(BOX, 'e', 20, 0, false, BOX, true)).toEqual(
      size(240, 100),
    )
  })

  it('keeps a ratio given apart from the box it starts from', () => {
    expect(
      cornerSize(BOX, 'se', 100, 10, true, { width: 4, height: 3 }),
    ).toEqual(size(300, 225))
  })
})

describe('resizedOffsets', () => {
  const PLACED = { left: 20, top: 30 }

  it('moves a placed element by the side a west or north drag moved', () => {
    expect(
      resizedOffsets(PLACED, BOX, 'nw', { width: 240, height: 120 }, false),
    ).toEqual({ left: -20, top: 10 })
  })

  it('keeps the center of a placed element resized from the center', () => {
    expect(
      resizedOffsets(PLACED, BOX, 'e', { width: 240, height: 100 }, true),
    ).toEqual({ left: 0, top: 30 })
  })

  it('sets a flipped placed element past the side it pinned', () => {
    expect(
      resizedOffsets(PLACED, BOX, 'se', { width: 60, height: 40 }, false, {
        x: true,
        y: true,
      }),
    ).toEqual({ left: -40, top: -10 })
  })

  it('moves the offset an east drag grows away from in a parent mirrored across', () => {
    expect(
      resizedOffsets(
        { ...PLACED, mirrored: { x: true, y: false } },
        BOX,
        'e',
        { width: 240, height: 100 },
        false,
      ),
    ).toMatchObject({ left: -20, top: 30 })
  })

  it('answers null for a drag pinning the top left', () => {
    expect(
      resizedOffsets(PLACED, BOX, 'se', { width: 240, height: 120 }, false),
    ).toBeNull()
  })
})

describe('dragSize', () => {
  it('moves only the width of text, whatever the vertical drag and Shift', () => {
    const text = {
      kind: 'text',
      natural: null,
      hugsHeight: true,
      inset: { width: 0, height: 0 },
      sizing: null,
    } as const

    expect(dragSize(text, BOX, 'se', 40, 90, true)).toEqual(size(240, 100))
  })

  it('flips text on the horizontal axis alone', () => {
    const text = {
      kind: 'text',
      natural: null,
      hugsHeight: true,
      inset: { width: 0, height: 0 },
      sizing: null,
    } as const

    expect(dragSize(text, BOX, 'se', -260, -300, false)).toEqual({
      width: 60,
      height: 100,
      crossed: { x: true, y: false },
    })
  })

  it('keeps a box to the ratio it starts from under Shift', () => {
    const box = {
      kind: 'box',
      natural: null,
      hugsHeight: false,
      inset: { width: 0, height: 0 },
      sizing: null,
    } as const

    expect(dragSize(box, BOX, 'se', 100, 10, true)).toEqual(size(300, 150))
  })

  it('keeps media to its natural ratio under Shift', () => {
    const media = {
      kind: 'media',
      natural: { width: 1, height: 1 },
      hugsHeight: false,
      inset: { width: 0, height: 0 },
      sizing: null,
    } as const

    expect(dragSize(media, BOX, 'se', 100, 10, true)).toEqual(size(300, 300))
  })

  it('keeps media with no natural size yet to the ratio of its box', () => {
    const media = {
      kind: 'media',
      natural: null,
      hugsHeight: false,
      inset: { width: 0, height: 0 },
      sizing: null,
    } as const

    expect(dragSize(media, BOX, 'se', 100, 10, true)).toEqual(size(300, 150))
  })

  it('writes both sides of media freely without Shift', () => {
    const media = {
      kind: 'media',
      natural: { width: 1, height: 1 },
      hugsHeight: false,
      inset: { width: 0, height: 0 },
      sizing: null,
    } as const

    expect(dragSize(media, BOX, 'se', 40, 20, false)).toEqual(size(240, 120))
  })
})

describe('flipDeclarations', () => {
  const TURN = {
    degrees: 0,
    scale: { x: 1, y: 1 },
    own: {},
    translated: false,
    transform: { own: '', ruled: false, reanchors: false },
  }

  it('writes the scale that mirrors each crossed axis', () => {
    expect(flipDeclarations(TURN, { x: true, y: false })).toEqual([
      { property: 'scale', value: '-1 1' },
    ])
    expect(flipDeclarations(TURN, { x: true, y: true })).toEqual([
      { property: 'scale', value: '-1 -1' },
    ])
  })

  it('unflips an element a drag crosses that was flipped before', () => {
    expect(
      flipDeclarations({ ...TURN, scale: { x: -1, y: 1 } }, UNCROSSED),
    ).toEqual([])
    expect(
      flipDeclarations(
        { ...TURN, scale: { x: -1, y: 1 } },
        { x: true, y: false },
      ),
    ).toEqual([{ property: 'scale', value: '1 1' }])
  })

  it('keeps a rule’s scale, dropping the own declaration where the rule gives the flip', () => {
    expect(
      flipDeclarations(
        { ...TURN, scale: { x: 2, y: 2 } },
        { x: false, y: true },
      ),
    ).toEqual([{ property: 'scale', value: '2 -2' }])
    expect(
      flipDeclarations(
        {
          ...TURN,
          scale: { x: 1, y: 1 },
          own: { scale: { x: -1, y: 1 } },
        },
        { x: true, y: false },
      ),
    ).toEqual([{ property: 'scale', value: '' }])
  })

  it('writes no flip where the Flip buttons are off, or nothing was read', () => {
    expect(
      flipDeclarations({ ...TURN, scale: null }, { x: true, y: false }),
    ).toEqual([])
    expect(
      flipDeclarations({ ...TURN, translated: true }, { x: true, y: false }),
    ).toEqual([])
    expect(flipDeclarations(null, { x: true, y: false })).toEqual([])
  })
})

describe('resizeDeclarations', () => {
  const SIZE = { width: 240, height: 90 }
  const NO_INSET = { width: 0, height: 0 }

  it('writes the width alone for text, so its height keeps hugging', () => {
    expect(resizeDeclarations({ kind: 'text', inset: NO_INSET }, SIZE)).toEqual(
      [{ property: 'width', value: '240px' }],
    )
  })

  it.each(['box', 'media'] as const)('writes both sides of %s', (kind) => {
    expect(resizeDeclarations({ kind, inset: NO_INSET }, SIZE)).toEqual([
      { property: 'width', value: '240px' },
      { property: 'height', value: '90px' },
    ])
  })

  it('takes a content box padding and border off what it writes', () => {
    const inset = { width: 52, height: 28 }

    expect(resizeDeclarations({ kind: 'box', inset }, SIZE)).toEqual([
      { property: 'width', value: '188px' },
      { property: 'height', value: '62px' },
    ])
  })

  describe('on a container', () => {
    /** A container drawn 200 by 40 under a block parent, unless overridden. */
    const layoutOf = (overrides: Partial<LiveLayout> = {}): LiveLayout => ({
      flow: 'horizontal',
      inline: false,
      direction: 'row',
      wrap: 'nowrap',
      justify: 'normal',
      alignItems: 'normal',
      ownJustify: false,
      rowGap: 0,
      columnGap: 0,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      parent: 'block',
      parentAlignItems: 'normal',
      width: 200,
      height: 40,
      ...overrides,
    })

    it('writes only the side a drag changed, so the other keeps hugging', () => {
      const sizing = { layout: layoutOf(), fills: false }

      expect(
        resizeDeclarations(
          { kind: 'container', inset: NO_INSET, sizing },
          { width: 240, height: 40.4 },
        ),
      ).toEqual([{ property: 'width', value: '240px' }])
    })

    it('writes both sides when a drag changes both', () => {
      const sizing = { layout: layoutOf(), fills: false }

      expect(
        resizeDeclarations(
          { kind: 'container', inset: NO_INSET, sizing },
          SIZE,
        ),
      ).toEqual([
        { property: 'width', value: '240px' },
        { property: 'height', value: '90px' },
      ])
    })

    it('drops a Fill child’s flex along its row parent, as the Size row’s Fixed does', () => {
      const sizing = {
        layout: layoutOf({ parent: 'horizontal' }),
        fills: true,
      }

      expect(
        resizeDeclarations(
          { kind: 'container', inset: NO_INSET, sizing },
          { width: 240, height: 40 },
        ),
      ).toEqual([
        { property: 'width', value: '240px' },
        { property: 'flex', value: '0 1 auto' },
      ])
    })

    it('leaves a Fill child’s flex when the drag changes only the cross side', () => {
      const sizing = {
        layout: layoutOf({ parent: 'horizontal' }),
        fills: true,
      }

      expect(
        resizeDeclarations(
          { kind: 'container', inset: NO_INSET, sizing },
          { width: 200, height: 90 },
        ),
      ).toEqual([{ property: 'height', value: '90px' }])
    })

    it('takes a content box padding and border off each side it writes', () => {
      const sizing = { layout: layoutOf(), fills: false }

      expect(
        resizeDeclarations(
          { kind: 'container', inset: { width: 52, height: 28 }, sizing },
          SIZE,
        ),
      ).toEqual([
        { property: 'width', value: '188px' },
        { property: 'height', value: '62px' },
      ])
    })
  })

  it('writes no less than 0 px when the drag is narrower than the padding', () => {
    const inset = { width: 52, height: 28 }

    expect(
      resizeDeclarations({ kind: 'text', inset }, { width: 10, height: 10 }),
    ).toEqual([{ property: 'width', value: '0px' }])
  })
})

describe('a live element', () => {
  const HASH = 'd'.repeat(64)
  const KEY = { frame: 'studio/home/hero', index: 3, hash: HASH }
  const at = (index: number) => ({ ...KEY, index })
  let container: HTMLDivElement | undefined
  let stop = () => {}

  // Indices past the injected style and script, which are skipped: html 0, head 1, body 2, then the body's children.
  async function mount(body: string): Promise<HTMLDivElement> {
    container = document.createElement('div')
    const frame = document.createElement('div')
    frame.dataset.frame = KEY.frame
    const iframe = document.createElement('iframe')
    frame.append(iframe)
    container.append(frame)
    document.body.append(container)
    iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}"></style>${BRIDGE}</head><body>${body}</body></html>`
    await expect.poll(() => shownHashOf(iframe)).toBe(HASH)
    return container
  }

  /** Follows the named elements' measures as the overlay does, resolved once the frame answered. */
  async function measure(
    shown: HTMLDivElement,
    keys: readonly ElementKey[],
  ): Promise<void> {
    const { unmount } = renderHook(() => useMeasures(shown, keys))
    stop = unmount
    const iframe = shown.querySelector('iframe')
    // The frame answers a later request after the measure it was sent first.
    if (iframe) await request(iframe, 'element-box', { index: 0, hash: '' })
  }

  afterEach(() => {
    stop()
    stop = () => {}
    container?.remove()
    container = undefined
    newTextStore.setState({ key: null })
    holdOutline(null)
  })

  /** Resolves once the frame ran every preview sent before now, since it answers a later request after them. */
  async function settled(shown: HTMLDivElement): Promise<void> {
    const iframe = shown.querySelector('iframe')
    if (iframe) await request(iframe, 'element-box', { index: 0, hash: '' })
  }

  describe('shownGroup', () => {
    it('reads each free member with its offsets and box', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 10px; top: 20px; width: 30px; height: 40px"></div><div style="position: absolute; left: 100px; top: 5px; width: 10px; height: 10px"></div>',
      )
      await measure(shown, [at(3), at(4)])

      expect(shownGroup(shown, [at(3), at(4)])).toMatchObject([
        {
          index: 3,
          placed: { left: 10, top: 20 },
          box: { x: 10, y: 20, width: 30, height: 40 },
        },
        { index: 4, placed: { left: 100, top: 5 } },
      ])
    })

    it('leaves a free member inside another selected one unplaced, since its parent carries it', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 0; top: 0; width: 200px; height: 200px"><div style="position: absolute; left: 10px; top: 10px; width: 20px; height: 20px"></div></div>',
      )
      await measure(shown, [at(3), at(4)])

      expect(
        shownGroup(shown, [at(3), at(4)])?.map(({ placed }) => placed),
      ).toEqual([{ left: 0, top: 0 }, null])
    })

    it('leaves a member in the flow unplaced', async () => {
      const shown = await mount(
        '<p>Words</p><div style="position: absolute; left: 0; top: 0; width: 20px; height: 20px"></div>',
      )
      await measure(shown, [at(3), at(4)])

      expect(
        shownGroup(shown, [at(3), at(4)])?.map(({ placed }) => placed),
      ).toEqual([null, { left: 0, top: 0 }])
    })

    it('leaves out a hidden member, whose box and offsets read as no place it draws', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 50%; top: 20px; display: none"></div><div style="position: absolute; left: 100px; top: 5px; width: 10px; height: 10px"></div>',
      )
      await measure(shown, [at(3), at(4)])

      expect(
        shownGroup(shown, [at(3), at(4)])?.map(({ index }) => index),
      ).toEqual([4])
    })

    it('keeps a free wrapper whose box is 0 by 0, holding free children alone', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 50px; top: 10px"><div style="position: absolute; left: 0; top: 0; width: 20px; height: 20px"></div></div>',
      )
      await measure(shown, [KEY])

      expect(shownGroup(shown, [KEY])).toMatchObject([
        { index: 3, placed: { left: 50, top: 10 } },
      ])
    })

    it('answers null for keys read from other bytes', async () => {
      const shown = await mount('<div></div><div></div>')
      const stale = [
        { ...at(3), hash: 'e'.repeat(64) },
        { ...at(4), hash: 'e'.repeat(64) },
      ]
      await measure(shown, stale)

      expect(shownGroup(shown, stale)).toBeNull()
    })

    it('answers null for elements nothing measured', async () => {
      const shown = await mount('<div></div><div></div>')

      expect(shownGroup(shown, [at(3), at(4)])).toBeNull()
    })
  })

  describe('shownResize', () => {
    it('reads how the measured element takes a corner drag', async () => {
      const shown = await mount('<div style="width: 40px; height: 40px"></div>')
      await measure(shown, [KEY])

      expect(shownResize(shown, KEY)?.kind).toBe('box')
    })

    it('reads nothing for a locked element, whose corners draw no marks', async () => {
      const shown = await mount(
        '<div data-locked style="width: 40px; height: 40px"></div>',
      )
      await measure(shown, [KEY])

      expect(shownResize(shown, KEY)).toBeNull()
    })

    it('reads nothing from a frame showing other bytes', async () => {
      const shown = await mount('<p>Words</p>')
      const stale = { ...KEY, hash: 'f'.repeat(64) }
      await measure(shown, [stale])

      expect(shownResize(shown, stale)).toBeNull()
    })

    it('reads nothing for a placed Text open for typing, whose corners draw no marks', async () => {
      const shown = await mount('<p>Words</p>')
      await measure(shown, [KEY])

      newTextStore.setState({ key: KEY })

      expect(shownResize(shown, KEY)).toBeNull()
    })
  })

  describe('shownTurn', () => {
    it('reads a turned element as taking a turn, though it takes no resize', async () => {
      const shown = await mount(
        '<div style="width: 40px; height: 40px; rotate: 30deg"></div>',
      )
      await measure(shown, [KEY])

      expect(shownResize(shown, KEY)).toBeNull()
      expect(shownTurn(shown, KEY)).toBe(true)
    })

    it('reads a locked element as taking none', async () => {
      const shown = await mount(
        '<div data-locked style="width: 40px; height: 40px"></div>',
      )
      await measure(shown, [KEY])

      expect(shownTurn(shown, KEY)).toBe(false)
    })

    it('reads inline text as taking none, since no rotate turns it', async () => {
      const shown = await mount('<span>Words</span>')
      await measure(shown, [KEY])

      expect(shownTurn(shown, KEY)).toBe(false)
    })

    it('reads a placed Text open for typing as taking none', async () => {
      const shown = await mount('<p>Words</p>')
      await measure(shown, [KEY])

      newTextStore.setState({ key: KEY })

      expect(shownTurn(shown, KEY)).toBe(false)
    })
  })

  describe('placedOffsets', () => {
    it('reads the offsets a placed element holds', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 12px; top: 34px"></div>',
      )
      await measure(shown, [KEY])

      expect(placedOffsets(shown, KEY)).toEqual({ left: 12, top: 34 })
    })

    it('reads a locked element as holding none for a drag', async () => {
      const shown = await mount(
        '<div data-locked style="position: absolute; left: 10px; top: 20px"></div>',
      )
      await measure(shown, [KEY])

      expect(placedOffsets(shown, KEY)).toBeNull()
    })

    it('reads an element in the flow as unplaced', async () => {
      const shown = await mount(
        '<div style="position: relative; left: 12px"></div>',
      )
      await measure(shown, [KEY])

      expect(placedOffsets(shown, KEY)).toBeNull()
    })

    it("reads a ghost's offsets, which a press on it drags before any measure", async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 900px; top: 34px; width: 10px; height: 10px"></div>',
      )
      const { result, unmount } = renderHook(() => useGhosts(shown, KEY.frame))
      stop = unmount
      await expect.poll(() => result.current).not.toBeNull()

      expect(placedOffsets(shown, KEY)).toEqual({ left: 900, top: 34 })
    })

    describe('once a release moved it', () => {
      const LANDED = 'e'.repeat(64)
      const DROP = { left: 62, top: 84 }
      const PLACED =
        '<div style="position: absolute; left: 12px; top: 34px; width: 20px; height: 20px"></div>'

      /** Holds the board's writes until `answer` lets the last one go. */
      function holdWrites() {
        let answer = (_status: number, _body: unknown) => {}
        vi.stubGlobal(
          'fetch',
          (url: string) =>
            new Promise<Response>((resolve) => {
              // A tree read answers at once, with none to read.
              if (url !== '/api/frames/edit') {
                resolve(new Response('null', { status: 404 }))
                return
              }
              answer = (status, body) =>
                resolve(new Response(JSON.stringify(body), { status }))
            }),
        )
        return {
          land: () =>
            answer(200, {
              ok: true,
              data: { ref: KEY.frame, index: 3, indexes: [3], hash: LANDED },
            }),
          refuse: () =>
            answer(409, {
              ok: false,
              error: { code: 'stale-address', message: 'the file moved' },
            }),
        }
      }

      afterEach(() => {
        vi.unstubAllGlobals()
      })

      async function dropped() {
        const shown = await mount(PLACED)
        await measure(shown, [KEY])
        const writes = holdWrites()
        const move = startPlacedMove('studio/home', KEY)
        move?.preview(DROP)
        const landing = move?.commit(DROP)
        return { shown, writes, landing }
      }

      it('reads the drop while its write is out', async () => {
        const { shown, writes, landing } = await dropped()

        const offsets = placedOffsets(shown, KEY)
        writes.refuse()
        await landing

        expect(offsets).toEqual(DROP)
      })

      it('reads the drop at the bytes the write left until the frame measures it there', async () => {
        const { shown, writes, landing } = await dropped()
        writes.land()
        await landing
        await settled(shown)
        const key = { ...KEY, hash: LANDED }
        const unmeasured = placedOffsets(shown, key)
        const element = shown
          .querySelector('iframe')
          ?.contentDocument?.querySelector('div')
        element?.style.setProperty('left', '70px')

        stop()
        await measure(shown, [key])

        expect(unmeasured).toEqual(DROP)
        expect(placedOffsets(shown, key)).toEqual({ left: 70, top: 84 })
      })

      it('holds its outline at the drop until a refusal lets it go', async () => {
        const { shown, writes, landing } = await dropped()
        await expect.poll(() => heldOutline()).not.toBeNull()

        const held = heldOutline()
        writes.refuse()
        await landing
        await settled(shown)

        expect(held).toMatchObject({
          key: KEY,
          box: { x: 62, y: 84, width: 20, height: 20 },
        })
        expect(heldOutline()).toBeNull()
      })

      it("reads the file's offsets again once the write is refused", async () => {
        const { shown, writes, landing } = await dropped()

        writes.refuse()
        await landing

        expect(placedOffsets(shown, KEY)).toEqual({ left: 12, top: 34 })
      })

      it('reads where a nudge left it, for a drag and for the next nudge', async () => {
        const shown = await mount(PLACED)
        await measure(shown, [KEY])
        const writes = holdWrites()
        const landing = startGroupEdit('studio/home', [KEY])?.commit([
          {
            index: 3,
            declarations: [
              { property: 'left', value: '13px' },
              { property: 'top', value: '34px' },
            ],
          },
        ])

        const drag = placedOffsets(shown, KEY)
        const nudge = shownGroup(shown, [KEY])?.[0]?.placed
        writes.refuse()
        await landing

        expect([drag, nudge]).toEqual([
          { left: 13, top: 34 },
          { left: 13, top: 34 },
        ])
      })

      it('reads the side a resize pinned elsewhere moved', async () => {
        const shown = await mount(PLACED)
        await measure(shown, [KEY])
        const writes = holdWrites()
        const landing = startElementResize('studio/home', KEY, {
          kind: 'box',
          inset: { width: 0, height: 0 },
        })?.commit({ width: 30, height: 30 }, { left: 2, top: 24 })
        await settled(shown)

        const offsets = placedOffsets(shown, KEY)
        writes.refuse()
        await landing

        expect(offsets).toEqual({ left: 2, top: 24 })
      })
    })
  })

  describe('startGroupEdit', () => {
    it('puts back a side an earlier preview wrote once a later one leaves it', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 0; top: 0; width: 20px; height: 20px"></div><div style="position: absolute; left: 40px; top: 0"><p>a</p></div>',
      )
      const edit = startGroupEdit('studio/home', [KEY, { ...KEY, index: 4 }])
      const container = shown
        .querySelector('iframe')
        ?.contentDocument?.querySelectorAll<HTMLElement>('body > div')[1]

      edit?.preview([
        { index: 4, declarations: [{ property: 'width', value: '120px' }] },
      ])
      edit?.preview([
        { index: 4, declarations: [{ property: 'top', value: '5px' }] },
      ])

      await settled(shown)
      expect(container?.style.width).toBe('')
      expect(container?.style.top).toBe('5px')
    })

    it('leaves a member stating no offsets as it was after a cancel', async () => {
      const shown = await mount(
        '<div style="position: absolute; left: 0; top: 0; width: 20px; height: 20px"></div><div style="position: absolute"><p>a</p></div>',
      )
      const edit = startGroupEdit('studio/home', [KEY, { ...KEY, index: 4 }])
      const member = shown
        .querySelector('iframe')
        ?.contentDocument?.querySelectorAll('body > div')[1]

      edit?.preview([
        {
          index: 4,
          declarations: [
            { property: 'left', value: '40px' },
            { property: 'top', value: '10px' },
            { property: 'width', value: '120px' },
          ],
        },
      ])
      edit?.cancel()

      await settled(shown)
      expect(member?.getAttribute('style')).toBe('position: absolute')
    })
  })

  describe('startElementResize', () => {
    const paragraph = (shown: HTMLElement) => {
      const element = shown
        .querySelector('iframe')
        ?.contentDocument?.querySelector('p')
      if (!element) throw new Error('No paragraph mounted')
      return element
    }

    /** How the element takes a corner drag, once the frame measured it. */
    async function readOf(shown: HTMLDivElement, key: ElementKey) {
      await measure(shown, [key])
      const read = shownResize(shown, key)
      if (!read) throw new Error('The element reads no resize')
      return read
    }

    it('previews only the width of text, whose height keeps hugging', async () => {
      const shown = await mount('<p>Words</p>')
      const resize = startElementResize('studio/home', KEY, {
        kind: 'text',
        inset: { width: 0, height: 0 },
      })

      resize?.preview({ width: 240, height: 90 })

      await settled(shown)
      expect(paragraph(shown).style.width).toBe('240px')
      expect(paragraph(shown).style.height).toBe('')
    })

    it('previews the flip of an axis the drag crossed, putting it back on a cancel', async () => {
      const shown = await mount('<p style="width: 100px">Words</p>')
      const resize = startElementResize('studio/home', KEY, {
        kind: 'box',
        inset: { width: 0, height: 0 },
      })
      // The element's turn answers ahead of anything sent after it.
      await settled(shown)

      resize?.preview({ width: 60, height: 20, crossed: { x: true, y: false } })
      await settled(shown)
      expect(paragraph(shown).style.scale).toBe('-1 1')

      resize?.preview({ width: 60, height: 20, crossed: UNCROSSED })
      await settled(shown)
      expect(paragraph(shown).style.scale).toBe('')
      resize?.cancel()
    })

    it('puts the width a preview replaced back on a cancel', async () => {
      const shown = await mount('<p style="width: fit-content">Words</p>')
      const resize = startElementResize('studio/home', KEY, {
        kind: 'text',
        inset: { width: 0, height: 0 },
      })

      resize?.preview({ width: 240, height: 90 })
      resize?.cancel()

      await settled(shown)
      expect(paragraph(shown).style.width).toBe('fit-content')
    })

    it('shows the dragged size to the inspector until the drag ends', async () => {
      await mount('<p>Words</p>')
      const resize = startElementResize('studio/home', KEY, {
        kind: 'text',
        inset: { width: 0, height: 0 },
      })

      resize?.preview({ width: 240, height: 90 })
      expect(resizingStore.getState()).toEqual({
        key: KEY,
        size: { width: 240, height: 90 },
      })
      resize?.cancel()

      expect(resizingStore.getState()).toBeNull()
    })

    it('previews the offsets that keep a placed element’s pinned side', async () => {
      const shown = await mount(
        '<p style="position: absolute; left: 20px; top: 30px">Words</p>',
      )
      const resize = startElementResize('studio/home', KEY, {
        kind: 'text',
        inset: { width: 0, height: 0 },
      })

      resize?.preview({ width: 240, height: 90 }, { left: 0, top: 30 })

      await settled(shown)
      expect(paragraph(shown).style.left).toBe('0px')
      expect(paragraph(shown).style.width).toBe('240px')
      resize?.cancel()
      await settled(shown)
      expect(paragraph(shown).style.left).toBe('20px')
    })

    it('puts back every declaration a container’s preview wrote on a cancel', async () => {
      const shown = await mount(
        '<div style="display: flex; width: 400px"><div style="flex: 1 1 0"><p>a</p></div></div>',
      )
      const key = { ...KEY, index: 4 }
      const read = await readOf(shown, key)
      const resize = startElementResize('studio/home', key, read)
      const child = shown
        .querySelector('iframe')
        ?.contentDocument?.querySelector<HTMLElement>('div > div')

      resize?.preview({ width: 120, height: read.sizing?.layout.height ?? 0 })
      await settled(shown)
      expect(child?.style.flex).toBe('0 1 auto')
      resize?.cancel()
      await settled(shown)

      expect(child?.style.flex).toBe('1 1 0px')
      expect(child?.style.width).toBe('')
    })

    it('leaves a hugging container’s style as it was after a cancel of a drag on both sides', async () => {
      const shown = await mount(
        '<div style="display: flex; gap: 8px"><p>a</p><p>b</p></div>',
      )
      const read = await readOf(shown, KEY)
      const resize = startElementResize('studio/home', KEY, read)
      const container = shown
        .querySelector('iframe')
        ?.contentDocument?.querySelector('body > div')

      resize?.preview({ width: 300, height: 200 })
      resize?.cancel()

      await settled(shown)
      expect(container?.getAttribute('style')).toBe('display: flex; gap: 8px')
    })

    it('leaves a Fill row child’s style as it was after a cancel of a drag on both sides', async () => {
      const shown = await mount(
        '<style>.grow { flex: 1 }</style><div style="display: flex; width: 400px"><div class="grow" style="width: 100px"><p>a</p></div></div>',
      )
      const key = { ...KEY, index: 5 }
      const read = await readOf(shown, key)
      const resize = startElementResize('studio/home', key, read)
      const child = shown
        .querySelector('iframe')
        ?.contentDocument?.querySelector('.grow')

      resize?.preview({
        width: 160,
        height: (read.sizing?.layout.height ?? 0) + 40,
      })
      resize?.cancel()

      await settled(shown)
      expect(child?.getAttribute('style')).toBe('width: 100px;')
    })
  })
})
