import '../styles.css'

import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { liveStore } from '@/client/live/store'
import type { PageRecord } from '@/shared/records/list'
import type { BoardNote } from '@/shared/records/notes'
import { frameOf, pageOf } from '@/test/board'

import { Canvas } from './canvas'
import { closeNote } from './notes/tool'
import { notesShownStore } from './speaker-notes/shown'
import { canvasView } from './view'

function renderCanvas(content: PageRecord) {
  return render(
    <div style={{ width: 800, height: 600 }}>
      <Canvas page={content} reloads={{}} />
    </div>,
  )
}

function layerOf(container: HTMLElement): HTMLElement {
  const layer = container.querySelector<HTMLElement>('[data-layer]')
  if (!layer) throw new Error('no canvas layer')
  return layer
}

/** The layer's scale, read back off its transform. */
function scaleOf(container: HTMLElement): number {
  const match = /scale\((.+)\)/.exec(layerOf(container).style.transform)
  if (!match) throw new Error('no layer transform')
  return Number(match[1])
}

const zoomOf = (element: HTMLElement) =>
  Number(element.style.getPropertyValue('--zoom'))

function wheel(container: HTMLElement, init: WheelEventInit) {
  container
    .querySelector('[data-hit-layer]')
    ?.dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }),
    )
}

/** `steps` of a trackpad pinch's smallest ctrlKey wheel, each zooming in by 2 ** 0.03. */
function nudge(container: HTMLElement, steps: number) {
  for (let sent = 0; sent < steps; sent++) {
    wheel(container, { deltaY: -3, ctrlKey: true })
  }
}

/** A page of its own per case, since the canvas keeps each page's view for the session. */
function squarePage(name: string, side: number): PageRecord {
  return pageOf(
    [
      frameOf('a', {
        ref: `studio/${name}/a`,
        page: name,
        box: { x: 0, y: 0, width: side, height: side },
      }),
    ],
    name,
  )
}

describe('the --zoom property the chrome reads', () => {
  afterEach(() => {
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
  })

  it('writes a lone zoom step at once', () => {
    const { container } = renderCanvas(squarePage('lone', 200))

    wheel(container, { deltaY: -100, ctrlKey: true })

    expect(zoomOf(layerOf(container))).toBeCloseTo(1.2)
  })

  it('holds the steps after the first and catches up within 100 ms', () => {
    const { container } = renderCanvas(squarePage('bound', 200))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    nudge(container, 5)
    const held = zoomOf(layerOf(container))
    vi.advanceTimersByTime(100)

    expect(held).toBeCloseTo(2 ** 0.03)
    expect(zoomOf(layerOf(container))).toBeCloseTo(2 ** 0.15)
  })

  it('writes early once the held steps drift past 50%', () => {
    const { container } = renderCanvas(squarePage('drift', 200))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    // Five mouse notches of 1.2: the first writes, and the fourth trails it by 1.728.
    for (let notch = 0; notch < 5; notch++) {
      wheel(container, { deltaY: -100, ctrlKey: true })
    }

    expect(zoomOf(layerOf(container))).toBeCloseTo(1.2 ** 4)
  })

  it('reads the opened view at once on the frames and the notes layer', () => {
    const { container } = renderCanvas(squarePage('open', 4000))
    const notes = container.querySelector<HTMLElement>('[data-notes-layer]')
    if (!notes) throw new Error('no notes layer')
    const k = scaleOf(container)

    expect(k).toBeLessThan(1)
    expect(zoomOf(layerOf(container))).toBeCloseTo(k)
    expect(zoomOf(notes)).toBeCloseTo(k)
  })

  describe('with a note card open', () => {
    afterEach(() => {
      act(() => {
        closeNote()
        liveStore.setState({ notes: {} })
      })
    })

    // Fits at 40% with hero's corner pin 100 px above the viewport's center, so a zoom to 100% keeps it in view.
    const pinned = () =>
      pageOf(
        [
          frameOf('hero', {
            ref: 'studio/pinned/hero',
            page: 'pinned',
            box: { x: 0, y: 0, width: 390, height: 840 },
          }),
          frameOf('side', {
            ref: 'studio/pinned/side',
            page: 'pinned',
            box: { x: 390, y: -340, width: 390, height: 1180 },
          }),
        ],
        'pinned',
      )
    const cardBox = () => {
      const { left, top } = screen
        .getByRole('region', { name: 'Note 1' })
        .getBoundingClientRect()
      return { left: Math.round(left), top: Math.round(top) }
    }

    it('keeps the card through a 40% to 100% zoom, where a fresh one opens', async () => {
      act(() =>
        liveStore.setState({ notes: { 'studio/pinned': [pinnedNote()] } }),
      )
      const { container } = renderCanvas(pinned())
      const marker = screen.getByRole('button', { name: 'Note 1 on hero' })
      await userEvent.click(marker)
      expect(scaleOf(container)).toBeCloseTo(0.4)

      act(() => canvasView.zoomTo(1))
      await act(() => expect.poll(() => zoomOf(layerOf(container))).toBe(1))
      const caught = cardBox()
      await userEvent.keyboard('{Escape}')
      await userEvent.click(marker)

      expect(caught).toEqual(cardBox())
    })
  })
})

