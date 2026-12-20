import '../../styles.css'

import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { liveStore } from '@/client/live/store'
import { flipFrame, themeStore } from '@/client/theme/store'
import { elementIndex } from '@/shared/frame-bridge/elements'
import type { FrameRecord } from '@/shared/records/list'
import { frameOf } from '@/test/board'
import { BRIDGE } from '@/test/frame-bridge'

import CLIP from '../../../../test/fixtures/boards/basic/marketing/assets/clip.webm?url'
import { onBoardClock, request } from '../bridge/channel'
import { dropPending, holdBoxes } from '../geometry/write'
import { holdHover, hoverElement } from '../hover'
import { carryKey } from '../inspector/element/write'
import { modeStore } from '../mode'
import { carriedStore } from '../place/tool'
import { endPreview, setPreview } from '../preview/store'
import {
  clear,
  select,
  selectElement,
  selectElements,
  selectionStore,
} from '../selection'
import { heldOutline, holdOutline, holdThrough } from './held'
import { holdAtPaint, previewStep } from './measures'
import { newTextStore } from './new-text'
import { ElementGhosts, ElementOverlay } from './overlay'
import { rotatingStore } from './rotate'
import { editingTextStore } from './text-in-place'
import { trees } from './tree'

const HASH = 'c'.repeat(64)
const HERO = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})

