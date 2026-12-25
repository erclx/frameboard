import '../styles.css'

import { act, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setCharacterKeys } from '@/client/actions/character-keys'
import { registerActions } from '@/client/actions/registry'
import {
  liveStore,
  receiveBoard,
  receiveClaims,
  useLive,
} from '@/client/live/store'
import { createStructure } from '@/client/live/structure'
import type { Claim } from '@/shared/records/claims'
import type {
  FrameRecord,
  PageRecord,
  ProjectRecord,
} from '@/shared/records/list'

import { Canvas } from './canvas'
import { useWaitingOnFirstLoad } from './frame-loading'
import { markHovered } from './label-room'
import { modeStore } from './mode'
import { closeNote, notesUi } from './notes/tool'
import { leaveFrame } from './play/entered'
import { endPreview, setPreview } from './preview/store'
import { clear, select, selectionStore, selectSection } from './selection'
import {
  createClipboardStore,
  renamingFrame,
  stopFrameRename,
  structureActions,
} from './structure/actions'
import { canvasView } from './view'
import { PAN_EASE_MS } from './wheel'

vi.mock('./frame-loading', { spy: true })

function frame(
  name: string,
  box: FrameRecord['box'],
  extra: Partial<FrameRecord> = {},
): FrameRecord {
  return {
    ref: `studio/home/${name}`,
    project: 'studio',
    page: 'home',
    name,
    path: `/board/studio/home/${name}.html`,
    box,
    order: 0,
    hidden: false,
    locked: false,
    hugWidth: false,
    hugHeight: false,
    scroll: false,
    widths: [],
    placed: true,
    modifiedAt: '2026-10-15T00:00:00.000Z',
    ...extra,
  }
}

function page(
  ref: string,
  frames: FrameRecord[],
  extra: Partial<PageRecord> = {},
): PageRecord {
  return {
    ref,
    project: 'studio',
    name: ref.split('/')[1] ?? '',
    path: `/board/${ref}`,
    index: 0,
    layoutError: null,
    frames,
    sections: [],
    ...extra,
  }
}

/** An agent's live reservation of `ref`, boxed where its frame will land. */
function reservation(ref: string): Claim {
  return {
    frame: ref,
    session: 's-1',
    agent: 'claude',
    tag: 'claude · s-1',
    claimedAt: '2026-10-19T10:00:00.000Z',
    expiresAt: '2999-01-01T00:00:00.000Z',
    box: { x: 0, y: 0, width: 390, height: 844 },
  }
}

function renderCanvas(
  content: PageRecord,
  onCommit = () => {},
  calls?: ReturnType<typeof createStructure>,
) {
  return render(
    <div style={{ width: 800, height: 600 }}>
      <Profiler id="canvas" onRender={onCommit}>
        <Canvas page={content} reloads={{}} calls={calls} />
      </Profiler>
    </div>,
  )
}

function layerOf(container: HTMLElement): HTMLElement {
  const layer = container.querySelector<HTMLElement>('[data-layer]')
  if (!layer) throw new Error('no canvas layer')
  return layer
}

// The glide's own clock, stepped by hand, so a case proving the view
// stopped reads it past the glide's end rather than waiting it out.
function fakeFrames() {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  })
}

/** Whether `read` returns the same count before and after a few frames. */
async function holdsAcrossFrames(read: () => number): Promise<boolean> {
  const at = read()
  for (let frame = 0; frame < 5; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
  return read() === at
}

/** The layer's translate and scale, read back off its transform. */
function viewOf(container: HTMLElement) {
  const match = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(
    layerOf(container).style.transform,
  )
  if (!match) throw new Error('no layer transform')
  return { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) }
}

function wheel(container: HTMLElement, init: WheelEventInit) {
  const hit = container.querySelector('[data-hit-layer]')
  hit?.dispatchEvent(
    new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }),
  )
}

/**
 * A pinch of `deltaY` in all, sent as the small ctrlKey wheels a trackpad
 * sends, which follow the zoom curve rather than stepping a notch each.
 */
function pinch(container: HTMLElement, deltaY: number, at: WheelEventInit) {
  const parts = Math.ceil(Math.abs(deltaY) / 25)
  for (let sent = 0; sent < parts; sent++) {
    wheel(container, { ...at, deltaY: deltaY / parts, ctrlKey: true })
  }
}

/** A press on the hit layer, one move, and a release, as a mouse sends them. */
function drag(
  container: HTMLElement,
  from: { x: number; y: number },
  to: { x: number; y: number },
  init: MouseEventInit = {},
) {
  const hit = container.querySelector('[data-hit-layer]')
  const event = (type: string, at: { x: number; y: number }) =>
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: at.x,
      clientY: at.y,
      ...init,
    })
  hit?.dispatchEvent(event('mousedown', from))
  window.dispatchEvent(event('mousemove', to))
  window.dispatchEvent(event('mouseup', to))
}

