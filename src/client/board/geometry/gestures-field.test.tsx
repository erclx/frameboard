import '../../styles.css'

import { act } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  clear,
  type ElementKey,
  select,
  selectElement,
  selectionStore,
} from '../selection'
import { LEFT, PAGE, RIGHT, selectedRefs, setup } from './gestures-harness'

const ELEMENT_BOX = { x: 150, y: 150, width: 100, height: 50 }
const ELEMENT = { frame: LEFT.ref, index: 5, hash: 'a'.repeat(64) }

/** One macrotask drains every promise a pick's answer settles through. */
function answered(): Promise<void> {
  return new Promise((drained) => setTimeout(drained))
}

let detach = () => {}

afterEach(() => {
  detach()
  clear(selectionStore)
})

describe('attachGestures while an inspector field has focus', () => {
  /** An inspector field holding focus, as one does mid-edit. */
  function focusField(): HTMLInputElement {
    const panel = document.createElement('aside')
    panel.dataset.inspector = ''
    const field = document.createElement('input')
    panel.append(field)
    document.body.append(panel)
    field.focus()
    return field
  }

  afterEach(() => {
    document.querySelector('[data-inspector]')?.remove()
  })

  const OTHER = { ...ELEMENT, index: 6 }

  /** The element held with a field focused, over a frame answering `picked` under every press. */
  function setupLeaving(picked: ElementKey | null) {
    const canvas = setup(undefined, {
      elementBox: ELEMENT_BOX,
      depth: () => picked,
    })
    detach = canvas.detach
    act(() => selectElement(selectionStore, PAGE, ELEMENT))
    return { canvas, field: focusField() }
  }

  it('blurs the field and keeps the element on a click on white space in its frame', async () => {
    const { canvas, field } = setupLeaving(null)

    canvas.pointer.click(200, 260)
    await answered()

    expect(field).not.toHaveFocus()
    expect(selectionStore.getState().element).toEqual(ELEMENT)
  })

  it('keeps the element on a click over empty canvas, and the next click clears it', () => {
    const { canvas } = setupLeaving(null)

    canvas.pointer.click(700, 550)

    expect(selectionStore.getState().element).toEqual(ELEMENT)

    canvas.pointer.click(700, 550)

    expect(selectedRefs()).toEqual([])
  })

  it('keeps the element on a marquee over empty canvas touching nothing', () => {
    const { canvas } = setupLeaving(null)

    canvas.pointer.drag([650, 500], [700, 550])

    expect(selectionStore.getState().element).toEqual(ELEMENT)
  })

  it('keeps the element on a click on white space in another frame', async () => {
    const { canvas } = setupLeaving(null)

    canvas.pointer.click(500, 200)
    await answered()

    expect(selectionStore.getState().element).toEqual(ELEMENT)
  })

  it('selects the element a click lands on', async () => {
    const { canvas, field } = setupLeaving(OTHER)

    canvas.pointer.click(200, 260)
    await answered()

    expect(field).not.toHaveFocus()
    expect(selectionStore.getState().element).toEqual(OTHER)
  })

  it('drags the element a press lands on, not the frame', async () => {
    const { canvas } = setupLeaving(OTHER)

    canvas.pointer.down(200, 260)
    await answered()
    canvas.pointer.move(240, 280)
    canvas.pointer.up(240, 280)

    expect(canvas.writes).toEqual([])
    expect(canvas.moves).toEqual([
      { page: PAGE, at: { x: 240, y: 280 }, key: OTHER },
    ])
  })

  describe('when an earlier write reloads the frame under the press', () => {
    const LANDED = { ...OTHER, index: 5, hash: 'd'.repeat(64) }

    /** A press on the element, whose key the landed write then moves to its new bytes. */
    async function pressThroughReload() {
      const canvas = setup(undefined, {
        elementBox: ELEMENT_BOX,
        depth: () => OTHER,
        measured: ({ hash }) => hash === LANDED.hash,
      })
      detach = canvas.detach
      act(() => selectElement(selectionStore, PAGE, ELEMENT))
      focusField()
      canvas.pointer.down(200, 260)
      await answered()
      act(() => selectElement(selectionStore, PAGE, LANDED))
      return canvas
    }

    it('still carries the element, at the bytes the write left', async () => {
      const canvas = await pressThroughReload()

      canvas.pointer.move(240, 280)
      canvas.pointer.up(240, 280)

      expect(canvas.moves).toMatchObject([{ key: LANDED }])
    })

    it('keeps those bytes on a click', async () => {
      const canvas = await pressThroughReload()

      canvas.pointer.up(200, 260)
      await answered()

      expect(selectionStore.getState().element).toEqual(LANDED)
    })
  })

  it('drags the element a press lands on while its frame is selected', async () => {
    const canvas = setup(undefined, { depth: () => OTHER })
    detach = canvas.detach
    act(() => select(selectionStore, PAGE, [LEFT.ref]))
    focusField()

    canvas.pointer.down(200, 260)
    await answered()
    canvas.pointer.move(240, 280)
    canvas.pointer.up(240, 280)

    expect([canvas.writes, canvas.moves]).toMatchObject([[], [{ key: OTHER }]])
  })

  it('moves no frame on a drag from white space, keeping the element', async () => {
    const { canvas } = setupLeaving(null)

    canvas.pointer.down(200, 260)
    await answered()
    canvas.pointer.move(240, 280)
    canvas.pointer.up(240, 280)
    await answered()

    expect(canvas.writes).toEqual([])
    expect(selectionStore.getState().element).toEqual(ELEMENT)
  })

  it("moves no other frame on a drag from that frame's white space", async () => {
    const { canvas } = setupLeaving(null)

    canvas.pointer.down(500, 200)
    await answered()
    canvas.pointer.move(520, 220)
    canvas.pointer.up(520, 220)

    expect(canvas.writes).toEqual([])
    expect(selectionStore.getState().element).toEqual(ELEMENT)
  })

  it('moves no frame holding nothing on a drag from its body', async () => {
    const canvas = setup()
    detach = canvas.detach
    act(() => select(selectionStore, PAGE, [LEFT.ref]))
    focusField()

    canvas.pointer.down(200, 260)
    await answered()
    canvas.pointer.move(240, 280)
    canvas.pointer.up(240, 280)

    expect(canvas.writes).toEqual([])
    expect(selectedRefs()).toEqual([LEFT.ref])
  })

  it('selects and moves another frame a drag starts on by its label', () => {
    const { canvas } = setupLeaving(null)

    canvas.pointer.drag([420, 90], [440, 110])

    expect(selectedRefs()).toEqual([RIGHT.ref])
    expect(canvas.writes[0]?.boxes[RIGHT.ref]).toEqual({
      ...RIGHT.box,
      x: 420,
      y: 120,
    })
  })
})