// Indices past the skipped injected style and bridge: html 0, head 1, body 2, h1 3.
const SOURCE = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}h1{margin:20px 0 0 30px;width:248px}</style></head><body><h1>Hello, world</h1></body></html>`

let layer: HTMLDivElement | undefined

afterEach(() => {
  act(() => holdOutline(null))
  act(() => newTextStore.setState({ key: null, drawn: 0 }))
  act(() => editingTextStore.setState({ key: null }))
  act(() => clear(selectionStore))
  layer?.remove()
  layer = undefined
})

async function mountFrame(source = SOURCE): Promise<HTMLDivElement> {
  layer = document.createElement('div')
  const frame = document.createElement('div')
  frame.dataset.frame = HERO.ref
  frame.style.cssText = `position:absolute;width:${HERO.box.width}px;height:${HERO.box.height}px`
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'display:block;width:100%;height:100%;border:0'
  const loaded = new Promise((resolve) =>
    iframe.addEventListener('load', resolve, { once: true }),
  )
  // Every source loads the bridge, which the overlay reads the page through.
  iframe.srcdoc = source.replace('</head>', `${BRIDGE}</head>`)
  frame.append(iframe)
  layer.append(frame)
  document.body.append(layer)
  await loaded
  // Its reply follows the hash the bridge announced as it started.
  await request(iframe, 'element-box', { index: 0, hash: '' })
  return layer
}

function outline(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-element-selection]')
}

describe('ElementOverlay', () => {
  describe('with several selected', () => {
    // Indices past the skipped injected style: html 0, head 1, body 2, h1 3, h2 4.
    const TWO = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}h1,h2{margin:0;height:40px}</style></head><body><h1>One</h1><h2>Two</h2></body></html>`
    const members = [
      { frame: HERO.ref, index: 3, hash: HASH },
      { frame: HERO.ref, index: 4, hash: HASH },
    ]

    it('draws one outline each inside one box carrying their size', async () => {
      const mounted = await mountFrame(TWO)
      act(() => selectElements(selectionStore, 'studio/home', members))

      const { container } = render(
        <ElementOverlay frames={[HERO]} container={mounted} />,
      )

      await vi.waitFor(() =>
        expect(container.querySelector('[data-chip]')).toHaveTextContent(
          '400 × 80',
        ),
      )
      const drawn = container.querySelectorAll<HTMLElement>(
        '[data-element-selection]',
      )
      expect([...drawn].map((outline) => outline.dataset.elementIndex)).toEqual(
        ['3', '4'],
      )
      expect(container.querySelectorAll('[data-element-group]')).toHaveLength(1)
    })

    it('draws no corner marks on the box while a member sits in the flow', async () => {
      const mounted = await mountFrame(TWO)
      act(() => selectElements(selectionStore, 'studio/home', members))

      const { container } = render(
        <ElementOverlay frames={[HERO]} container={mounted} />,
      )

      await vi.waitFor(() =>
        expect(container.querySelector('[data-element-group]')).not.toBeNull(),
      )
      expect(container.querySelector('[data-element-corner]')).toBeNull()
    })

    it('draws four corner marks on the box once every member is free', async () => {
      const free = TWO.replace(
        'h1,h2{margin:0;height:40px}',
        'h1,h2{margin:0;height:40px;position:absolute;left:10px}h1{top:10px}h2{top:100px}',
      )
      const mounted = await mountFrame(free)
      act(() => selectElements(selectionStore, 'studio/home', members))

      const { container } = render(
        <ElementOverlay frames={[HERO]} container={mounted} />,
      )

      await vi.waitFor(() =>
        expect(
          container.querySelectorAll(
            '[data-element-group] [data-element-corner]',
          ),
        ).toHaveLength(4),
      )
    })

    it('follows a member whose inline offsets a drag previews', async () => {
      const free = TWO.replace(
        'h1,h2{margin:0;height:40px}',
        'h1,h2{margin:0;height:40px;width:100px;position:absolute;left:10px}h1{top:10px}h2{top:100px}',
      )
      const mounted = await mountFrame(free)
      act(() => selectElements(selectionStore, 'studio/home', members))
      const { container } = render(
        <ElementOverlay frames={[HERO]} container={mounted} />,
      )
      await vi.waitFor(() =>
        expect(container.querySelector('[data-chip]')).toHaveTextContent(
          '100 × 130',
        ),
      )

      const h2 = mounted
        .querySelector('iframe')
        ?.contentDocument?.querySelector('h2')
      act(() => h2?.style.setProperty('left', '110px'))

      await vi.waitFor(() =>
        expect(container.querySelector('[data-chip]')).toHaveTextContent(
          '200 × 130',
        ),
      )
    })

    it('draws the marks again once one is left', async () => {
      const mounted = await mountFrame(TWO)
      act(() => selectElements(selectionStore, 'studio/home', members))
      const { container } = render(
        <ElementOverlay frames={[HERO]} container={mounted} />,
      )

      act(() => selectElement(selectionStore, 'studio/home', members[1]!))

      await waitFor(() =>
        expect(
          container.querySelectorAll('[data-element-selection]'),
        ).toHaveLength(1),
      )
      expect(container.querySelector('[data-chip]')).not.toBeNull()
    })
  })

  it("outlines the selected element at its box within the frame's box, with its size", async () => {
    const container = await mountFrame()
    act(() =>
      selectElement(selectionStore, 'studio/home', {
        frame: HERO.ref,
        index: 3,
        hash: HASH,
      }),
    )

    const { container: drawn } = render(
      <ElementOverlay frames={[HERO]} container={container} />,
    )

    await waitFor(() => expect(outline(drawn)?.style.left).toBe('130px'))
    expect(outline(drawn)?.style.top).toBe('70px')
  })

  describe('marking a hovered element', () => {
    const headline = { frame: HERO.ref, index: 3, hash: HASH }

    afterEach(() => {
      act(() => hoverElement(null))
    })

    function hovered(container: HTMLElement): HTMLElement | null {
      return container.querySelector<HTMLElement>('[data-element-hover]')
    }

    it('outlines it at its box in a 1 px line, with no marks or size', async () => {
      const container = await mountFrame()
      act(() => hoverElement(headline))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await waitFor(() => expect(hovered(drawn)?.style.left).toBe('130px'))
      const mark = hovered(drawn)
      expect(mark?.style.top).toBe('70px')
      expect(getComputedStyle(mark as HTMLElement).outlineWidth).toBe('1px')
      // Outside the element's edge, so it reads on a fill in the same blue.
      expect(getComputedStyle(mark as HTMLElement).outlineOffset).toBe('0px')
      expect(drawn.querySelector('[data-element-corner]')).toBeNull()
      expect(drawn.querySelector('[data-chip]')).toBeNull()
    })

    it('lets the outline go once nothing is hovered', async () => {
      const container = await mountFrame()
      act(() => hoverElement(headline))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await waitFor(() => expect(hovered(drawn)).not.toBeNull())

      act(() => hoverElement(null))

      expect(hovered(drawn)).toBeNull()
    })

    it('draws nothing while a canvas drag runs', async () => {
      const container = await mountFrame()
      act(() => hoverElement(headline))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await waitFor(() => expect(hovered(drawn)).not.toBeNull())

      act(() => holdHover(true))
      act(() => hoverElement(headline))

      expect(hovered(drawn)).toBeNull()
      act(() => holdHover(false))
    })

    it('draws nothing for an element the page gives no box', async () => {
      const container = await mountFrame(
        SOURCE.replace('width:248px', 'width:248px;display:none'),
      )
      act(() => hoverElement(headline))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      // The page answers in order, so a later reply means the outline's read has landed.
      const iframe = container.querySelector('iframe')
      if (!iframe) throw new Error('expected the frame')
      await act(() => request(iframe, 'element-box', { index: 0, hash: '' }))
      expect(hovered(drawn)).toBeNull()
    })

    it('leaves the selected element to its own outline', async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', headline))
      act(() => hoverElement(headline))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await waitFor(() => expect(outline(drawn)).not.toBeNull())
      expect(hovered(drawn)).toBeNull()
    })

    it("clips the outline at the frame's edge, inside the claim outline", async () => {
      const container = await mountFrame(
        SOURCE.replace('width:248px', 'width:600px'),
      )
      act(() => hoverElement(headline))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await waitFor(() => expect(hovered(drawn)?.style.width).toBe('600px'))
      // The 230 px past the frame are cut, each side easing out for the line.
      const line = 'calc(1px / var(--zoom, 1))'
      expect(hovered(drawn)?.style.clipPath).toBe(
        `inset(calc(0px - ${line}) calc(230px - ${line}) calc(0px - ${line}) calc(0px - ${line}))`,
      )
    })
  })

  describe("outlining a hovered container's children", () => {
    // html 0, head 1, body 2, the card 3, its p 4 and span 5, the span's b 6.
    const CARD = SOURCE.replace(
      '<h1>Hello, world</h1>',
      '<div style="display:flex;gap:10px;padding:8px"><p style="margin:0">Label</p><span>Dot <b>x</b></span></div>',
    )
    const card = { frame: HERO.ref, index: 3, hash: HASH }

    /** Seeds the frame's tree at the hovered bytes, each element by its index and parent. */
    function seedTree(rows: readonly [number, number | null][]) {
      trees.store.setState({
        byRef: {
          [HERO.ref]: {
            status: 'ready',
            version: 0,
            tree: {
              ref: HERO.ref,
              hash: HASH,
              body: 2,
              elements: rows.map(([index, parent]) => ({
                index,
                parent,
                tag: 'div',
                name: 'div',
                textOnly: false,
                layout: 'block',
                round: false,
                placed: false,
              })),
            },
          },
        },
      })
    }

    function children(container: HTMLElement): HTMLElement[] {
      return [
        ...container.querySelectorAll<HTMLElement>(
          '[data-element-hover-child]',
        ),
      ]
    }

    afterEach(() => {
      act(() => hoverElement(null))
      trees.store.setState({ byRef: {} })
    })

    it('outlines each direct child in a dotted line under the hover, and no grandchild', async () => {
      const container = await mountFrame(CARD)
      seedTree([
        [3, null],
        [4, 3],
        [5, 3],
        [6, 5],
      ])
      act(() => hoverElement(card))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await waitFor(() => expect(children(drawn)).toHaveLength(2))
      const [label] = children(drawn)
      const own = drawn.querySelector<HTMLElement>('[data-element-hover]')
      expect(label?.style.left).toBe('108px')
      expect(getComputedStyle(label as HTMLElement).outlineStyle).toBe('dotted')
      expect(Number(label?.style.zIndex)).toBeLessThan(
        Number(own?.style.zIndex),
      )
    })

    it('outlines no locked child', async () => {
      const container = await mountFrame(
        CARD.replace(
          '<p style="margin:0">',
          '<p data-locked style="margin:0">',
        ),
      )
      seedTree([
        [3, null],
        [4, 3],
        [5, 3],
      ])
      act(() => hoverElement(card))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await waitFor(() => expect(children(drawn)).toHaveLength(1))
    })

    it('outlines no child while a canvas drag runs', async () => {
      const container = await mountFrame(CARD)
      seedTree([
        [3, null],
        [4, 3],
      ])
      act(() => hoverElement(card))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await waitFor(() => expect(children(drawn)).toHaveLength(1))

      act(() => holdHover(true))

      expect(children(drawn)).toHaveLength(0)
      act(() => holdHover(false))
    })
  })

  describe("outlining a selection's parent", () => {
    // html 0, head 1, body 2, the card 3, its title 4 and row 5, the row's squares 6 and 7.
    const CARD = SOURCE.replace(
      '<h1>Hello, world</h1>',
      '<div style="padding:20px"><p style="margin:0">Title</p><div style="display:flex;gap:10px;width:110px"><i style="width:50px;height:50px"></i><b style="width:50px;height:50px"></b></div></div>',
    )
    const ROWS = [
      [3, null],
      [4, 3],
      [5, 3],
      [6, 5],
      [7, 5],
    ] as const
    const key = (index: number) => ({ frame: HERO.ref, index, hash: HASH })

    beforeEach(() => {
      trees.store.setState({
        byRef: {
          [HERO.ref]: {
            status: 'ready',
            version: 0,
            tree: {
              ref: HERO.ref,
              hash: HASH,
              body: 2,
              elements: ROWS.map(([index, parent]) => ({
                index,
                parent,
                tag: 'div',
                name: 'div',
                textOnly: false,
                layout: 'block',
                round: false,
                placed: false,
              })),
            },
          },
        },
      })
    })

    afterEach(() => {
      act(() => {
        holdHover(false)
        hoverElement(null)
      })
      trees.store.setState({ byRef: {} })
    })

    function parents(drawn: HTMLElement): HTMLElement[] {
      return [...drawn.querySelectorAll<HTMLElement>('[data-element-parent]')]
    }

    /** The overlay over the card with these elements selected, once their own outline draws. */
    async function selecting(indexes: readonly number[], source = CARD) {
      const mounted = await mountFrame(source)
      act(() => selectElements(selectionStore, 'studio/home', indexes.map(key)))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={mounted} />,
      )
      await waitFor(() => expect(outline(drawn)).not.toBeNull())
      const iframe = mounted.querySelector('iframe')
      if (!iframe) throw new Error('expected the frame')
      // The page answers in order, so a later reply means the parent's read has landed.
      await act(() => request(iframe, 'element-box', { index: 0, hash: '' }))
      return drawn
    }

    it('dots the direct parent alone, under the selection and as far off it, so the solid line covers an edge they share', async () => {
      const drawn = await selecting([7])

      expect(parents(drawn)).toHaveLength(1)
      const [row] = parents(drawn)
      const own = outline(drawn)
      expect(row?.style.width).toBe('110px')
      expect(getComputedStyle(row as HTMLElement).outlineStyle).toBe('dotted')
      expect(row?.style.outlineOffset).toBe(own?.style.outlineOffset)
      expect(Number(row?.style.zIndex)).toBeLessThan(Number(own?.style.zIndex))
    })

    it("dots nothing for the frame's own child", async () => {
      const drawn = await selecting([3])

      expect(parents(drawn)).toHaveLength(0)
    })

    it('dots the one parent several share', async () => {
      const drawn = await selecting([6, 7])

      expect(parents(drawn).map(({ style }) => style.width)).toEqual(['110px'])
    })

    it('dots nothing for several in different parents', async () => {
      const drawn = await selecting([4, 7])

      expect(parents(drawn)).toHaveLength(0)
    })

    it('covers a parent the size of its child with the selection', async () => {
      const drawn = await selecting(
        [6],
        CARD.replace('gap:10px;width:110px', 'width:50px').replace(
          '<b style="width:50px;height:50px"></b>',
          '',
        ),
      )

      const [row] = parents(drawn)
      const own = outline(drawn)
      const place = ({ style }: HTMLElement) => [
        style.left,
        style.top,
        style.width,
        style.height,
        style.outlineOffset,
      ]
      expect(place(row as HTMLElement)).toEqual(place(own as HTMLElement))
    })

    it("cuts the line at the frame's edge", async () => {
      const drawn = await selecting(
        [7],
        CARD.replace('width:110px', 'width:600px'),
      )

      // 20 px in, so 220 of the row's 600 sit past the frame's 400.
      expect(parents(drawn)[0]?.style.clipPath).toContain(
        'calc(220px - calc(3px / var(--zoom, 1)))',
      )
    })

    it('keeps the line as far off as the ring of a text open for typing', async () => {
      act(() => editingTextStore.setState({ key: key(4) }))

      const drawn = await selecting([4])

      expect(parents(drawn)[0]?.style.outlineOffset).toBe(
        'calc(3px / var(--zoom, 1))',
      )
    })

    it.each([
      ['the parent, whose hover line is solid', 5],
      ['what holds the parent, which dots it as a child', 3],
    ])('leaves the line to a hover on %s', async (_case, hovered) => {
      const drawn = await selecting([7])

      act(() => hoverElement(key(hovered)))

      expect(parents(drawn)).toHaveLength(0)
    })

    it('keeps the line through a hover on a sibling', async () => {
      const drawn = await selecting([7])

      act(() => hoverElement(key(6)))

      expect(parents(drawn)).toHaveLength(1)
    })

    it('draws no line while a canvas drag runs', async () => {
      const drawn = await selecting([7])

      act(() => holdHover(true))

      expect(parents(drawn)).toHaveLength(0)
    })
  })

  describe('showing distances while Alt is held', () => {
    // html 0, head 1, body 2, the row 3, its two boxes 4 and 5, 10 px apart.
    const ROW = SOURCE.replace(
      '<h1>Hello, world</h1>',
      '<div style="display:flex;gap:10px"><div style="width:40px;height:20px"></div><div style="width:40px;height:20px"></div></div>',
    )
    const first = { frame: HERO.ref, index: 4, hash: HASH }
    const second = { frame: HERO.ref, index: 5, hash: HASH }

    function tags(container: HTMLElement): string[] {
      return [...container.querySelectorAll('[data-distance-tag]')].map(
        (tag) => tag.textContent ?? '',
      )
    }

    afterEach(() => {
      fireEvent.keyUp(window, { key: 'Alt' })
      act(() => hoverElement(null))
    })

    it('draws the gap from the selected element to the hovered one', async () => {
      const container = await mountFrame(ROW)
      act(() => selectElement(selectionStore, 'studio/home', first))
      act(() => hoverElement(second))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await waitFor(() =>
        expect(drawn.querySelector('[data-element-hover]')).not.toBeNull(),
      )

      fireEvent.keyDown(window, { key: 'Alt', altKey: true })

      await waitFor(() => expect(tags(drawn)).toEqual(['10']))
    })

    it("hides the selection's size chip while the gaps show", async () => {
      const container = await mountFrame(ROW)
      act(() => selectElement(selectionStore, 'studio/home', first))
      act(() => hoverElement(second))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await waitFor(() =>
        expect(
          drawn.querySelector('[data-element-selection] [data-chip]'),
        ).not.toBeNull(),
      )

      fireEvent.keyDown(window, { key: 'Alt', altKey: true })

      await waitFor(() => expect(tags(drawn)).toEqual(['10']))
      expect(
        drawn.querySelector('[data-element-selection] [data-chip]'),
      ).toBeNull()
    })

    it('clears the distances once Alt is let go', async () => {
      const container = await mountFrame(ROW)
      act(() => selectElement(selectionStore, 'studio/home', first))
      act(() => hoverElement(second))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      fireEvent.keyDown(window, { key: 'Alt', altKey: true })
      await waitFor(() => expect(tags(drawn)).toEqual(['10']))

      fireEvent.keyUp(window, { key: 'Alt' })

      expect(tags(drawn)).toEqual([])
    })

    it('draws no distances with nothing selected', async () => {
      const container = await mountFrame(ROW)
      act(() => hoverElement(second))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await waitFor(() =>
        expect(drawn.querySelector('[data-element-hover]')).not.toBeNull(),
      )

      fireEvent.keyDown(window, { key: 'Alt', altKey: true })

      expect(tags(drawn)).toEqual([])
    })
  })

  describe('corner marks and the size chip', () => {
    /** Draws the overlay with the frame's first body element selected. */
    async function selecting(body: string): Promise<HTMLElement> {
      const container = await mountFrame(
        SOURCE.replace('<h1>Hello, world</h1>', body),
      )
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          frame: HERO.ref,
          index: 3,
          hash: HASH,
        }),
      )
      const drawn = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      ).container
      // Drawn once the frame answers with the element's measure.
      await waitFor(() => expect(outline(drawn)).not.toBeNull())
      return drawn
    }
    const marks = (drawn: HTMLElement) =>
      drawn.querySelectorAll('[data-element-corner]').length
    const chip = (drawn: HTMLElement) => drawn.querySelector('[data-chip]')

    it('draws four marks on text, whose chip names its height as hugging', async () => {
      const drawn = await selecting('<h1>Hello, world</h1>')

      expect(marks(drawn)).toBe(4)
      expect(chip(drawn)).toHaveTextContent(/^248 × Hug$/)
    })

    it('shows the angle a canvas turn draws in the chip until the turn ends', async () => {
      const drawn = await selecting('<h1>Hello, world</h1>')
      const key = { frame: HERO.ref, index: 3, hash: HASH }

      act(() => rotatingStore.setState({ key, degrees: -45 }))
      expect(chip(drawn)).toHaveTextContent(/^-45°$/)
      expect(outline(drawn)).toHaveAttribute('data-element-turning')

      act(() => rotatingStore.setState(null))
      expect(chip(drawn)).toHaveTextContent(/^248 × Hug$/)
    })

    it('draws the outline alone on a locked element, marked for the gestures', async () => {
      const drawn = await selecting('<h1 data-locked>Hello, world</h1>')

      expect(outline(drawn)).toHaveAttribute('data-element-locked')
      expect(marks(drawn)).toBe(0)
    })

    it('outlines a free wrapper whose box is 0 by 0', async () => {
      const drawn = await selecting(
        '<div style="position:absolute;left:50px;top:10px"><i style="position:absolute;width:20px;height:20px"></i></div>',
      )

      expect(outline(drawn)?.style.left).toBe('150px')
    })

    it('draws nothing for a hidden element, which holds no box', async () => {
      const drawn = await selecting('<h1>Hello, world</h1>')
      const heading = layer
        ?.querySelector('iframe')
        ?.contentDocument?.querySelector('h1')

      act(() => heading?.setAttribute('hidden', ''))

      await waitFor(() => expect(outline(drawn)).toBeNull())
    })

    it('names a height text states on itself in px', async () => {
      const drawn = await selecting(
        '<h1 style="height: 30px">Hello, world</h1>',
      )

      expect(marks(drawn)).toBe(4)
      expect(chip(drawn)).toHaveTextContent(/^248 × 30$/)
    })

    it.each([
      ['a shape', '<div style="width: 80px; height: 40px"></div>', /^80 × 40$/],
      [
        'an image',
        '<img alt="" style="width: 80px; height: 40px">',
        /^80 × 40$/,
      ],
      [
        'a video',
        '<video style="width: 80px; height: 40px"></video>',
        /^80 × 40$/,
      ],
      [
        'a container',
        '<section style="width: 80px; height: 40px"><p>Held</p></section>',
        /^80 × 40$/,
      ],
      [
        'text holding an inline element',
        '<p style="width: 80px; height: 40px">Some <b>bold</b></p>',
        /^80 × 40$/,
      ],
    ])(
      'draws four marks on %s, with both sides in px',
      async (_name, body, size) => {
        const drawn = await selecting(body)

        expect(marks(drawn)).toBe(4)
        expect(chip(drawn)).toHaveTextContent(size)
      },
    )

    it.each([
      [
        'a divider',
        '<hr style="width: 80px; height: 2px; border: 0">',
        /^80 × 2$/,
      ],
      [
        'rotated text',
        '<p style="width: 80px; height: 40px; rotate: 90deg">Turned</p>',
        /^40 × 80$/,
      ],
      [
        'a rotated container',
        '<section style="width: 80px; height: 40px; rotate: 90deg"><p>Held</p></section>',
        /^40 × 80$/,
      ],
      [
        'a shape under 24px tall',
        '<div style="width: 80px; height: 23px"></div>',
        /^80 × 23$/,
      ],
      [
        'a shape under 24px wide',
        '<div style="width: 23px; height: 80px"></div>',
        /^23 × 80$/,
      ],
    ])('draws no marks on %s', async (_name, body, size) => {
      const drawn = await selecting(body)

      expect(marks(drawn)).toBe(0)
      expect(chip(drawn)).toHaveTextContent(size)
    })

    describe('a placed Text not yet used', () => {
      const key = { frame: HERO.ref, index: 3, hash: HASH }
      const placed = (hints: number, hash = HASH) =>
        act(() =>
          newTextStore.setState({ key: { ...key, hash }, drawn: hints }),
        )

      it('draws no outline, marks, or chip until its first caret', async () => {
        placed(0)

        const drawn = await selecting('<h1>Hello, world</h1>')

        expect(outline(drawn)?.style.outline).toBe('none')
        expect(marks(drawn)).toBe(0)
        expect(chip(drawn)).toBeNull()
      })

      it.each([
        ['while it waits with no caret', null],
        ['while it holds the caret', key],
        [
          'at the bytes a style set before the first letter left',
          null,
          'd'.repeat(64),
        ],
      ])(
        'takes the edit ring alone %s',
        async (_name, caret, hash?: string) => {
          placed(1, hash)
          act(() => editingTextStore.setState({ key: caret }))

          const drawn = await selecting('<h1>Hello, world</h1>')

          expect(outline(drawn)).toHaveAttribute('data-element-editing')
          expect(outline(drawn)?.style.outline).toContain('solid')
          expect(outline(drawn)?.style.outlineOffset).toBe(
            'calc(3px / var(--zoom, 1))',
          )
          expect(marks(drawn)).toBe(0)
          expect(chip(drawn)).toBeNull()
        },
      )
    })

    it('draws the plain outline with a light hairline just outside it', async () => {
      const drawn = await selecting('<h1>Hello, world</h1>')

      expect(outline(drawn)?.style.outlineOffset).toBe(
        'calc(2px / var(--zoom, 1))',
      )
      expect(drawn.querySelector('[data-element-hairline]')).not.toBeNull()
    })

    it('rings a text open for typing further off, with its hairline and no marks or chip', async () => {
      act(() =>
        editingTextStore.setState({
          key: { frame: HERO.ref, index: 3, hash: HASH },
        }),
      )

      const drawn = await selecting('<h1>Hello, world</h1>')

      expect(outline(drawn)).toHaveAttribute('data-element-editing')
      expect(outline(drawn)?.style.outline).toContain('solid')
      expect(outline(drawn)?.style.outlineOffset).toBe(
        'calc(3px / var(--zoom, 1))',
      )
      expect(drawn.querySelector('[data-element-hairline]')).not.toBeNull()
      expect(marks(drawn)).toBe(0)
      expect(chip(drawn)).toBeNull()
    })

    it('draws them again once the placed Text ends its edit', async () => {
      act(() =>
        newTextStore.setState({
          key: { frame: HERO.ref, index: 3, hash: HASH },
          drawn: 1,
        }),
      )
      const drawn = await selecting('<h1>Hello, world</h1>')

      act(() => newTextStore.setState({ key: null, drawn: 0 }))

      expect(outline(drawn)?.style.outline).toContain('solid')
      expect(marks(drawn)).toBe(4)
      expect(chip(drawn)).toHaveTextContent(/^248 × Hug$/)
    })

    it('keeps four marks on a shape 24px on both sides', async () => {
      const drawn = await selecting(
        '<div style="width: 24px; height: 24px"></div>',
      )

      expect(marks(drawn)).toBe(4)
      expect(chip(drawn)).toHaveTextContent(/^24 × 24$/)
    })

    it('keeps the marks a held drop read while the written key waits on the reload', async () => {
      const container = await mountFrame()
      const key = { frame: HERO.ref, index: 3, hash: HASH }
      act(() =>
        holdOutline({
          key,
          box: { x: 300, y: 200, width: 248, height: 30 },
          read: {
            kind: 'text',
            natural: null,
            hugsHeight: true,
            inset: { width: 0, height: 0 },
            sizing: null,
          },
        }),
      )
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          ...key,
          hash: 'd'.repeat(64),
        }),
      )

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      expect(marks(drawn)).toBe(4)
      expect(chip(drawn)).toHaveTextContent(/^248 × Hug$/)
    })
  })

  it('follows the element as it resizes', async () => {
    const container = await mountFrame()
    act(() =>
      selectElement(selectionStore, 'studio/home', {
        frame: HERO.ref,
        index: 3,
        hash: HASH,
      }),
    )
    const { container: drawn } = render(
      <ElementOverlay frames={[HERO]} container={container} />,
    )
    const heading = container
      .querySelector('iframe')
      ?.contentDocument?.querySelector('h1')

    act(() => heading?.style.setProperty('width', '120px'))

    await expect.poll(() => outline(drawn)?.style.width).toBe('120px')
  })

  it('draws nothing when the frame shows other bytes than the selection names', async () => {
    const container = await mountFrame()
    act(() =>
      selectElement(selectionStore, 'studio/home', {
        frame: HERO.ref,
        index: 3,
        hash: 'd'.repeat(64),
      }),
    )

    const { container: drawn } = render(
      <ElementOverlay frames={[HERO]} container={container} />,
    )

    expect(outline(drawn)).toBeNull()
  })

  describe('the media bar', () => {
    let notes: HTMLDivElement | undefined

    afterEach(() => {
      notes?.remove()
      notes = undefined
    })

    /** Draws the overlay over a frame holding `media` selected, and answers its bar and the media's box. */
    async function drawBar(media: string) {
      const container = await mountFrame(
        `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}</style></head><body>${media}</body></html>`,
      )
      // The bar draws in the notes layer beside the frames' layer, both at the page's origin.
      container.style.cssText = 'position:absolute;left:0;top:0'
      notes = document.createElement('div')
      notes.dataset.notesLayer = ''
      notes.style.cssText = 'position:absolute;left:0;top:0'
      document.body.append(notes)
      const frame = { ...HERO, box: { ...HERO.box, x: 0, y: 0 } }
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          frame: HERO.ref,
          index: 3,
          hash: HASH,
        }),
      )
      render(<ElementOverlay frames={[frame]} container={container} />)
      const bar = await waitFor(() => {
        const found = notes?.querySelector<HTMLElement>('[data-media-bar]')
        if (!found) throw new Error('no media bar drawn yet')
        return found
      })
      const element = container
        .querySelector('iframe')
        ?.contentDocument?.querySelector('video, audio')
      if (!element) throw new Error('the frame holds no media')
      return {
        element,
        bar: bar.getBoundingClientRect(),
        media: element.getBoundingClientRect(),
        time: bar.querySelector('[data-media-time]'),
        track: bar.querySelector('input[type="range"]'),
      }
    }

    /** The rules in the media's page that hide a video's own strip. */
    function stripRules(media: Element): string[] {
      return [...media.ownerDocument.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .map((rule) => rule.cssText)
        .filter(
          (text) =>
            text.includes('::-webkit-media-controls') &&
            text.includes('display: none'),
        )
    }

    it("draws a video's bar inside its bottom edge, 4px in on three sides", async () => {
      const { bar, media } = await drawBar(
        `<video src="${CLIP}" style="display:block;width:320px;height:180px"></video>`,
      )

      expect(bar.left).toBeCloseTo(media.left + 4, 0)
      expect(bar.right).toBeCloseTo(media.right - 4, 0)
      expect(bar.bottom).toBeCloseTo(media.bottom - 4, 0)
      expect(bar.top).toBeGreaterThan(media.top)
    })

    it('keeps the bar inside a video 80px wide, dropping the time and the track', async () => {
      const { bar, media, time, track } = await drawBar(
        `<video src="${CLIP}" style="display:block;width:80px;height:45px"></video>`,
      )

      expect(bar.left).toBeGreaterThanOrEqual(media.left)
      expect(bar.right).toBeLessThanOrEqual(media.right)
      expect(time).not.toBeVisible()
      expect(track).not.toBeVisible()
    })

    it('holds the track and the time in a bar wide enough for them', async () => {
      const { time, track } = await drawBar(
        `<video src="${CLIP}" style="display:block;width:320px;height:180px"></video>`,
      )

      expect(time).toBeVisible()
      expect(track).toBeVisible()
    })

    it("hides the browser's own strip under a video's bar", async () => {
      const { element } = await drawBar(
        `<video src="${CLIP}" controls style="display:block;width:320px;height:180px"></video>`,
      )

      // A computed style never reads the strip's pseudo-element, so the rule is read off the page's sheets.
      await waitFor(() => expect(stripRules(element)).toHaveLength(1))
    })

    it('keeps the video at its file index while its strip is hidden', async () => {
      const { element } = await drawBar(
        `<video src="${CLIP}" controls style="display:block;width:320px;height:180px"></video>`,
      )
      await waitFor(() => expect(stripRules(element)).toHaveLength(1))

      expect(elementIndex(element.ownerDocument, element)).toBe(3)
    })

    it("leaves an audio's own player drawn above its bar", async () => {
      const { element } = await drawBar(
        `<audio src="${CLIP}" controls style="display:block;width:120px"></audio>`,
      )

      expect(stripRules(element)).toHaveLength(0)
    })

    it("draws an audio's bar under it at the audio's width", async () => {
      const { bar, media } = await drawBar(
        `<audio src="${CLIP}" controls style="display:block;width:120px"></audio>`,
      )

      expect(bar.top).toBeGreaterThanOrEqual(media.bottom)
      expect(bar.width).toBeCloseTo(media.width, 0)
    })
  })

  describe('holding a dropped outline', () => {
    const HEADING = { frame: HERO.ref, index: 3, hash: HASH }
    const DROP = { x: 300, y: 200, width: 248, height: 30 }

    it('draws the measured box over a hold left from the drag before', async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      act(() => holdOutline({ key: HEADING, box: DROP, read: null }))

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await expect.poll(() => outline(drawn)?.style.left).toBe('130px')
    })

    it('keeps drawing the drop while the written key waits on the reload', async () => {
      const container = await mountFrame()
      act(() => holdOutline({ key: HEADING, box: DROP, read: null }))
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          ...HEADING,
          hash: 'd'.repeat(64),
        }),
      )

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      // The hero sits at 100, and the drop is held in its own pixels.
      expect(outline(drawn)?.style.left).toBe('400px')
      expect(heldOutline()).not.toBeNull()
    })

    it('gives way once another key measures, as the reloaded frame does', async () => {
      const container = await mountFrame()
      act(() => holdOutline({ key: HEADING, box: DROP, read: null }))
      // The body, index 2, measures at once, as the reloaded element would.
      act(() =>
        selectElement(selectionStore, 'studio/home', { ...HEADING, index: 2 }),
      )

      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )

      await expect.poll(() => heldOutline()).toBeNull()
      expect(outline(drawn)?.style.left).toBe('100px')
    })

    it('lets go when the selection leaves the frame', async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      act(() => holdOutline({ key: HEADING, box: DROP, read: null }))
      render(<ElementOverlay frames={[HERO]} container={container} />)

      act(() => clear(selectionStore))

      await expect.poll(() => heldOutline()).toBeNull()
    })
  })

  describe('through a write that reloads the frame', () => {
    const HEADING = { frame: HERO.ref, index: 3, hash: HASH }
    const WRITTEN = { ...HEADING, hash: 'd'.repeat(64) }

    /** The heading selected with its outline drawn at 130 px. */
    async function outlined() {
      const layer = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={layer} />,
      )
      await expect.poll(() => outline(drawn)?.style.left).toBe('130px')
      return { layer, drawn }
    }

    /** Lands a write of the heading, so the selection names bytes no page shows yet. */
    function land(from = HEADING, to = WRITTEN) {
      carryKey(from, to)
      act(() => selectElement(selectionStore, 'studio/home', to))
    }

    /** Reloads the frame at the written bytes with the heading at 200 px. */
    async function reload(layer: HTMLDivElement) {
      const iframe = layer.querySelector('iframe')
      if (!iframe) throw new Error('No frame mounted')
      const loaded = new Promise((resolve) =>
        iframe.addEventListener('load', resolve, { once: true }),
      )
      iframe.srcdoc = SOURCE.replace(HASH, WRITTEN.hash)
        .replace('0 0 30px', '0 0 100px')
        .replace('</head>', `${BRIDGE}</head>`)
      await act(() => loaded)
      // The page answers in order, so this reply means the outline's read has landed.
      await act(() => request(iframe, 'element-box', { index: 0, hash: '' }))
    }

    it('keeps the outline where it was until the written bytes are measured', async () => {
      const { layer, drawn } = await outlined()

      land()
      const waiting = outline(drawn)?.style.left
      await reload(layer)

      expect(waiting).toBe('130px')
      await expect.poll(() => outline(drawn)?.style.left).toBe('200px')
    })

    it('keeps it through a second write that lands before the first is measured', async () => {
      const { drawn } = await outlined()

      land()
      land(WRITTEN, { ...HEADING, hash: 'e'.repeat(64) })

      expect(outline(drawn)?.style.left).toBe('130px')
    })

    it('moves it only once the still over the new page is gone', async () => {
      const { layer, drawn } = await outlined()
      const still = document.createElement('iframe')
      still.dataset.still = 'true'
      layer.querySelector('iframe')?.after(still)

      land()
      await reload(layer)
      const covered = outline(drawn)?.style.left
      still.remove()

      expect(covered).toBe('130px')
      await expect.poll(() => outline(drawn)?.style.left).toBe('200px')
    })

    it('lets it go at once for another element picked meanwhile', async () => {
      const { drawn } = await outlined()

      land()
      act(() =>
        selectElement(selectionStore, 'studio/home', { ...WRITTEN, index: 2 }),
      )

      expect(outline(drawn)).toBeNull()
    })

    it('lets it go as the selection drops to the frame', async () => {
      const { drawn } = await outlined()

      land()
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      expect(outline(drawn)).toBeNull()
    })
  })

  describe('under a drag', () => {
    const HEADING = { frame: HERO.ref, index: 3, hash: HASH }

    it("draws at the frame's answer to each step, ahead of any later push", async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await expect.poll(() => outline(drawn)?.style.width).toBe('248px')

      await act(() =>
        previewStep(HEADING, [
          { property: 'width', value: '60px' },
          { property: 'margin-left', value: '10px' },
        ]),
      )

      await expect
        .poll(() => [outline(drawn)?.style.left, outline(drawn)?.style.width])
        .toEqual(['110px', '60px'])
    })

    it('waits for the paint the frame shows the step in, so neither leads', async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await expect.poll(() => outline(drawn)?.style.width).toBe('248px')
      const iframe = container.querySelector('iframe')
      if (!iframe) throw new Error('No frame mounted')
      const measure = {
        index: 3,
        box: { x: 30, y: 20, width: 60, height: 37 },
        read: null,
        placed: null,
        nested: false,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
      }
      const at = performance.now() + 60 - onBoardClock(iframe, 0)

      const held = holdAtPaint(HERO.ref, iframe, { hash: HASH, measure, at })
      await new Promise((painted) => requestAnimationFrame(painted))
      const before = outline(drawn)?.style.width
      await act(() => held)

      expect([before, outline(drawn)?.style.width]).toEqual(['248px', '60px'])
    })

    it('never blanks between the bytes a release wrote and their measure', async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await expect.poll(() => outline(drawn)?.style.width).toBe('248px')
      const step = previewStep(HEADING, [{ property: 'width', value: '60px' }])
      holdThrough(HEADING, step, new Promise(() => {}))
      await act(() => step)

      // The selection moves to the written bytes, which the page does not show yet.
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          ...HEADING,
          hash: 'd'.repeat(64),
        }),
      )

      expect(outline(drawn)?.style.width).toBe('60px')
    })

    it('holds the released outline through a write that lands before its last step paints', async () => {
      const container = await mountFrame()
      act(() => selectElement(selectionStore, 'studio/home', HEADING))
      const { container: drawn } = render(
        <ElementOverlay frames={[HERO]} container={container} />,
      )
      await expect.poll(() => outline(drawn)?.style.width).toBe('248px')
      const step = Promise.resolve({
        hash: HASH,
        at: performance.now() + 1000,
        measure: {
          index: 3,
          box: { x: 30, y: 20, width: 60, height: 37 },
          read: null,
          placed: null,
          nested: false,
          margin: { top: 0, right: 0, bottom: 0, left: 0 },
        },
      })

      holdThrough(HEADING, step, new Promise(() => {}))
      await act(() => step)
      act(() =>
        selectElement(selectionStore, 'studio/home', {
          ...HEADING,
          hash: 'd'.repeat(64),
        }),
      )

      expect(outline(drawn)?.style.width).toBe('60px')
    })
  })

  describe('ghosting an element past the edge', () => {
    // A box at 350, 20 in the 400 px wide hero, its right 50 px past the edge.
    const PAST = SOURCE.replace(
      '<h1>Hello, world</h1>',
      '<div style="position:absolute;left:350px;top:20px;width:100px;height:50px"></div>',
    )

    function ghosts(container: HTMLElement): HTMLElement[] {
      return [
        ...container.querySelectorAll<HTMLElement>('[data-element-ghost]'),
      ]
    }

    afterEach(() => {
      act(() => {
        modeStore.setState({ mode: 'edit', tool: 'move' })
        carriedStore.setState({ out: null })
      })
    })

    it('draws a ghost at the element box while its frame is selected', async () => {
      const container = await mountFrame(PAST)
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container: drawn } = render(
        <ElementGhosts frames={[HERO]} container={container} />,
      )

      await waitFor(() => expect(ghosts(drawn)).toHaveLength(1))
      const [ghost] = ghosts(drawn)
      expect([
        ghost?.dataset.ghostIndex,
        ghost?.dataset.ghostHash,
        ghost?.style.left,
        ghost?.style.top,
        ghost?.style.width,
      ]).toEqual(['3', HASH, '450px', '70px', '100px'])
    })

    it('leaves out the ghost and picture of an element dragged out, keeping its neighbor', async () => {
      const container = await mountFrame(
        PAST.replace(
          '</div>',
          '</div><div style="position:absolute;left:360px;top:120px;width:100px;height:50px"></div>',
        ),
      )
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))
      const { container: drawn } = render(
        <ElementGhosts frames={[HERO]} container={container} />,
      )
      await waitFor(() => expect(ghosts(drawn)).toHaveLength(2))

      act(() =>
        carriedStore.setState({
          out: { frame: HERO.ref, index: 3, hash: HASH },
        }),
      )

      expect(ghosts(drawn).map(({ dataset }) => dataset.ghostIndex)).toEqual([
        '4',
      ])
      expect(drawn.querySelectorAll('img')).toHaveLength(1)
    })

    it('reads again as a drag previews the element further out', async () => {
      const container = await mountFrame(PAST)
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))
      const { container: drawn } = render(
        <ElementGhosts frames={[HERO]} container={container} />,
      )
      const box = container
        .querySelector('iframe')
        ?.contentDocument?.querySelector<HTMLElement>('body > div')
      await waitFor(() => expect(ghosts(drawn)).toHaveLength(1))

      act(() => box?.style.setProperty('left', '380px'))

      await expect.poll(() => ghosts(drawn)[0]?.style.left).toBe('480px')
    })

    it('draws none for a selected frame that scrolls past its height', async () => {
      const container = await mountFrame(PAST)
      const scrolling = { ...HERO, scroll: true }
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container: drawn } = render(
        <ElementGhosts frames={[scrolling]} container={container} />,
      )

      expect(ghosts(drawn)).toEqual([])
    })

    // Drawn plain first, so the empty read follows a ghost that had arrived.
    it.each([
      ['an upright phone', { device: 'phone' }],
      ['an upright tablet', { device: 'tablet' }],
      ['an upright foldable', { device: 'foldable' }],
      ['a turned phone', { device: 'phone', turn: 'left' }],
      ['a laptop', { device: 'laptop' }],
    ] as const)(
      'drops the ghost once a selected frame shows %s',
      async (_name, shown) => {
        const container = await mountFrame(PAST)
        act(() => select(selectionStore, 'studio/home', [HERO.ref]))
        const { container: drawn, rerender } = render(
          <ElementGhosts frames={[HERO]} container={container} />,
        )
        await waitFor(() => expect(ghosts(drawn)).toHaveLength(1))

        rerender(
          <ElementGhosts
            frames={[{ ...HERO, ...shown }]}
            container={container}
          />,
        )

        expect(ghosts(drawn)).toEqual([])
      },
    )

    it('draws none while nothing on the frame is selected', async () => {
      const container = await mountFrame(PAST)

      const { container: drawn } = render(
        <ElementGhosts frames={[HERO]} container={container} />,
      )

      expect(ghosts(drawn)).toEqual([])
    })

    it.each([
      ['Play', { mode: 'play' }],
      ['the Note tool', { tool: 'note' }],
    ] as const)('draws none in %s', async (_name, state) => {
      const container = await mountFrame(PAST)
      act(() => modeStore.setState(state))
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container: drawn } = render(
        <ElementGhosts frames={[HERO]} container={container} />,
      )

      expect(ghosts(drawn)).toEqual([])
    })
  })

  describe('painting an element past the edge', () => {
    // A box at 350, 20 in the 400 px wide hero, its right 50 px past the edge.
    const BOX =
      '<div style="position:absolute;left:350px;top:20px;width:100px;height:50px"></div>'
    const PAST = SOURCE.replace('<h1>Hello, world</h1>', BOX)
    const OPEN = { ...HERO, order: 3, showOverflow: true as const }

    function pictures(container: HTMLElement): HTMLImageElement[] {
      return [...container.querySelectorAll('img')]
    }

    /** What the nth picture asks the board for. */
    function asked(container: HTMLElement, at = 0): URLSearchParams {
      const src = pictures(container)[at]?.src ?? ''
      return new URL(src, location.href).searchParams
    }

    async function draw(frame: FrameRecord = OPEN, source = PAST) {
      const container = await mountFrame(source)
      return render(<ElementGhosts frames={[frame]} container={container} />)
    }

    async function drawPainted(frame: FrameRecord = OPEN, source = PAST) {
      const drawn = await draw(frame, source)
      await waitFor(() =>
        expect(pictures(drawn.container).length).toBeGreaterThan(0),
      )
      return drawn
    }

    afterEach(() => {
      act(() => {
        modeStore.setState({ mode: 'edit', tool: 'move' })
        themeStore.setState({ choice: 'system', system: 'light' })
        themeStore.setState({ flipped: new Set() })
        liveStore.setState({ reloads: {}, kept: {} })
        endPreview([HERO.ref])
        dropPending([HERO.ref])
      })
    })

    it('paints the picture of the element at its place while nothing is selected', async () => {
      const { container } = await drawPainted()

      const query = asked(container)
      expect([
        query.get('ref'),
        query.get('element'),
        query.get('hash'),
        query.get('theme'),
        query.get('scale'),
      ]).toEqual([HERO.ref, '3', HASH, 'light', '2'])
      const at = pictures(container)[0]?.parentElement?.style
      expect([at?.left, at?.top, at?.width, at?.height]).toEqual([
        '450px',
        '70px',
        '100px',
        '50px',
      ])
    })

    it('shows the picture past the edge alone, stacked with its frame', async () => {
      const { container } = await drawPainted()

      const at = pictures(container)[0]?.parentElement?.style
      expect(at?.clipPath).toContain('evenodd')
      expect(at?.zIndex).toBe('3')
    })

    it('draws an unselected frame’s picture with no ghost for a press to take', async () => {
      const { container } = await drawPainted()

      expect(container.querySelector('[data-element-ghost]')).toBeNull()
      expect(pictures(container)[0]?.parentElement?.style.outline).toBe('')
    })

    it('paints a locked element past the edge with no ghost, while its frame is selected', async () => {
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container } = await drawPainted(
        OPEN,
        PAST.replace('<div ', '<div data-locked="" '),
      )

      expect(pictures(container)).toHaveLength(1)
      expect(container.querySelector('[data-element-ghost]')).toBeNull()
    })

    it('draws nothing of a locked element past the edge of a frame that clips', async () => {
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container } = await drawPainted(
        HERO,
        PAST.replace(
          BOX,
          `${BOX.replace('<div ', '<div data-locked="" ')}${BOX}`,
        ),
      )

      expect(pictures(container)).toHaveLength(1)
      expect(asked(container).get('element')).toBe('4')
    })

    it('paints the picture inside the ghost of a selected frame that clips', async () => {
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container } = await drawPainted(HERO)

      expect(
        container.querySelector('[data-element-ghost] > img'),
      ).not.toBeNull()
    })

    it('tints the ghost only until its picture loads', async () => {
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))
      const { container } = await drawPainted(HERO)
      const [picture] = pictures(container)
      if (!picture) throw new Error('no picture')
      const tinted = () =>
        getComputedStyle(picture.parentElement as Element).backgroundColor
      expect(tinted()).not.toBe('rgba(0, 0, 0, 0)')

      fireEvent.load(picture)

      expect(tinted()).toBe('rgba(0, 0, 0, 0)')
    })

    it('keeps its last picture until the next one loads, untinted', async () => {
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))
      const { container } = await drawPainted(HERO)
      const [first] = pictures(container)
      if (!first) throw new Error('no picture')
      fireEvent.load(first)

      act(() => liveStore.setState({ reloads: { [HERO.ref]: 1 } }))
      const [last, next] = pictures(container)
      const shown = [last, next].map(
        (picture) => picture && getComputedStyle(picture).visibility,
      )
      const tint = getComputedStyle(
        first.parentElement as Element,
      ).backgroundColor
      if (next) fireEvent.load(next)

      expect(last).toBe(first)
      expect(shown).toEqual(['visible', 'hidden'])
      expect(tint).toBe('rgba(0, 0, 0, 0)')
      expect(pictures(container)).toEqual([next])
    })

    describe('over another frame', () => {
      const BESIDE = frameOf('beside', {
        box: { x: 520, y: 50, width: 400, height: 300 },
      })

      async function drawBeside(frame: FrameRecord) {
        act(() => select(selectionStore, 'studio/home', [HERO.ref]))
        const container = await mountFrame(PAST)
        const { container: drawn } = render(
          <ElementGhosts frames={[frame, BESIDE]} container={container} />,
        )
        await waitFor(() =>
          expect(drawn.querySelector('[data-element-ghost]')).not.toBeNull(),
        )
        return drawn
      }

      it('outlines the ghost alone, with no picture and no tint', async () => {
        const drawn = await drawBeside(HERO)

        const ghost = drawn.querySelector<HTMLElement>('[data-element-ghost]')
        expect(pictures(drawn)).toEqual([])
        expect(ghost?.style.outline).toContain('dashed')
        expect(ghost && getComputedStyle(ghost).backgroundColor).toBe(
          'rgba(0, 0, 0, 0)',
        )
      })

      it('drops a picture still on its way once the ghost leaves its frame alone', async () => {
        act(() => select(selectionStore, 'studio/home', [HERO.ref]))
        const container = await mountFrame(PAST)
        const { container: drawn, rerender } = render(
          <ElementGhosts frames={[HERO]} container={container} />,
        )
        await waitFor(() => expect(pictures(drawn)).toHaveLength(1))
        const [picture] = pictures(drawn)

        rerender(
          <ElementGhosts frames={[HERO, BESIDE]} container={container} />,
        )

        await waitFor(() => expect(picture?.hasAttribute('src')).toBe(false))
      })

      it('leaves a picture on its way alone as its whole ghost goes', async () => {
        act(() => select(selectionStore, 'studio/home', [HERO.ref]))
        const container = await mountFrame(PAST)
        const { container: drawn } = render(
          <ElementGhosts frames={[HERO]} container={container} />,
        )
        await waitFor(() => expect(pictures(drawn)).toHaveLength(1))
        const [picture] = pictures(drawn)

        act(() => clear(selectionStore))
        await Promise.resolve()

        expect(pictures(drawn)).toEqual([])
        expect(picture?.hasAttribute('src')).toBe(true)
      })

      it('still paints a frame that shows its overflow', async () => {
        expect(pictures(await drawBeside(OPEN))).toHaveLength(1)
      })
    })

    it('keeps the picture mounted as its frame is selected and left', async () => {
      const { container } = await drawPainted()
      const [before] = pictures(container)

      act(() => select(selectionStore, 'studio/home', [HERO.ref]))
      const selected = container.querySelector('[data-element-ghost] > img')
      act(() => clear(selectionStore))

      expect(selected).toBe(before)
      expect(pictures(container)[0]).toBe(before)
    })

    it.each([
      ['the Note tool', { tool: 'note' }],
      ['the Frame tool', { tool: 'frame' }],
    ] as const)('paints under %s', async (_name, state) => {
      act(() => modeStore.setState(state))

      const { container } = await drawPainted()

      expect(pictures(container)).toHaveLength(1)
    })

    it('paints nothing in Play, where frames draw as they ship', async () => {
      const { container } = await drawPainted()

      act(() => modeStore.setState({ mode: 'play' }))

      expect(pictures(container)).toEqual([])
    })

    it.each([
      ['scrolls past its height', { scroll: true }],
      ['shows its device', { device: 'phone' }],
    ] as const)('paints nothing once the frame %s', async (_name, shown) => {
      const { container, rerender } = await drawPainted()
      const layerShown = layer ?? null

      rerender(
        <ElementGhosts
          frames={[{ ...OPEN, ...shown }]}
          container={layerShown}
        />,
      )

      expect(pictures(container)).toEqual([])
    })

    it('paints nothing once the switch is off again', async () => {
      const { container, rerender } = await drawPainted()
      const layerShown = layer ?? null

      rerender(<ElementGhosts frames={[HERO]} container={layerShown} />)

      expect(pictures(container)).toEqual([])
    })

    it('paints nothing at a previewed width, which the picture is not laid out at', async () => {
      const { container } = await drawPainted()

      act(() => setPreview([HERO.ref], 320))

      expect(pictures(container)).toEqual([])
    })

    it('asks for the other theme’s picture once the frame is flipped', async () => {
      const { container } = await drawPainted()

      act(() => flipFrame(HERO.ref))

      expect(asked(container).get('theme')).toBe('dark')
    })

    it('asks again for a frame reloaded with the same bytes, as a token write does', async () => {
      const { container } = await drawPainted()
      const [before] = pictures(container)
      const first = before?.src

      act(() => liveStore.setState({ reloads: { [HERO.ref]: 1 } }))

      expect(pictures(container)[0]?.src).not.toBe(first)
      // A fresh image, so the old pixels are gone before the new ones arrive.
      expect(pictures(container)[0]).not.toBe(before)
    })

    it('asks once for a reload the frame’s own page was kept through', async () => {
      const { container } = await drawPainted()
      const first = pictures(container)[0]?.src

      act(() =>
        liveStore.setState({
          reloads: { [HERO.ref]: 1 },
          kept: { [HERO.ref]: 1 },
        }),
      )

      expect(pictures(container)[0]?.src).toBe(first)
    })

    it('asks by the new bytes once the page is restamped', async () => {
      const { container } = await drawPainted()
      const iframe = layer?.querySelector('iframe')
      if (!iframe) throw new Error('no iframe')

      await act(() => request(iframe, 'restamp', { hash: 'e'.repeat(64) }))

      await expect.poll(() => asked(container).get('hash')).toBe('e'.repeat(64))
    })

    it('asks again at the frame’s new size, and not while a drag previews one', async () => {
      const { container, rerender } = await drawPainted()
      const first = pictures(container)[0]?.src
      const grown = { ...HERO.box, height: 320 }

      act(() => holdBoxes({ [HERO.ref]: grown }))
      const dragged = pictures(container)[0]?.src
      rerender(
        <ElementGhosts
          frames={[{ ...OPEN, box: grown }]}
          container={layer ?? null}
        />,
      )

      expect(dragged).toBe(first)
      expect(pictures(container)[0]?.src).not.toBe(first)
    })

    it.each([
      ['left', 'left:-50px;top:20px', ['50px', '70px']],
      ['top', 'left:20px;top:-25px', ['120px', '25px']],
    ])(
      'paints an element past the %s edge at its place',
      async (_edge, place, expected) => {
        const { container } = await drawPainted(
          OPEN,
          SOURCE.replace(
            '<h1>Hello, world</h1>',
            `<div style="position:absolute;${place};width:100px;height:50px"></div>`,
          ),
        )

        expect(asked(container).get('element')).toBe('3')
        const at = pictures(container)[0]?.parentElement?.style
        expect([at?.left, at?.top]).toEqual(expected)
      },
    )

    it('paints the first twenty in document order and leaves the rest', async () => {
      const { container } = await drawPainted(
        OPEN,
        SOURCE.replace('<h1>Hello, world</h1>', BOX.repeat(21)),
      )

      await waitFor(() => expect(pictures(container)).toHaveLength(20))
      expect(asked(container, 0).get('element')).toBe('3')
      expect(asked(container, 19).get('element')).toBe('22')
    })

    it('still ghosts the elements past the twentieth of a selected frame', async () => {
      act(() => select(selectionStore, 'studio/home', [HERO.ref]))

      const { container } = await drawPainted(
        OPEN,
        SOURCE.replace('<h1>Hello, world</h1>', BOX.repeat(21)),
      )

      await waitFor(() =>
        expect(container.querySelectorAll('[data-element-ghost]')).toHaveLength(
          21,
        ),
      )
      expect(pictures(container)).toHaveLength(20)
    })
  })
})
