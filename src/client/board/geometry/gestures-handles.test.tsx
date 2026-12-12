import '../../styles.css'

import { act } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { clear, selectElement, selectionStore } from '../selection'
import { LEFT, PAGE, setup } from './gestures-harness'
import { ROTATE_CURSOR } from './hit'

/** The handle gestures on one selected shape: the flip past its opposite side, the turn, and the edge's double-click. */
describe('attachGestures on a selected shape’s handles', () => {
  let detach = () => {}
  /** An element inside LEFT, outlined at this canvas box. */
  const ELEMENT_BOX = { x: 150, y: 150, width: 100, height: 50 }
  const ELEMENT = { frame: LEFT.ref, index: 5, hash: 'a'.repeat(64) }

  afterEach(() => {
    detach()
    clear(selectionStore)
  })

  it('turns an element a turn already rotated, which draws no resize marks', () => {
    const canvas = setup(undefined, {
      elementBox: ELEMENT_BOX,
      shape: 'free',
      resizeRead: null,
    })
    detach = canvas.detach
    act(() => selectElement(selectionStore, PAGE, ELEMENT))

    canvas.pointer.drag([260, 210], [165, 235])

    expect(canvas.rotates[0]?.commits).toHaveLength(1)
    expect(canvas.resizes).toEqual([])
  })

  function setupWithShape(shape: 'free' | 'held' = 'free') {
    const canvas = setup(undefined, { elementBox: ELEMENT_BOX, shape })
    detach = canvas.detach
    act(() => selectElement(selectionStore, PAGE, ELEMENT))
    return canvas
  }

  it('flips a corner dragged past the opposite one, sizing to the distance past it', () => {
    const canvas = setupWithShape()

    canvas.pointer.drag([250, 200], [90, 120])

    expect(canvas.resizes[0]?.commits).toEqual([
      { width: 60, height: 30, crossed: { x: true, y: true } },
    ])
  })

  it('ends unflipped on a drag that crosses back before release', () => {
    const canvas = setupWithShape()

    canvas.pointer.down(250, 200)
    canvas.pointer.move(90, 120)
    canvas.pointer.move(290, 230)
    canvas.pointer.up(290, 230)

    expect(canvas.resizes[0]?.commits).toEqual([
      { width: 140, height: 80, crossed: { x: false, y: false } },
    ])
  })

  describe('turned from outside a corner', () => {
    it('shows the turn cursor 8 to 20 px past a corner', () => {
      const canvas = setupWithShape()

      expect([
        canvas.cursorOver(260, 210),
        canvas.cursorOver(140, 140),
        canvas.cursorOver(275, 225),
      ]).toEqual([ROTATE_CURSOR, ROTATE_CURSOR, null])
    })

    it('turns it about its center by the arc the pointer sweeps, written once on release', () => {
      const canvas = setupWithShape()

      canvas.pointer.down(260, 210)
      canvas.pointer.move(250, 230)
      canvas.pointer.move(165, 235)

      expect(canvas.rotates).toMatchObject([{ page: PAGE, key: ELEMENT }])
      expect(canvas.rotates[0]?.previews).toHaveLength(2)
      expect(canvas.rotates[0]?.commits).toEqual([])
      canvas.pointer.up(165, 235)

      const [commit] = canvas.rotates[0]?.commits ?? []
      // From 30 degrees below the right to 120, about the center at 200, 175.
      expect(commit?.delta).toBeCloseTo(90, 0)
      expect(commit?.snap).toBe(false)
      expect(canvas.resizes).toEqual([])
      expect(canvas.moves).toEqual([])
    })

    it('snaps to 15 degree steps while Shift is held', () => {
      const canvas = setupWithShape()

      canvas.pointer.drag([260, 210], [165, 235], { shiftKey: true })

      expect(canvas.rotates[0]?.commits).toMatchObject([{ snap: true }])
    })

    it('writes nothing on a press that never moves, keeping the selection', () => {
      const canvas = setupWithShape()

      canvas.pointer.click(260, 210)

      expect(canvas.rotates).toEqual([])
      expect(selectionStore.getState().element).toEqual(ELEMENT)
    })

    it('puts the turn back on Esc and writes nothing on release', () => {
      const canvas = setupWithShape()

      canvas.pointer.down(260, 210)
      canvas.pointer.move(165, 235)
      act(() => {
        dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })
      canvas.pointer.up(165, 235)

      expect(canvas.rotates[0]?.cancelled).toBe(true)
      expect(canvas.rotates[0]?.commits).toEqual([])
    })

    it('turns nothing on a frame another session holds', () => {
      const canvas = setupWithShape('held')

      canvas.pointer.drag([260, 210], [165, 235])

      expect(canvas.rotates).toEqual([])
      expect(canvas.moves).toEqual([])
    })

    it('turns nothing while the tab may not write', () => {
      const canvas = setup(undefined, {
        elementBox: ELEMENT_BOX,
        shape: 'free',
        canWrite: false,
      })
      detach = canvas.detach
      act(() => selectElement(selectionStore, PAGE, ELEMENT))

      canvas.pointer.drag([260, 210], [165, 235])

      expect(canvas.rotates).toEqual([])
    })
  })

  describe('double-clicked on a handle', () => {
    /** Two clicks in place, the second carrying the browser's click count. */
    function doubleClick(
      canvas: ReturnType<typeof setupWithShape>,
      x: number,
      y: number,
    ) {
      canvas.pointer.down(x, y, { detail: 1 })
      canvas.pointer.up(x, y, { detail: 1 })
      canvas.pointer.down(x, y, { detail: 2 })
      canvas.pointer.up(x, y, { detail: 2 })
    }

    it('hugs the width on its east or west edge', () => {
      const canvas = setupWithShape()

      doubleClick(canvas, 251, 175)
      doubleClick(canvas, 149, 175)

      expect(canvas.fits).toEqual([
        { page: PAGE, key: ELEMENT, axis: 'width' },
        { page: PAGE, key: ELEMENT, axis: 'width' },
      ])
      expect(canvas.resizes).toEqual([])
    })

    it('hugs the height on its north or south edge', () => {
      const canvas = setupWithShape()

      doubleClick(canvas, 200, 201)
      doubleClick(canvas, 200, 149)

      expect(canvas.fits).toEqual([
        { page: PAGE, key: ELEMENT, axis: 'height' },
        { page: PAGE, key: ELEMENT, axis: 'height' },
      ])
    })

    it('hugs nothing on a corner', () => {
      const canvas = setupWithShape()

      doubleClick(canvas, 250, 200)

      expect(canvas.fits).toEqual([])
    })

    it('hugs nothing on a single click of an edge', () => {
      const canvas = setupWithShape()

      canvas.pointer.click(251, 175)

      expect(canvas.fits).toEqual([])
    })

    it('hugs nothing while the tab may not write', () => {
      const canvas = setup(undefined, {
        elementBox: ELEMENT_BOX,
        shape: 'free',
        canWrite: false,
      })
      detach = canvas.detach
      act(() => selectElement(selectionStore, PAGE, ELEMENT))

      doubleClick(canvas, 251, 175)

      expect(canvas.fits).toEqual([])
    })
  })

  it('shows the resize cursor along the axis of the edge under the pointer', () => {
    const canvas = setupWithShape()

    expect([
      canvas.cursorOver(251, 175),
      canvas.cursorOver(200, 149),
      canvas.cursorOver(200, 175),
    ]).toEqual(['ew-resize', 'ns-resize', null])
  })
})
