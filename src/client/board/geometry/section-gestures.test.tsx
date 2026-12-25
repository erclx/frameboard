import '../../styles.css'

import { act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SectionRecord } from '@/shared/records/list'
import { frameOf } from '@/test/board'

import {
  clear,
  selectElement,
  selectionStore,
  selectSection,
  selectSections,
} from '../selection'
import {
  LEFT,
  PAGE,
  pressEscape,
  RIGHT,
  selectedRefs,
  setup,
} from './gestures-harness'

describe('sectionGestures', () => {
  let detach = () => {}

  afterEach(() => {
    detach()
    clear(selectionStore)
  })

  // Holds LEFT alone, and every offset below stays outside the snap.
  const FLOW: SectionRecord = {
    name: 'flow',
    box: { x: 60, y: 60, width: 300, height: 300 },
    order: 0,
    tone: null,
    frames: ['left'],
  }
  // On the strip above the box's edge.
  const NAME: [number, number] = [70, 48]

  it('selects the section on a press of its name', () => {
    const canvas = setup(undefined, { sections: [FLOW] })
    detach = canvas.detach

    canvas.pointer.click(...NAME)

    expect(selectionStore.getState()).toMatchObject({
      page: PAGE,
      frames: [],
      sections: ['flow'],
    })
  })

  it('moves its box and its frames in one write, leaving a neighbor', () => {
    const canvas = setup(undefined, { sections: [FLOW] })
    detach = canvas.detach

    canvas.pointer.drag(NAME, [95, 68])

    expect(canvas.writes).toEqual([
      {
        page: PAGE,
        boxes: { [LEFT.ref]: { x: 125, y: 120, width: 200, height: 200 } },
        expected: { [LEFT.ref]: LEFT.box },
        sections: {
          boxes: { flow: { x: 85, y: 80, width: 300, height: 300 } },
          expected: { flow: FLOW.box },
        },
      },
    ])
  })

  it('carries a hidden frame it holds, which the canvas does not draw', () => {
    const away = frameOf('away', {
      box: { x: 120, y: 260, width: 50, height: 50 },
      hidden: true,
    })
    const canvas = setup(undefined, {
      sections: [{ ...FLOW, frames: ['left', 'away'] }],
      hidden: [away],
    })
    detach = canvas.detach

    canvas.pointer.drag(NAME, [95, 68])

    expect(canvas.writes[0]?.boxes[away.ref]).toEqual({
      ...away.box,
      x: 145,
      y: 280,
    })
  })

  it('carries the pins of the frames it moves', () => {
    const canvas = setup(undefined, { sections: [FLOW] })
    detach = canvas.detach
    canvas.pointer.down(...NAME)

    canvas.pointer.move(95, 68)

    const pin = (ref: string) =>
      canvas.part(`[data-note-frame="${ref}"]`).style.translate
    expect([pin(LEFT.ref), pin(RIGHT.ref)]).toEqual(['25px 20px', ''])
    canvas.pointer.up(95, 68)
  })

  it('resizes its box alone from a corner, leaving its frames', () => {
    const canvas = setup(undefined, { sections: [FLOW] })
    detach = canvas.detach
    act(() => selectSection(selectionStore, PAGE, 'flow'))

    canvas.pointer.drag([360, 360], [380, 375])

    expect(canvas.writes).toEqual([
      {
        page: PAGE,
        boxes: {},
        expected: {},
        sections: {
          boxes: { flow: { x: 60, y: 60, width: 320, height: 315 } },
          expected: { flow: FLOW.box },
        },
      },
    ])
  })

  it('puts the box back where the board holds it when the write is refused', async () => {
    const canvas = setup(undefined, { sections: [FLOW], lands: false })
    detach = canvas.detach

    canvas.pointer.drag(NAME, [95, 68])
    await Promise.resolve()

    expect(canvas.part('[data-section="flow"]').style.left).toBe('60px')
  })

  it('moves nothing when one of its frames is locked', () => {
    const held = { ...FLOW, frames: ['left', 'locked'] }
    const canvas = setup(undefined, { sections: [held] })
    detach = canvas.detach

    canvas.pointer.drag(NAME, [95, 68])

    expect(canvas.writes).toEqual([])
  })

  it('writes nothing from a read-only tab', () => {
    const canvas = setup(undefined, { sections: [FLOW], canWrite: false })
    detach = canvas.detach

    canvas.pointer.drag(NAME, [95, 68])

    expect(canvas.writes).toEqual([])
  })

  describe('with its strip over a frame', () => {
    // The strip draws from 94 to 120, over RIGHT's label strip and its body.
    const OVER = { ...FLOW, box: { x: 390, y: 120, width: 300, height: 300 } }

    it.each([
      ["the frame's label", 410, 97],
      ["the frame's body", 410, 110],
    ])('takes a press over %s', (_, x, y) => {
      const canvas = setup(undefined, { sections: [OVER] })
      detach = canvas.detach

      canvas.pointer.click(x, y)

      expect([selectedRefs(), selectionStore.getState().sections]).toEqual([
        [],
        ['flow'],
      ])
    })

    it('takes a press over the element selected under it', () => {
      const canvas = setup(undefined, {
        sections: [OVER],
        elementBox: { x: 400, y: 100, width: 100, height: 100 },
      })
      detach = canvas.detach
      act(() =>
        selectElement(selectionStore, PAGE, {
          frame: RIGHT.ref,
          index: 1,
          hash: 'h',
        }),
      )

      canvas.pointer.click(450, 110)

      expect(selectionStore.getState().sections).toEqual(['flow'])
    })

    it.each([
      ['a label control', { labelControl: '' }],
      ['a findings badge', { findingsBadge: RIGHT.ref }],
    ])('takes a press over %s of the frame it covers', (_, data) => {
      const canvas = setup(undefined, { sections: [OVER] })
      detach = canvas.detach
      const clicked = vi.fn()
      const covered = document.createElement('button')
      Object.assign(covered.dataset, data)
      covered.style.cssText =
        'position:absolute;inset:0 auto auto 0;width:40px;height:30px'
      covered.addEventListener('click', clicked)
      canvas.part(`[data-frame="${RIGHT.ref}"]`).append(covered)

      canvas.pointer.click(410, 110)

      expect([
        clicked.mock.calls.length,
        selectionStore.getState().sections,
      ]).toEqual([0, ['flow']])
    })

    it('leaves a press just below it to the frame', async () => {
      const canvas = setup(undefined, { sections: [OVER] })
      detach = canvas.detach

      canvas.pointer.click(410, 125)

      await vi.waitFor(() => expect(selectedRefs()).toEqual([RIGHT.ref]))
    })
  })

  it('marquees on its empty plate, as on bare canvas', () => {
    const canvas = setup(undefined, { sections: [FLOW] })
    detach = canvas.detach

    canvas.pointer.drag([70, 340], [150, 150])

    expect([selectedRefs(), selectionStore.getState().sections]).toEqual([
      [LEFT.ref],
      undefined,
    ])
  })

  describe('with several', () => {
    // Beside FLOW and holding RIGHT alone, so the two span 60 to 660.
    const SIGNUP: SectionRecord = {
      ...FLOW,
      name: 'signup',
      box: { x: 380, y: 60, width: 280, height: 300 },
      order: 1,
      frames: ['right'],
    }
    const SIGNUP_NAME: [number, number] = [390, 48]
    const shift = { shiftKey: true }
    const held = () => selectionStore.getState().sections
    const left = (canvas: ReturnType<typeof setup>, selector: string) =>
      canvas.part(selector).style.left

    function selecting(...args: Parameters<typeof setup>) {
      const [frames, options] = args
      const canvas = setup(frames, { sections: [FLOW, SIGNUP], ...options })
      detach = canvas.detach
      act(() => selectSections(selectionStore, PAGE, ['flow', 'signup']))
      return canvas
    }

    it('adds a section on a Shift-click of its name and takes it out on the next', () => {
      const canvas = setup(undefined, { sections: [FLOW, SIGNUP] })
      detach = canvas.detach
      canvas.pointer.click(...NAME)

      canvas.pointer.click(...SIGNUP_NAME, shift)
      const both = held()
      canvas.pointer.click(...NAME, shift)

      expect([both, held()]).toEqual([['flow', 'signup'], ['signup']])
    })

    it('keeps one alone on a plain click of its name', () => {
      const canvas = selecting()

      canvas.pointer.click(...SIGNUP_NAME)

      expect(held()).toEqual(['signup'])
    })

    it('moves them all with their frames in one write', () => {
      const canvas = selecting()

      canvas.pointer.drag(SIGNUP_NAME, [415, 68])

      expect(canvas.writes).toEqual([
        {
          page: PAGE,
          boxes: {
            [LEFT.ref]: { ...LEFT.box, x: 125, y: 120 },
            [RIGHT.ref]: {
              ...RIGHT.box,
              x: RIGHT.box.x + 25,
              y: RIGHT.box.y + 20,
            },
          },
          expected: { [LEFT.ref]: LEFT.box, [RIGHT.ref]: RIGHT.box },
          sections: {
            boxes: {
              flow: { ...FLOW.box, x: 85, y: 80 },
              signup: { ...SIGNUP.box, x: 405, y: 80 },
            },
            expected: { flow: FLOW.box, signup: SIGNUP.box },
          },
        },
      ])
      expect(held()).toEqual(['flow', 'signup'])
    })

    it('moves one added by the Shift-drag that picks it up', () => {
      const canvas = setup(undefined, { sections: [FLOW, SIGNUP] })
      detach = canvas.detach
      act(() => selectSection(selectionStore, PAGE, 'flow'))

      canvas.pointer.drag(SIGNUP_NAME, [415, 68], shift)

      expect(Object.keys(canvas.writes[0]?.sections?.boxes ?? {})).toEqual([
        'flow',
        'signup',
      ])
    })

    it('carries the line around them along the drag', () => {
      const canvas = selecting()
      canvas.pointer.down(...NAME)

      canvas.pointer.move(95, 68)

      expect(left(canvas, '[data-section-group]')).toBe('85px')
      canvas.pointer.up(95, 68)
    })

    it('moves none while one of them holds a locked frame', () => {
      const canvas = selecting(undefined, {
        sections: [FLOW, { ...SIGNUP, frames: ['locked'] }],
      })

      canvas.pointer.drag(NAME, [95, 68])

      expect(canvas.writes).toEqual([])
    })

    it('scales each box within the one around them from a corner, leaving the frames', () => {
      const canvas = selecting()

      // 600 by 300 around the two, so 60 px more across scales each by 1.1.
      canvas.pointer.drag([660, 360], [720, 360])

      expect(canvas.writes).toEqual([
        {
          page: PAGE,
          boxes: {},
          expected: {},
          sections: {
            boxes: {
              flow: { x: 60, y: 60, width: 330, height: 300 },
              signup: { x: 412, y: 60, width: 308, height: 300 },
            },
            expected: { flow: FLOW.box, signup: SIGNUP.box },
          },
        },
      ])
    })

    it('puts every box back where the board holds it when the write is refused', async () => {
      const sections = [FLOW, SIGNUP]
      const canvas = selecting(undefined, { sections, lands: false })
      canvas.pointer.down(...NAME)
      canvas.pointer.move(95, 68)
      // An agent moves one of them while the drag holds both.
      sections[1] = { ...SIGNUP, box: { ...SIGNUP.box, x: 500 } }

      canvas.pointer.up(95, 68)
      await Promise.resolve()

      // The box the drag began at, so the server sees the agent's move and refuses.
      expect(canvas.writes[0]?.sections?.expected.signup).toEqual(SIGNUP.box)
      expect([
        left(canvas, '[data-section="flow"]'),
        left(canvas, '[data-section="signup"]'),
        canvas.part('[data-section-group]').style.width,
      ]).toEqual(['60px', '500px', '720px'])
    })

    it('puts every box and the line around them back on Esc', () => {
      const canvas = selecting()
      canvas.pointer.down(...NAME)
      canvas.pointer.move(95, 68)

      pressEscape()
      canvas.pointer.up(95, 68)

      expect([
        left(canvas, '[data-section="flow"]'),
        left(canvas, '[data-section="signup"]'),
        left(canvas, '[data-section-group]'),
        canvas.writes,
      ]).toEqual(['60px', '380px', '60px', []])
    })
  })

  describe('when Esc cancels it', () => {
    it('puts a move back with its frames and writes nothing on release', () => {
      const canvas = setup(undefined, { sections: [FLOW] })
      detach = canvas.detach

      canvas.pointer.down(...NAME)
      canvas.pointer.move(95, 68)
      pressEscape()
      canvas.pointer.up(95, 68)

      const style = (selector: string) => canvas.part(selector).style
      expect([
        style('[data-section="flow"]').left,
        style('[data-section="flow"]').top,
        style(`[data-frame="${LEFT.ref}"]`).left,
        style(`[data-frame="${LEFT.ref}"]`).top,
        canvas.writes,
      ]).toEqual(['60px', '60px', '100px', '100px', []])
    })

    it('puts the pins and guides of a move back, with the button still down', () => {
      const canvas = setup(undefined, { sections: [FLOW] })
      detach = canvas.detach

      canvas.pointer.down(...NAME)
      canvas.pointer.move(107, 48)
      const guided = canvas.part('[data-guides]').childElementCount
      pressEscape()

      expect(guided).toBeGreaterThan(0)
      expect([
        canvas.part(`[data-note-frame="${LEFT.ref}"]`).style.translate,
        canvas.part('[data-guides]').childElementCount,
      ]).toEqual(['', 0])
      canvas.pointer.up(107, 48)
    })

    it('puts a corner resize back and writes nothing on release', () => {
      const canvas = setup(undefined, { sections: [FLOW] })
      detach = canvas.detach
      act(() => selectSection(selectionStore, PAGE, 'flow'))

      canvas.pointer.down(360, 360)
      canvas.pointer.move(380, 375)
      pressEscape()
      canvas.pointer.up(380, 375)

      const section = canvas.part('[data-section="flow"]').style
      expect([section.width, section.height, canvas.writes]).toEqual([
        '300px',
        '300px',
        [],
      ])
    })
  })
})