describe('zooming about a point', () => {
  it('keeps what stands under the point there, as a wheel at it does', () => {
    const { container } = renderCanvas(squarePage('about', 200))
    const drawn = () => {
      const box = container.querySelector('[data-frame]')
      if (!box) throw new Error('no frame')
      return box.getBoundingClientRect()
    }
    const { left: x, top: y } = drawn()

    act(() => canvasView.zoomBy(1.5, { x, y }))

    expect(drawn().width).toBeCloseTo(300)
    expect(drawn().left).toBeCloseTo(x)
    expect(drawn().top).toBeCloseTo(y)
  })
})

describe('a wheel over a note surface', () => {
  afterEach(() => {
    act(() => {
      closeNote()
      liveStore.setState({ notes: {} })
      notesShownStore.setState({ shown: false })
    })
  })

  /** A page of `hero` alone holding `notes`, and speaker notes drawn when `shown`. */
  function renderNoted(name: string, notes: BoardNote[], shown = false) {
    act(() => {
      liveStore.setState({ notes: { [`studio/${name}`]: notes } })
      notesShownStore.setState({ shown })
    })
    const hero = frameOf('hero', {
      ref: `studio/${name}/hero`,
      page: name,
      box: { x: 0, y: 0, width: 400, height: 300 },
      speakerNotes: 'Open on the price.',
    })
    return renderCanvas(pageOf([hero], name)).container
  }

  const gestures: [string, WheelEventInit][] = [
    ['wheel', { deltaY: 40 }],
    ['pinch', { deltaY: -10, ctrlKey: true }],
  ]

  /** The layer's transform before and after a wheel of `init` over `surface`. */
  function across(
    container: HTMLElement,
    surface: HTMLElement,
    init: WheelEventInit,
  ) {
    const before = layerOf(container).style.transform
    surface.dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }),
    )
    return { before, after: layerOf(container).style.transform }
  }

  it.each(gestures)(
    'leaves the board still on a %s over a thread',
    async (_, init) => {
      const container = renderNoted('thread', [pinnedNote()])
      await userEvent.click(
        screen.getByRole('button', { name: 'Note 1 on hero' }),
      )

      const { before, after } = across(
        container,
        screen.getByRole('list', { name: 'Messages' }),
        init,
      )

      expect(after).toBe(before)
    },
  )

  it.each(gestures)(
    'leaves the board still on a %s over a pin list',
    async (_, init) => {
      const container = renderNoted('list', [pinnedNote(), pinnedNote(2)])
      await userEvent.click(
        screen.getByRole('button', { name: '2 notes on hero' }),
      )

      const { before, after } = across(
        container,
        screen.getByRole('menuitem', { name: /^Note 2/ }),
        init,
      )

      expect(after).toBe(before)
    },
  )

  it.each(gestures)(
    'leaves the board still on a %s over speaker notes',
    (_, init) => {
      const container = renderNoted('strip', [], true)

      const { before, after } = across(
        container,
        screen.getByRole('textbox', { name: 'Speaker notes' }),
        init,
      )

      expect(after).toBe(before)
    },
  )

  it('pans the board on a wheel over a note pin', () => {
    const container = renderNoted('pin', [pinnedNote()])

    const { before, after } = across(
      container,
      screen.getByRole('button', { name: 'Note 1 on hero' }),
      { deltaY: 40 },
    )

    expect(after).not.toBe(before)
  })

  it('keeps panning as speaker notes slide under a pan', () => {
    const container = renderNoted('held', [], true)
    wheel(container, { deltaY: 40 })

    const { before, after } = across(
      container,
      screen.getByRole('textbox', { name: 'Speaker notes' }),
      { deltaY: 40 },
    )

    expect(after).not.toBe(before)
  })

  /** Whether a wheel of `init` over speaker notes reaches the browser cancelled. */
  function cancelled(init: WheelEventInit): boolean {
    renderNoted('swipe', [], true)
    const event = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ...init,
    })
    screen.getByRole('textbox', { name: 'Speaker notes' }).dispatchEvent(event)
    return event.defaultPrevented
  }

  it('leaves the browser to scroll the note', () => {
    expect(cancelled({ deltaY: 40 })).toBe(false)
  })

  it('keeps a sideways swipe from turning the browser back a page', () => {
    expect(cancelled({ deltaX: 40 })).toBe(true)
  })
})

/** An open developer note pinned to hero's top right corner, numbered 1 unless told. */
function pinnedNote(number = 1): BoardNote {
  return {
    id: `n_${number}`,
    number,
    frame: 'hero',
    anchor: null,
    text: 'Tighten the header',
    from: 'developer',
    author: 'Ada Lovelace',
    session: null,
    to: null,
    state: 'open',
    thread: null,
    createdAt: '2026-10-19T16:12:00.000Z',
    updatedAt: '2026-10-19T16:12:00.000Z',
    element: null,
  }
}