describe('Canvas', () => {
  afterEach(() => {
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
    modeStore.setState({ mode: 'edit', tool: 'move', spacePan: false })
    setCharacterKeys(true)
    liveStore.setState({ canWrite: false, aliases: {} })
    clear(selectionStore)
  })

  it('covers the frames with the hit layer in Edit', () => {
    const { container } = renderCanvas(
      page('studio/edit', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    expect(container.querySelector('[data-hit-layer]')).not.toBeNull()
  })

  describe('in Play', () => {
    const playPage = () =>
      page('studio/play', [frame('a', { x: 0, y: 0, width: 200, height: 200 })])

    /** The screen point at the middle of a frame's box as drawn. */
    function middleOf(container: HTMLElement, name: string) {
      const box = container
        .querySelector(`[data-frame="studio/home/${name}"]`)
        ?.getBoundingClientRect()
      if (!box) throw new Error(`no frame ${name}`)
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    }

    /** A press on the shield, an optional move, a release, and the click a browser follows with. */
    function pressShield(
      container: HTMLElement,
      from: { x: number; y: number },
      to = from,
    ) {
      const shield = container.querySelector('[data-play-shield]')
      const event = (type: string, at: { x: number; y: number }) =>
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: at.x,
          clientY: at.y,
        })
      shield?.dispatchEvent(event('mousedown', from))
      if (to !== from) window.dispatchEvent(event('mousemove', to))
      window.dispatchEvent(event('mouseup', to))
      shield?.dispatchEvent(event('click', to))
    }

    beforeEach(() => {
      modeStore.setState({ mode: 'play' })
    })

    // d3's click swallower outlives a drag until a macrotask, eating the next click.
    afterEach(async () => {
      leaveFrame()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    it('covers every frame with the shield, so the board keeps the wheel', () => {
      const { container } = renderCanvas(playPage())
      const { x, y } = middleOf(container, 'a')

      expect(
        document.elementFromPoint(x, y)?.hasAttribute('data-play-shield'),
      ).toBe(true)
    })

    it('enters the frame under a click, which then takes the pointer', async () => {
      const { container } = renderCanvas(playPage())
      const at = middleOf(container, 'a')
      // The frame comes live an animation frame after the view settles.
      await expect.poll(() => container.querySelector('iframe')).not.toBeNull()

      act(() => pressShield(container, at))

      expect(document.elementFromPoint(at.x, at.y)?.tagName).toBe('IFRAME')
    })

    it('tags the entered frame with how to leave it', () => {
      const { container, getByText } = renderCanvas(playPage())

      act(() => pressShield(container, middleOf(container, 'a')))

      expect(getByText('In frame, Esc to leave')).toBeVisible()
    })

    it('leaves the frame on a click over empty canvas', () => {
      const { container, queryByText } = renderCanvas(playPage())
      const at = middleOf(container, 'a')
      act(() => pressShield(container, at))

      act(() => pressShield(container, { x: at.x + 250, y: at.y }))

      expect(queryByText('In frame, Esc to leave')).toBeNull()
    })

    it('pans rather than entering on a drag that starts over a frame', () => {
      const { container, queryByText } = renderCanvas(playPage())
      const at = middleOf(container, 'a')
      const before = viewOf(container)

      act(() => pressShield(container, at, { x: at.x + 40, y: at.y }))

      expect({
        moved: viewOf(container).x - before.x,
        tag: queryByText('In frame, Esc to leave'),
      }).toEqual({ moved: 40, tag: null })
    })

    it('leaves the frame when the board returns to Edit', () => {
      const { container, queryByText } = renderCanvas(playPage())
      act(() => pressShield(container, middleOf(container, 'a')))

      act(() => modeStore.setState({ mode: 'edit' }))
      act(() => modeStore.setState({ mode: 'play' }))

      expect(queryByText('In frame, Esc to leave')).toBeNull()
    })

    it('writes no selection when it enters a frame', () => {
      const { container } = renderCanvas(playPage())

      act(() => pressShield(container, middleOf(container, 'a')))

      expect(selectionStore.getState().frames).toEqual([])
    })

    /** A pointer move over the shield, with `buttons` held. */
    function moveOver(
      container: HTMLElement,
      at: { x: number; y: number },
      buttons = 0,
    ) {
      container.querySelector('[data-play-shield]')?.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: at.x,
          clientY: at.y,
          buttons,
        }),
      )
    }

    const frameA = (container: HTMLElement) =>
      container.querySelector<HTMLElement>('[data-frame="studio/home/a"]')

    it('marks a frame not yet entered under the pointer with a pointer cursor', () => {
      const { container } = renderCanvas(playPage())

      moveOver(container, middleOf(container, 'a'))

      expect({
        hovered: frameA(container)?.hasAttribute('data-label-hover'),
        cursor:
          container.querySelector<HTMLElement>('[data-canvas]')?.style.cursor,
      }).toEqual({ hovered: true, cursor: 'pointer' })
    })

    it('drops the hover mark while a held button pans the board', () => {
      const { container } = renderCanvas(playPage())
      const at = middleOf(container, 'a')
      moveOver(container, at)

      moveOver(container, { x: at.x + 20, y: at.y }, 1)

      expect(frameA(container)?.hasAttribute('data-label-hover')).toBe(false)
    })

    it('enters on a press that jitters a pixel or two', () => {
      const { container, getByText } = renderCanvas(playPage())
      const at = middleOf(container, 'a')

      act(() => pressShield(container, at, { x: at.x + 2, y: at.y + 1 }))

      expect(getByText('In frame, Esc to leave')).toBeVisible()
    })

    /** The same tree `renderCanvas` draws, so a rerender keeps the canvas mounted. */
    const tree = (content: PageRecord) => (
      <div style={{ width: 800, height: 600 }}>
        <Profiler id="canvas" onRender={() => {}}>
          <Canvas page={content} reloads={{}} />
        </Profiler>
      </div>
    )

    it('leaves the frame when the page switches', () => {
      const { container, rerender, queryByText } = renderCanvas(playPage())
      act(() => pressShield(container, middleOf(container, 'a')))

      rerender(
        tree(
          page('studio/other', [
            frame('a', { x: 0, y: 0, width: 200, height: 200 }),
          ]),
        ),
      )

      expect(queryByText('In frame, Esc to leave')).toBeNull()
    })

    it('leaves the frame once it stops drawing a live page', () => {
      const { container, rerender, queryByText } = renderCanvas(
        page('studio/play', [
          frame('a', { x: 0, y: 0, width: 200, height: 200 }),
          frame('b', { x: 300, y: 0, width: 200, height: 200 }),
        ]),
      )
      act(() => pressShield(container, middleOf(container, 'a')))

      rerender(
        tree(
          page('studio/play', [
            frame(
              'a',
              { x: 0, y: 0, width: 200, height: 200 },
              { hidden: true },
            ),
            frame('b', { x: 300, y: 0, width: 200, height: 200 }),
          ]),
        ),
      )
      rerender(
        tree(
          page('studio/play', [
            frame('a', { x: 0, y: 0, width: 200, height: 200 }),
            frame('b', { x: 300, y: 0, width: 200, height: 200 }),
          ]),
        ),
      )

      expect(queryByText('In frame, Esc to leave')).toBeNull()
    })
  })

  it('travels back to the fitted view when the controller fits', async () => {
    const { container } = renderCanvas(
      page('studio/refit', [
        frame('wide', { x: 0, y: 0, width: 1344, height: 400 }),
      ]),
    )
    wheel(container, { deltaX: 300, deltaY: 300 })

    canvasView.fit()

    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(64px, 200px) scale(0.5)')
  })

  it('fits the reserved boxes on the page beside its frames', async () => {
    const { container } = renderCanvas(
      page('studio/refit-reserved', [
        frame('half', { x: 0, y: 0, width: 672, height: 400 }),
      ]),
    )
    act(() =>
      receiveClaims(liveStore, [
        {
          frame: 'studio/refit-reserved/next',
          session: 's-1',
          agent: 'claude',
          tag: 'claude · s-1',
          claimedAt: '2026-10-19T10:00:00.000Z',
          expiresAt: '2999-01-01T00:00:00.000Z',
          box: { x: 752, y: 0, width: 592, height: 400 },
          set: 'set-1',
        },
      ]),
    )

    canvasView.fit()

    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(64px, 200px) scale(0.5)')
    act(() => receiveClaims(liveStore, []))
  })

  it('reports its zoom to the controller', () => {
    const { container } = renderCanvas(
      page('studio/report', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    wheel(container, { deltaY: -100, ctrlKey: true })

    expect(canvasView.zoom()).toBeCloseTo(1.2)
  })

  describe('zooming on the wheel', () => {
    const square = (name: string) =>
      page(`studio/${name}`, [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ])

    it.each([100, 300])('steps one notch for a mouse notch of %i', (deltaY) => {
      const { container } = renderCanvas(square(`notch-${deltaY}`))

      wheel(container, { deltaY: -deltaY, ctrlKey: true })

      expect(canvasView.zoom()).toBeCloseTo(1.2)
    })

    it('steps one notch out for a line-mode notch', () => {
      const { container } = renderCanvas(square('line'))

      wheel(container, {
        deltaY: 3,
        deltaMode: WheelEvent.DOM_DELTA_LINE,
        ctrlKey: true,
      })

      expect(canvasView.zoom()).toBeCloseTo(1 / 1.2)
    })

    it('follows the curve for a pinch of small deltas', () => {
      const { container } = renderCanvas(square('curve'))

      wheel(container, { deltaY: -3, ctrlKey: true })

      expect(canvasView.zoom()).toBeCloseTo(2 ** 0.03)
    })
  })

  describe('panning on the wheel', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    const square = (name: string) =>
      page(`studio/${name}`, [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ])

    const reduceMotion = () => {
      const real = window.matchMedia.bind(window)
      vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
        query.includes('prefers-reduced-motion')
          ? ({ matches: true } as MediaQueryList)
          : real(query),
      )
    }

    it('leaves the view in place on the event a notch arrives in', () => {
      const { container } = renderCanvas(square('ease-start'))

      wheel(container, { deltaY: 100 })

      expect(layerOf(container).style.transform).toBe(
        'translate(300px, 200px) scale(1)',
      )
    })

    it('eases a notch to its full distance', async () => {
      const { container } = renderCanvas(square('ease-full'))

      wheel(container, { deltaY: 100 })

      await expect.poll(() => viewOf(container).y).toBeCloseTo(100)
    })

    it('eases a line-mode notch 16 pixels a line', async () => {
      const { container } = renderCanvas(square('ease-line'))

      wheel(container, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE })

      await expect.poll(() => viewOf(container).y).toBeCloseTo(152)
    })

    it('eases a horizontal notch', async () => {
      const { container } = renderCanvas(square('ease-across'))

      wheel(container, { deltaX: 100 })

      await expect.poll(() => viewOf(container).x).toBeCloseTo(200)
    })

    it('pans sideways on Shift with a wheel, sent as a vertical delta', async () => {
      const { container } = renderCanvas(square('ease-shift'))

      wheel(container, { deltaY: 100, shiftKey: true })

      await expect.poll(() => viewOf(container).x).toBeCloseTo(200)
      expect(viewOf(container).y).toBe(200)
    })

    it('pans a trackpad delta in the same event', () => {
      const { container } = renderCanvas(square('ease-trackpad'))

      wheel(container, { deltaX: 30, deltaY: 40 })

      expect(layerOf(container).style.transform).toBe(
        'translate(270px, 160px) scale(1)',
      )
    })

    it('adds a notch arriving mid-ease to the distance left', async () => {
      const { container } = renderCanvas(square('ease-sum'))
      wheel(container, { deltaY: 100 })
      await expect.poll(() => viewOf(container).y).toBeLessThan(200)

      wheel(container, { deltaY: 100 })

      await expect.poll(() => viewOf(container).y).toBeCloseTo(0)
    })

    it('lands a notch in one step under reduced motion', () => {
      reduceMotion()
      const { container } = renderCanvas(square('ease-reduced'))

      wheel(container, { deltaY: 100 })

      expect(layerOf(container).style.transform).toBe(
        'translate(300px, 100px) scale(1)',
      )
    })

    it('stops easing once a fit lands mid-ease', () => {
      const { container } = renderCanvas(square('ease-fit'))
      fakeFrames()
      wheel(container, { deltaY: 100 })
      vi.advanceTimersByTime(PAN_EASE_MS / 3)
      reduceMotion()

      canvasView.fit()
      const fitted = layerOf(container).style.transform
      vi.advanceTimersByTime(PAN_EASE_MS)

      expect(layerOf(container).style.transform).toBe(fitted)
    })

    it('stops easing once the canvas is pressed', () => {
      const { container } = renderCanvas(square('ease-press'))
      fakeFrames()
      wheel(container, { deltaY: 100 })
      vi.advanceTimersByTime(PAN_EASE_MS / 3)

      container
        .querySelector('[data-hit-layer]')
        ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      const pressed = viewOf(container)
      vi.advanceTimersByTime(PAN_EASE_MS)

      expect([pressed.y < 200, viewOf(container)]).toEqual([true, pressed])
    })
  })

  describe('panning with Space held', () => {
    afterEach(() => {
      window.dispatchEvent(
        new KeyboardEvent('keyup', { code: 'Space', key: ' ' }),
      )
    })

    const pressSpace = (target: EventTarget = document.body) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'Space',
          key: ' ',
          bubbles: true,
          cancelable: true,
        }),
      )

    it('pans a primary drag under the Move tool', () => {
      const { container } = renderCanvas(
        page('studio/space', [
          frame('a', { x: 0, y: 0, width: 200, height: 200 }),
        ]),
      )
      const before = layerOf(container).style.transform

      pressSpace()
      drag(container, { x: 400, y: 300 }, { x: 450, y: 340 })

      expect([
        modeStore.getState().spacePan,
        layerOf(container).style.transform !== before,
      ]).toEqual([true, true])
    })

    it('leaves Space to a focused button', () => {
      renderCanvas(page('studio/space', []))
      const button = document.createElement('button')
      document.body.append(button)

      pressSpace(button)

      expect(modeStore.getState().spacePan).toBe(false)
      button.remove()
    })

    it('lets go of the pan when the window loses focus', () => {
      renderCanvas(page('studio/space', []))
      pressSpace()

      window.dispatchEvent(new Event('blur'))

      expect(modeStore.getState().spacePan).toBe(false)
    })
  })

  it('tells an empty page how to add its first frame', () => {
    const { getByRole } = renderCanvas(page('studio/empty', []))

    expect(getByRole('status')).toHaveTextContent('This page has no frames')
  })

  it('yields the empty page notice to a reserved box in Edit', () => {
    const { queryByRole } = renderCanvas(page('studio/empty', []))

    act(() => receiveClaims(liveStore, [reservation('studio/empty/first')]))

    expect(queryByRole('status')).toBeNull()
    act(() => receiveClaims(liveStore, []))
  })

  it("names the Frame tool's key on an empty page while it is live", () => {
    const { getByRole } = renderCanvas(page('studio/empty', []))

    expect(getByRole('status')).toHaveTextContent('Pick the Frame tool F and')
  })

  it("drops the Frame tool's key on an empty page while it is off", () => {
    setCharacterKeys(false)

    const { getByRole } = renderCanvas(page('studio/empty', []))

    expect(getByRole('status')).toHaveTextContent('Pick the Frame tool and')
  })

  describe('a page whose frames are all hidden', () => {
    const hiddenPage = () =>
      page('studio/home', [
        frame(
          'profile',
          { x: 0, y: 0, width: 390, height: 844 },
          { hidden: true },
        ),
        frame(
          'billing',
          { x: 400, y: 0, width: 390, height: 844 },
          { hidden: true },
        ),
      ])

    it('counts the hidden frames and shows them on a press', async () => {
      liveStore.setState({ canWrite: true })
      const sent: unknown[] = []
      const calls = createStructure(async (_path, init) => {
        sent.push(JSON.parse(String(init?.body)))
        return Response.json({ ok: true, data: [] })
      })
      const { getByRole } = renderCanvas(hiddenPage(), () => {}, calls)

      expect(getByRole('status')).toHaveTextContent(
        'Every frame on this page is hidden',
      )
      await userEvent.click(getByRole('button', { name: 'Show 2 frames' }))

      expect(sent).toEqual([
        {
          refs: ['studio/home/profile', 'studio/home/billing'],
          flag: 'hidden',
          on: false,
        },
      ])
    })

    it('offers no Show button to a tab that cannot write', () => {
      const { getByRole, queryByRole } = renderCanvas(hiddenPage())

      expect(getByRole('status')).toHaveTextContent(
        '2 hidden frames stay listed under Layers.',
      )
      expect(queryByRole('button', { name: 'Show 2 frames' })).toBeNull()
    })

    describe('beside an agent reservation', () => {
      afterEach(() => {
        act(() => receiveClaims(liveStore, []))
      })

      it('yields to the reserved box in Edit', () => {
        const { container, queryByRole } = renderCanvas(hiddenPage())

        act(() => receiveClaims(liveStore, [reservation('studio/home/next')]))

        expect(container.querySelector('[data-reserved]')).not.toBeNull()
        expect(queryByRole('status')).toBeNull()
      })

      it('shows in Play, which draws no box', () => {
        modeStore.setState({ mode: 'play' })
        const { getByRole } = renderCanvas(hiddenPage())

        act(() => receiveClaims(liveStore, [reservation('studio/home/next')]))

        expect(getByRole('status')).toHaveTextContent(
          'Every frame on this page is hidden',
        )
      })

      it('returns once the reservation releases', () => {
        const { getByRole } = renderCanvas(hiddenPage())
        act(() => receiveClaims(liveStore, [reservation('studio/home/next')]))

        act(() => receiveClaims(liveStore, []))

        expect(getByRole('status')).toHaveTextContent(
          'Every frame on this page is hidden',
        )
      })

      it.each([
        ['has landed as a listed frame', reservation('studio/home/profile')],
        ['sits on another page', reservation('studio/other/next')],
        [
          'carries no box',
          { ...reservation('studio/home/next'), box: undefined },
        ],
      ])('stays when the reservation %s', (_, claim) => {
        const { getByRole } = renderCanvas(hiddenPage())

        act(() => receiveClaims(liveStore, [claim]))

        expect(getByRole('status')).toHaveTextContent(
          'Every frame on this page is hidden',
        )
      })
    })

    it('agrees the verb with one hidden frame', () => {
      const { getByRole } = renderCanvas(
        page('studio/home', [
          frame(
            'profile',
            { x: 0, y: 0, width: 390, height: 844 },
            { hidden: true },
          ),
        ]),
      )

      expect(getByRole('status')).toHaveTextContent(
        '1 hidden frame stays listed under Layers.',
      )
    })
  })

  it('fits every frame into the viewport on a first visit', () => {
    const { container } = renderCanvas(
      page('studio/fit', [
        frame('wide', { x: 0, y: 0, width: 1344, height: 400 }),
      ]),
    )

    // 800 wide less 64 of padding each side, over 1344, is a scale of 0.5.
    expect(layerOf(container).style.transform).toBe(
      'translate(64px, 200px) scale(0.5)',
    )
  })

  it('fits a foldable with room under its body for the pose buttons and the chip', () => {
    const { container } = renderCanvas(
      page('studio/fold-fit', [
        {
          ...frame('inbox', { x: 0, y: 0, width: 466, height: 678 }),
          showDevice: true,
          device: 'foldable',
          pose: 'closed',
        },
      ]),
    )

    const { y, k } = viewOf(container)

    // 600 tall less 64 of padding and 64 for the buttons and the chip.
    expect(y + 698 * k).toBeCloseTo(472)
  })

  it('fits a phone with room under its body for Rotate and the chip', () => {
    const { container } = renderCanvas(
      page('studio/phone-fit', [
        {
          ...frame('about', { x: 0, y: 0, width: 466, height: 678 }),
          showDevice: true,
          device: 'phone',
        },
      ]),
    )

    const { y, k } = viewOf(container)

    // 600 tall less 64 of padding and 64 for Rotate and the chip.
    expect(y + 694 * k).toBeCloseTo(472)
  })

  it('fits a frame wearing no device to the padding alone, with no room kept under it', () => {
    const { container } = renderCanvas(
      page('studio/bare-fit', [
        frame('about', { x: 0, y: 0, width: 466, height: 678 }),
      ]),
    )

    const { y, k } = viewOf(container)

    expect(y + 678 * k).toBeCloseTo(536)
  })

  it('pans the layer on a wheel without a React commit', async () => {
    let commits = 0
    const { container } = renderCanvas(
      page('studio/pan', [frame('a', { x: 0, y: 0, width: 200, height: 200 })]),
      () => (commits += 1),
    )
    // The first mount commits for a few frames after it renders.
    await expect.poll(() => holdsAcrossFrames(() => commits)).toBe(true)
    const before = commits
    fakeFrames()

    wheel(container, { deltaX: 30, deltaY: 50 })
    vi.advanceTimersByTime(PAN_EASE_MS / 3)

    const { x, y } = viewOf(container)
    expect([x, y > 150 && y < 200, commits]).toEqual([270, true, before])
  })

  describe('on a board message', () => {
    afterEach(() => liveStore.setState({ board: null }))

    function project(name: string, pages: PageRecord[]): ProjectRecord {
      return {
        name,
        path: `/board/${name}`,
        modifiedAt: '2026-10-15T00:00:00.000Z',
        title: null,
        createdAt: null,
        group: null,
        archived: false,
        projectFileError: null,
        transitions: [],
        checksOff: [],
        kits: [],
        pages,
      }
    }

    /** A message as the socket parses it, so no record is shared between two. */
    function boardWith(other: string, x = 0) {
      return structuredClone({
        root: '/board',
        projects: [
          project(other, []),
          project('studio', [
            page('studio/home', [
              frame('a', { x, y: 0, width: 200, height: 200 }),
            ]),
          ]),
        ],
      })
    }

    /** Renders the canvas on every message, as the shell above the board screen does. */
    function OpenPage({ onCommit }: { onCommit: () => void }) {
      const projects = useLive((state) => state.board?.projects)
      const open = projects?.find((each) => each.name === 'studio')?.pages[0]
      const reloads = useLive((state) => state.reloads)
      const kept = useLive((state) => state.kept)
      const findings = useLive((state) => state.findings)
      const claims = useLive((state) => state.claims)
      if (!open) return null
      return (
        <div style={{ width: 800, height: 600 }}>
          <Profiler id="canvas" onRender={onCommit}>
            <Canvas
              page={open}
              reloads={reloads}
              kept={kept}
              findings={findings}
              claims={claims}
            />
          </Profiler>
        </div>
      )
    }

    it('renders no frame again when another project changed', async () => {
      let commits = 0
      receiveBoard(liveStore, boardWith('atlas'))
      render(<OpenPage onCommit={() => (commits += 1)} />)
      await expect.poll(() => holdsAcrossFrames(() => commits)).toBe(true)
      const before = commits
      // A frame calls this hook once a render, and nothing else on a canvas does.
      vi.mocked(useWaitingOnFirstLoad).mockClear()

      act(() => receiveBoard(liveStore, boardWith('borealis')))

      expect({
        canvas: commits > before,
        frames: vi.mocked(useWaitingOnFirstLoad).mock.calls.length,
      }).toEqual({ canvas: true, frames: 0 })
    })

    it('draws a frame of the open page at the box the message carries', () => {
      receiveBoard(liveStore, boardWith('atlas'))
      const { container } = render(<OpenPage onCommit={() => {}} />)

      act(() => receiveBoard(liveStore, boardWith('atlas', 40)))

      expect(
        container.querySelector<HTMLElement>('[data-frame="studio/home/a"]')
          ?.style.left,
      ).toBe('40px')
    })
  })

  it('pans the layer on a primary drag under the Hand tool', () => {
    modeStore.setState({ tool: 'hand' })
    const { container } = renderCanvas(
      page('studio/hand', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    drag(container, { x: 400, y: 300 }, { x: 430, y: 350 })

    expect(layerOf(container).style.transform).toBe(
      'translate(330px, 250px) scale(1)',
    )
  })

  it('pans the layer on a middle-button drag under the Move tool', () => {
    const { container } = renderCanvas(
      page('studio/middle', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    drag(container, { x: 400, y: 300 }, { x: 430, y: 350 }, { button: 1 })

    expect(layerOf(container).style.transform).toBe(
      'translate(330px, 250px) scale(1)',
    )
  })

  it('leaves the view in place on a primary drag over empty canvas in Move', () => {
    const { container } = renderCanvas(
      page('studio/marquee', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    drag(container, { x: 780, y: 580 }, { x: 700, y: 500 })

    expect(layerOf(container).style.transform).toBe(
      'translate(300px, 200px) scale(1)',
    )
  })

  it('zooms the layer on a wheel with ctrlKey, as a pinch sends it', () => {
    const { container } = renderCanvas(
      page('studio/pinch', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    wheel(container, { deltaY: -100, ctrlKey: true })

    expect(layerOf(container).style.transform).toMatch(/scale\(1\.2\)$/)
  })

  it('keeps live pages near the view and placeholders far from it', () => {
    const { container } = renderCanvas(
      page('studio/cull', [
        frame('near', { x: 0, y: 0, width: 400, height: 400 }),
        frame(
          'far',
          { x: 20000, y: 0, width: 400, height: 400 },
          { placed: true },
        ),
      ]),
    )
    // The two frames fit only far zoomed out, so pinch in on the near one.
    const near = container
      .querySelector('[data-frame="studio/home/near"]')
      ?.getBoundingClientRect()
    pinch(container, -1000, {
      clientX: (near?.x ?? 0) + (near?.width ?? 0) / 2,
      clientY: (near?.y ?? 0) + (near?.height ?? 0) / 2,
    })

    return expect
      .poll(() => ({
        near: Boolean(
          container.querySelector('[data-frame="studio/home/near"] iframe'),
        ),
        far: Boolean(
          container.querySelector('[data-frame="studio/home/far"] iframe'),
        ),
      }))
      .toEqual({ near: true, far: false })
  })

  describe('making frames live', () => {
    // Eight in a row, so the outer two fall outside the first batch of six.
    const row = () =>
      page(
        'studio/row',
        ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name, at) =>
          frame(name, { x: at * 300, y: 0, width: 200, height: 200 }),
        ),
      )

    const liveNames = (container: HTMLElement) =>
      [...container.querySelectorAll('[data-frame]')]
        .filter((element) => element.querySelector('iframe'))
        .map((element) => element.getAttribute('data-frame')?.split('/').pop())

    it('draws only empty boxes in the commit that settles the view', () => {
      fakeFrames()
      const { container } = renderCanvas(row())

      expect(container.querySelectorAll('[data-placeholder]')).toHaveLength(8)
      expect(liveNames(container)).toEqual([])
      expect(layerOf(container).hasAttribute('data-staging')).toBe(true)
    })

    it('makes the frames nearest the view center live first', () => {
      fakeFrames()
      const { container } = renderCanvas(row())

      act(() => vi.advanceTimersToNextFrame())

      expect(liveNames(container)).toEqual(['b', 'c', 'd', 'e', 'f', 'g'])
      expect(layerOf(container).hasAttribute('data-staging')).toBe(true)
    })

    it('keeps every iframe through a page rename', () => {
      fakeFrames()
      const { container, rerender } = renderCanvas(row())
      act(() => vi.advanceTimersToNextFrame())
      act(() => vi.advanceTimersToNextFrame())
      const before = container.querySelector(
        '[data-frame="studio/home/d"] iframe',
      )

      // A rename records the alias the frame keys read while the canvas stays mounted.
      act(() =>
        liveStore.setState({ aliases: { 'studio/lobby': 'studio/home' } }),
      )
      const renamed = row()
      rerender(
        <div style={{ width: 800, height: 600 }}>
          <Profiler id="canvas" onRender={() => {}}>
            <Canvas
              page={{
                ...renamed,
                frames: renamed.frames.map((each) => ({
                  ...each,
                  ref: each.ref.replace('studio/home/', 'studio/lobby/'),
                  page: 'lobby',
                })),
              }}
              reloads={{}}
            />
          </Profiler>
        </div>,
      )

      expect(before).not.toBeNull()
      expect(
        container.querySelector('[data-frame="studio/lobby/d"] iframe'),
      ).toBe(before)
      expect(container.querySelectorAll('[data-frame] iframe')).toHaveLength(8)
    })

    it('stops staging once every culled frame is live', () => {
      fakeFrames()
      const { container } = renderCanvas(row())

      act(() => vi.advanceTimersToNextFrame())
      act(() => vi.advanceTimersToNextFrame())

      expect(liveNames(container)).toEqual([
        'a',
        'b',
        'c',
        'd',
        'e',
        'f',
        'g',
        'h',
      ])
      expect(layerOf(container).hasAttribute('data-staging')).toBe(false)
    })

    it('calls onLive once the last batch is live, and not before', () => {
      fakeFrames()
      const onLive = vi.fn()
      render(
        <div style={{ width: 800, height: 600 }}>
          <Canvas page={row()} reloads={{}} onLive={onLive} />
        </div>,
      )

      act(() => vi.advanceTimersToNextFrame())
      const afterFirstBatch = onLive.mock.calls.length
      act(() => vi.advanceTimersToNextFrame())

      expect(afterFirstBatch).toBe(0)
      expect(onLive).toHaveBeenCalledTimes(1)
    })

    it('does not call onLive again when a later frame stages', () => {
      fakeFrames()
      const onLive = vi.fn()
      const first = row()
      const { rerender } = render(
        <div style={{ width: 800, height: 600 }}>
          <Canvas page={first} reloads={{}} onLive={onLive} />
        </div>,
      )
      act(() => vi.advanceTimersToNextFrame())
      act(() => vi.advanceTimersToNextFrame())

      rerender(
        <div style={{ width: 800, height: 600 }}>
          <Canvas
            page={{
              ...first,
              frames: [
                ...first.frames,
                frame('i', { x: 1050, y: 300, width: 200, height: 200 }),
              ],
            }}
            reloads={{}}
            onLive={onLive}
          />
        </div>,
      )
      const restaged = layerOf(document.body).hasAttribute('data-staging')
      act(() => vi.advanceTimersToNextFrame())

      expect(restaged).toBe(true)
      expect(onLive).toHaveBeenCalledTimes(1)
    })
  })

  describe('the cursor over a corner mark', () => {
    const selectedFrame = () => {
      liveStore.setState({ canWrite: true })
      select(selectionStore, 'studio/home', ['studio/home/hero'])
      const { container } = renderCanvas(
        page('studio/home', [
          frame('hero', { x: 0, y: 0, width: 200, height: 200 }),
        ]),
      )
      const part = (selector: string) => {
        const found = container.querySelector<HTMLElement>(selector)
        if (!found) throw new Error(`no ${selector}`)
        return found
      }
      const viewport = part('[data-canvas]')
      const { left, top, width, height } =
        part('[data-handle="se"]').getBoundingClientRect()
      part('[data-hit-layer]').dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: left + width / 2,
          clientY: top + height / 2,
        }),
      )
      return viewport
    }

    it('shows on the canvas while the pointer is over the mark', () => {
      const viewport = selectedFrame()

      expect(getComputedStyle(viewport).cursor).toBe('nwse-resize')
    })

    it('clears when the pointer leaves the canvas', () => {
      const viewport = selectedFrame()

      viewport.dispatchEvent(new PointerEvent('pointerleave'))

      expect(viewport.style.cursor).toBe('')
    })

    it('hands back to a tool armed with the pointer still over the mark', () => {
      const viewport = selectedFrame()

      act(() => modeStore.setState({ tool: 'frame' }))

      expect(getComputedStyle(viewport).cursor).toBe('crosshair')
    })

    it('hands back to held Space with the pointer still over the mark', () => {
      const viewport = selectedFrame()

      act(() => modeStore.setState({ spacePan: true }))

      expect(getComputedStyle(viewport).cursor).toBe('grab')
    })

    it('clears as Play lifts the hit layer', () => {
      const viewport = selectedFrame()

      act(() => modeStore.setState({ mode: 'play' }))

      expect(viewport.style.cursor).toBe('')
    })
  })

  describe('a section', () => {
    const onboarding = {
      name: 'onboarding',
      box: { x: -40, y: -40, width: 600, height: 400 },
      order: 0,
      tone: null,
      frames: ['hero'],
    }
    const withSection = () =>
      page(
        'studio/home',
        [frame('hero', { x: 0, y: 0, width: 200, height: 200 })],
        { sections: [onboarding] },
      )

    afterEach(() => {
      clear(selectionStore)
    })

    it('draws its box ahead of the frames, carrying its name', () => {
      const { container } = renderCanvas(withSection())
      const layer = layerOf(container)
      const box = layer.querySelector('[data-section="onboarding"]')

      expect([
        box?.textContent,
        box?.compareDocumentPosition(
          layer.querySelector('[data-frame="studio/home/hero"]') as Node,
        ),
      ]).toEqual(['onboarding', Node.DOCUMENT_POSITION_FOLLOWING])
    })

    it('draws resize corners once it is selected', () => {
      selectSection(selectionStore, 'studio/home', 'onboarding')

      const { container } = renderCanvas(withSection())

      expect(container.querySelectorAll('[data-section-corner]')).toHaveLength(
        4,
      )
    })

    it('draws no corners while another page holds the selection', () => {
      selectSection(selectionStore, 'studio/about', 'onboarding')

      const { container } = renderCanvas(withSection())

      expect(container.querySelector('[data-section-corner]')).toBeNull()
    })

    it('draws no ribbon and leaves its frames undimmed with no tone', () => {
      const { container } = renderCanvas(withSection())
      const layer = layerOf(container)

      expect([
        layer.querySelector('[data-section-tone]'),
        layer.querySelector('[data-muted]'),
      ]).toEqual([null, null])
    })

    it.each([
      ['picked', 'Picked', 'var(--primary-fill)'],
      ['current', 'Current', null],
      ['muted', 'Muted', null],
    ] as const)(
      'draws a %s ribbon carrying the tone then the name, in place of the label',
      (tone, word, fill) => {
        const { container } = renderCanvas(
          page(
            'studio/home',
            [frame('hero', { x: 0, y: 0, width: 200, height: 200 })],
            { sections: [{ ...onboarding, tone }] },
          ),
        )
        const box = layerOf(container).querySelector(
          '[data-section="onboarding"]',
        )
        const ribbon = box?.querySelector<HTMLElement>(
          `[data-section-tone="${tone}"]`,
        )

        expect([
          ribbon?.textContent,
          box?.querySelectorAll('[data-section-label]').length,
          ribbon?.dataset.sectionLabel,
        ]).toEqual([`${word}onboarding`, 1, 'onboarding'])
        if (fill) {
          const probe = document.createElement('div')
          probe.style.background = fill
          container.append(probe)
          expect(getComputedStyle(ribbon as Element).backgroundColor).toBe(
            getComputedStyle(probe).backgroundColor,
          )
        }
      },
    )

    it.each(['picked', null] as const)(
      'folds a frame label into the strip once it would cross the edge, with tone %s',
      async (tone) => {
        const { container } = renderCanvas(
          page(
            'studio/fold',
            [frame('hero', { x: 0, y: 0, width: 200, height: 200 })],
            {
              sections: [
                {
                  ...onboarding,
                  tone,
                  box: { x: -40, y: -200, width: 280, height: 440 },
                },
              ],
            },
          ),
        )
        const layer = layerOf(container)
        const folded = () => [
          layer.querySelector<HTMLElement>('[data-frame]')?.dataset.labelFolded,
          layer.querySelector('[data-ribbon-fold]')?.textContent,
        ]

        canvasView.zoomTo(0.05)
        await expect.poll(folded).toEqual(['alone', 'hero'])
        canvasView.zoomTo(1)
        await expect.poll(folded).toEqual([undefined, undefined])
      },
    )

    it('shows a hovered label clear below the strip that folded its row', async () => {
      const { container } = renderCanvas(
        page(
          'studio/fold',
          [
            frame('hero', { x: 0, y: 0, width: 1280, height: 800 }),
            frame('menu', { x: 1400, y: 0, width: 1280, height: 800 }),
          ],
          {
            sections: [
              {
                ...onboarding,
                box: { x: -40, y: -200, width: 2760, height: 1040 },
                frames: ['hero', 'menu'],
              },
            ],
          },
        ),
      )
      const layer = layerOf(container)
      const hero = layer.querySelector<HTMLElement>(
        '[data-frame="studio/home/hero"]',
      )
      canvasView.zoomTo(0.06)
      await expect.poll(() => hero?.dataset.labelFolded).toBe('shared')

      markHovered(layer, 'studio/home/hero')

      const strip = layer.querySelector('[data-section-label]') as Element
      const rowTop = () => strip.getBoundingClientRect().bottom
      const label = hero?.querySelector('[title="hero"]') as Element
      const open = hero?.querySelector('[aria-label="Open hero alone"]')
        ?.parentElement as Element
      expect(label.getBoundingClientRect().height).toBeGreaterThan(0)
      await expect
        .poll(
          () => [
            label.getBoundingClientRect().top - rowTop() > -0.5,
            open.getBoundingClientRect().top - rowTop() > -0.5,
          ],
          { timeout: 1000 },
        )
        .toEqual([true, true])
    })

    describe('with its strip over a frame above', () => {
      const above = frame('above', { x: 0, y: -600, width: 800, height: 580 })
      const flow = {
        ...onboarding,
        box: { x: 0, y: 0, width: 800, height: 400 },
        frames: [],
      }

      function overlapped() {
        const { container } = renderCanvas(
          page('studio/strip-over', [above], { sections: [flow] }),
        )
        const drawn = layerOf(container)
          .querySelector(`[data-frame="${above.ref}"]`)
          ?.getBoundingClientRect() as DOMRect
        const hit = container.querySelector('[data-hit-layer]') as Element
        const hoverAt = (clientX: number, clientY: number) => {
          hit.dispatchEvent(
            new PointerEvent('pointermove', {
              bubbles: true,
              clientX,
              clientY,
            }),
          )
          return layerOf(container)
            .querySelector(`[data-frame="${above.ref}"]`)
            ?.hasAttribute('data-label-hover')
        }
        return { drawn, hoverAt }
      }

      it('marks the frame only off the strip, as a press there would', () => {
        const { drawn, hoverAt } = overlapped()
        const x = drawn.left + 100

        expect([
          hoverAt(x, drawn.bottom - 40),
          hoverAt(x, drawn.bottom - 2),
        ]).toEqual([true, false])
      })

      it('marks it in Play, where a click there enters it', () => {
        modeStore.setState({ mode: 'play' })
        const { container } = renderCanvas(
          page('studio/strip-over', [above], { sections: [flow] }),
        )
        const drawn = container
          .querySelector(`[data-frame="${above.ref}"]`)
          ?.getBoundingClientRect() as DOMRect

        container.querySelector('[data-play-shield]')?.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            clientX: drawn.left + 100,
            clientY: drawn.bottom - 2,
          }),
        )

        expect(
          container
            .querySelector(`[data-frame="${above.ref}"]`)
            ?.hasAttribute('data-label-hover'),
        ).toBe(true)
      })
    })

    it('dims the frames a muted section holds, keeping their labels', () => {
      const { container } = renderCanvas(
        page(
          'studio/home',
          [
            frame('hero', { x: 0, y: 0, width: 200, height: 200 }),
            frame('away', { x: 2000, y: 0, width: 200, height: 200 }),
          ],
          { sections: [{ ...onboarding, tone: 'muted' }] },
        ),
      )
      const layer = layerOf(container)
      const body = (ref: string) =>
        layer.querySelector(`[data-frame="${ref}"] > [data-placeholder]`)
      const label = layer.querySelector('[data-frame="studio/home/hero"] > div')

      expect([
        getComputedStyle(body('studio/home/hero') as Element).opacity,
        getComputedStyle(body('studio/home/away') as Element).opacity,
        getComputedStyle(label as Element).opacity,
      ]).toEqual(['0.45', '1', '1'])
    })
  })

  it('leaves a hidden frame undrawn', () => {
    const { container } = renderCanvas(
      page('studio/hidden', [
        frame('shown', { x: 0, y: 0, width: 200, height: 200 }),
        frame(
          'gone',
          { x: 300, y: 0, width: 200, height: 200 },
          { hidden: true },
        ),
      ]),
    )

    expect(
      container.querySelector('[data-frame="studio/home/gone"]'),
    ).toBeNull()
  })

  it('shows a layout error in place of the frames', () => {
    const { container, getByRole } = renderCanvas(
      page(
        'studio/broken',
        [frame('a', { x: 0, y: 0, width: 200, height: 200 })],
        {
          layoutError: {
            path: '/board/studio/broken/layout.json',
            message: 'Unexpected token',
          },
        },
      ),
    )

    expect(getByRole('alert')).toHaveTextContent('Unexpected token')
    expect(container.querySelector('[data-frame]')).toBeNull()
  })

  it('brings a focused frame into view and reports it', () => {
    let focused = 0
    const { container } = render(
      <div style={{ width: 800, height: 600 }}>
        <Canvas
          page={page('studio/focus', [
            frame('a', { x: 0, y: 0, width: 200, height: 200 }),
            frame('b', { x: 5000, y: 0, width: 200, height: 200 }),
          ])}
          reloads={{}}
          focus="studio/home/b"
          onFocused={() => (focused += 1)}
        />
      </div>,
    )

    expect(focused).toBe(1)
    // Fitting b alone: centered at full size, 300 in from the left, 200 down.
    return expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(-4700px, 200px) scale(1)')
  })

  it('waits for a focused frame that has not reached the page yet', () => {
    let focused = 0
    const { rerender } = render(
      <Canvas
        page={page('studio/later', [
          frame('a', { x: 0, y: 0, width: 200, height: 200 }),
        ])}
        reloads={{}}
        focus="studio/home/new"
        onFocused={() => (focused += 1)}
      />,
    )
    expect(focused).toBe(0)

    rerender(
      <Canvas
        page={page('studio/later', [
          frame('a', { x: 0, y: 0, width: 200, height: 200 }),
          frame('new', { x: 400, y: 0, width: 200, height: 200 }),
        ])}
        reloads={{}}
        focus="studio/home/new"
        onFocused={() => (focused += 1)}
      />,
    )

    expect(focused).toBe(1)
  })

  it('keeps a page view after leaving the page and coming back', () => {
    const content = page('studio/memory', [
      frame('a', { x: 0, y: 0, width: 200, height: 200 }),
    ])
    const first = renderCanvas(content)
    wheel(first.container, { deltaX: 40, deltaY: 0 })
    const moved = layerOf(first.container).style.transform
    first.unmount()

    const second = renderCanvas(content)

    return expect
      .poll(() => layerOf(second.container).style.transform)
      .toBe(moved)
  })

  it('centers a box at the current zoom when the controller centers on it', async () => {
    const { container } = renderCanvas(
      page('studio/center', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    canvasView.zoomTo(0.5)

    canvasView.centerOn({ x: 5000, y: 0, width: 200, height: 200 })

    // 400 less 5100 at half scale across, 300 less 100 at half scale down.
    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(-2150px, 250px) scale(0.5)')
  })

  it('reveals a box lying off screen at the current zoom', async () => {
    const { container } = renderCanvas(
      page('studio/reveal', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    canvasView.zoomTo(0.5)

    canvasView.reveal({ x: 5000, y: 0, width: 200, height: 200 })

    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(-2150px, 250px) scale(0.5)')
  })

  it('leaves the view on a box it already shows', () => {
    renderCanvas(
      page('studio/reveal-shown', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    let handMoves = 0
    const stop = canvasView.onHandMove(() => (handMoves += 1))

    canvasView.reveal({ x: 0, y: 0, width: 200, height: 200 })
    stop()

    expect(handMoves).toBe(0)
  })

  it('fits a box larger than the viewport rather than centering it', async () => {
    const { container } = renderCanvas(
      page('studio/center-big', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )

    canvasView.centerOn({ x: 0, y: 0, width: 1344, height: 400 })

    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(64px, 200px) scale(0.5)')
  })
})

describe('the first frame on an empty page', () => {
  const wide = frame('wide', { x: 0, y: 0, width: 1344, height: 400 })
  // 800 wide less 64 of padding each side, over 1344, is a scale of 0.5.
  const fitted = 'translate(64px, 200px) scale(0.5)'

  function sized(content: PageRecord) {
    return (
      <div style={{ width: 800, height: 600 }}>
        <Canvas page={content} reloads={{}} />
      </div>
    )
  }

  it('fits the first frame when it arrives', async () => {
    const { container, rerender } = render(sized(page('studio/first', [])))

    rerender(sized(page('studio/first', [wide])))

    await expect.poll(() => layerOf(container).style.transform).toBe(fitted)
  })

  it('leaves the view in place for a first frame already wholly in view', async () => {
    const { container, rerender } = render(
      sized(page('studio/first-in-view', [])),
    )

    rerender(
      sized(
        page('studio/first-in-view', [
          frame('small', { x: 100, y: 100, width: 200, height: 200 }),
        ]),
      ),
    )

    await expect
      .poll(() => holdsAcrossFrames(() => viewOf(container).x))
      .toBe(true)
    expect(layerOf(container).style.transform).toBe(
      'translate(64px, 64px) scale(1)',
    )
  })

  it('fits the first frame after a press, as the guide card sends one', async () => {
    const { container, rerender } = render(
      sized(page('studio/first-press', [])),
    )
    container
      .querySelector('[data-hit-layer]')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))

    rerender(sized(page('studio/first-press', [wide])))

    await expect.poll(() => layerOf(container).style.transform).toBe(fitted)
  })

  it('fits the first frame on a return to a page drawn on while away', () => {
    render(sized(page('studio/first-away', []))).unmount()

    const { container } = render(sized(page('studio/first-away', [wide])))

    expect(layerOf(container).style.transform).toBe(fitted)
  })

  it('fits frames shown on a page whose frames were all hidden', async () => {
    const hidden = { ...wide, hidden: true }
    const { container, rerender } = render(
      sized(page('studio/first-shown', [hidden])),
    )

    rerender(sized(page('studio/first-shown', [wide])))

    await expect.poll(() => layerOf(container).style.transform).toBe(fitted)
  })

  it('keeps a view panned on the empty page when the first frame arrives', async () => {
    const { container, rerender } = render(
      sized(page('studio/first-panned', [])),
    )
    wheel(container, { deltaX: 30, deltaY: 40 })

    rerender(sized(page('studio/first-panned', [wide])))

    await expect
      .poll(() => holdsAcrossFrames(() => viewOf(container).x))
      .toBe(true)
    expect(layerOf(container).style.transform).toBe(
      'translate(34px, 24px) scale(1)',
    )
  })

  it('keeps the view of a return to a page panned while empty', () => {
    const first = render(sized(page('studio/first-panned-away', [])))
    wheel(first.container, { deltaX: 30, deltaY: 40 })
    first.unmount()

    const { container } = render(
      sized(page('studio/first-panned-away', [wide])),
    )

    expect(layerOf(container).style.transform).toBe(
      'translate(34px, 24px) scale(1)',
    )
  })

  it('leaves the view in place for a second frame', async () => {
    const { container, rerender } = render(
      sized(page('studio/first-second', [])),
    )
    rerender(sized(page('studio/first-second', [wide])))
    await expect.poll(() => layerOf(container).style.transform).toBe(fitted)

    rerender(
      sized(
        page('studio/first-second', [
          wide,
          frame('far', { x: 5000, y: 0, width: 200, height: 200 }),
        ]),
      ),
    )

    await expect
      .poll(() => holdsAcrossFrames(() => viewOf(container).x))
      .toBe(true)
    expect(layerOf(container).style.transform).toBe(fitted)
  })
})

describe('double-clicking on the canvas', () => {
  const HERO = frame('hero', { x: 0, y: 0, width: 400, height: 300 })
  const unregisters: (() => void)[] = []

  function renderWithRename(canWrite = true) {
    liveStore.setState({ canWrite })
    unregisters.push(
      registerActions(
        structureActions({
          page: () => 'studio/home',
          frames: () => [HERO],
          selection: selectionStore,
          mode: modeStore,
          live: liveStore,
          clipboard: createClipboardStore(),
          calls: createStructure(async () => Response.json({ ok: true })),
        }),
      ),
    )
    const { container } = renderCanvas(page('studio/home', [HERO]))
    const drawn = container
      .querySelector(`[data-frame="${HERO.ref}"]`)
      ?.getBoundingClientRect()
    const hit = container.querySelector<HTMLElement>('[data-hit-layer]')
    if (!drawn || !hit) throw new Error('no drawn frame')
    return { drawn, hit }
  }

  /** Two presses and releases, then the dblclick, as a mouse sends them to `d3-drag`. */
  function doubleClick(hit: HTMLElement, clientX: number, clientY: number) {
    const event = (type: string, detail: number) =>
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX,
        clientY,
        detail,
      })
    act(() => {
      for (const detail of [1, 2]) {
        hit.dispatchEvent(event('mousedown', detail))
        window.dispatchEvent(event('mouseup', detail))
        hit.dispatchEvent(event('click', detail))
      }
      hit.dispatchEvent(event('dblclick', 2))
    })
  }

  afterEach(() => {
    while (unregisters.length > 0) unregisters.pop()?.()
    stopFrameRename()
    clear(selectionStore)
    liveStore.setState({ canWrite: false })
  })

  it("opens the rename on the frame's own label", async () => {
    const { drawn, hit } = renderWithRename()

    doubleClick(hit, drawn.left + 8, drawn.top - 8)

    expect(renamingFrame()).toEqual({ ref: HERO.ref, surface: 'canvas' })
  })

  it('opens no rename inside the frame', async () => {
    const { drawn, hit } = renderWithRename()

    doubleClick(hit, drawn.left + 40, drawn.top + 40)

    expect(renamingFrame().ref).toBeNull()
  })

  it('opens no rename in a tab that cannot write', async () => {
    const { drawn, hit } = renderWithRename(false)

    doubleClick(hit, drawn.left + 8, drawn.top - 8)

    expect(renamingFrame().ref).toBeNull()
  })
})

describe('Canvas on a previewed frame', () => {
  const WIDE = frame('wide', { x: 0, y: 0, width: 400, height: 300 })

  afterEach(() => {
    act(() => {
      endPreview([WIDE.ref])
      closeNote()
      modeStore.setState({ mode: 'edit', tool: 'move' })
    })
  })

  it('adds a section at the clicked size under the Section tool, then returns to Move', async () => {
    const sent: unknown[][] = []
    const calls = {
      ...createStructure(),
      addSection: async (...args: unknown[]) => {
        sent.push(args)
        return {
          name: 'section',
          box: { x: 0, y: 0, width: 800, height: 600 },
          order: 0,
          tone: null,
          frames: [],
        }
      },
    } as ReturnType<typeof createStructure>
    const { container } = renderCanvas(
      page('studio/home', [
        frame('hero', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
      undefined,
      calls,
    )
    act(() => modeStore.setState({ tool: 'section' }))
    const hit = container.querySelector<HTMLElement>('[data-hit-layer]')
    if (!hit) throw new Error('no hit layer')

    await userEvent.click(hit)

    expect([sent.length, modeStore.getState().tool]).toEqual([1, 'move'])
  })

  it('pins a note through the width the frame is previewed at', async () => {
    const { container } = renderCanvas(page('studio/home', [WIDE]))
    act(() => setPreview([WIDE.ref], 1200))
    act(() => modeStore.setState({ tool: 'note' }))
    const drawn = container
      .querySelector(`[data-frame="${WIDE.ref}"]`)
      ?.getBoundingClientRect()
    if (!drawn) throw new Error('no drawn frame')
    const hit = container.querySelector<HTMLElement>('[data-hit-layer]')
    if (!hit) throw new Error('no hit layer')

    await userEvent.pointer({
      target: hit,
      keys: '[MouseLeft]',
      coords: {
        clientX: drawn.left + drawn.width * 0.9,
        clientY: drawn.top + drawn.height / 2,
      },
    })

    const open = notesUi.getState().open
    expect(open?.kind === 'new' ? open.pick.frame.ref : null).toBe(WIDE.ref)
  })
})

describe('onHandMove', () => {
  const stops: (() => void)[] = []
  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
  })

  function countHandMoves() {
    const moves = { count: 0 }
    stops.push(canvasView.onHandMove(() => (moves.count += 1)))
    return moves
  }

  it('hears nothing of a travel the controller makes', async () => {
    const { container } = renderCanvas(
      page('studio/quiet', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    const moves = countHandMoves()

    canvasView.centerOn({ x: 5000, y: 0, width: 200, height: 200 })

    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(-4700px, 200px) scale(1)')
    expect(moves.count).toBe(0)
  })

  it('hears nothing of a travel to a focused frame', async () => {
    const moves = countHandMoves()

    const { container } = render(
      <div style={{ width: 800, height: 600 }}>
        <Canvas
          page={page('studio/quiet-focus', [
            frame('a', { x: 0, y: 0, width: 200, height: 200 }),
            frame('b', { x: 5000, y: 0, width: 200, height: 200 }),
          ])}
          reloads={{}}
          focus="studio/home/b"
        />
      </div>,
    )

    await expect
      .poll(() => layerOf(container).style.transform)
      .toBe('translate(-4700px, 200px) scale(1)')
    expect(moves.count).toBe(0)
  })

  it('hears a wheel pan', async () => {
    const { container } = renderCanvas(
      page('studio/hand-wheel', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    const moves = countHandMoves()

    wheel(container, { deltaX: 0, deltaY: 50 })

    await expect.poll(() => moves.count).toBeGreaterThan(0)
  })

  it('hears a pan from the arrow keys', () => {
    renderCanvas(
      page('studio/hand-keys', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    const moves = countHandMoves()

    canvasView.panBy(40, 0)

    expect(moves.count).toBeGreaterThan(0)
  })

  it('hears no pan the chrome makes to hold the frames still', () => {
    const { container } = renderCanvas(
      page('studio/hand-hold', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    const layer = container.querySelector<HTMLElement>('[data-layer]')
    const before = layer?.style.transform
    const moves = countHandMoves()

    canvasView.panBy(40, 0, { hand: false })

    expect(layer?.style.transform).not.toBe(before)
    expect(moves.count).toBe(0)
  })

  it('hears a press on the canvas', () => {
    const { container } = renderCanvas(
      page('studio/hand-press', [
        frame('a', { x: 0, y: 0, width: 200, height: 200 }),
      ]),
    )
    const moves = countHandMoves()

    container
      .querySelector('[data-hit-layer]')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))

    expect(moves.count).toBe(1)
  })
})
