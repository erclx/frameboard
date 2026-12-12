import { describe, expect, it } from 'vitest'

import { anchorBox, flipResizeBox, resizeBox, scaleBoxes } from './resize'

describe('scaleBoxes', () => {
  it('keeps each box its share of the bounds', () => {
    const scaled = scaleBoxes(
      {
        a: { x: 0, y: 0, width: 100, height: 100 },
        b: { x: 200, y: 0, width: 200, height: 100 },
      },
      { x: 0, y: 0, width: 400, height: 100 },
      { x: 0, y: 0, width: 200, height: 200 },
    )

    expect(scaled).toEqual({
      a: { x: 0, y: 0, width: 50, height: 200 },
      b: { x: 100, y: 0, width: 100, height: 200 },
    })
  })

  it('never shrinks a box under 1 px', () => {
    const scaled = scaleBoxes(
      { a: { x: 0, y: 0, width: 1, height: 1 } },
      { x: 0, y: 0, width: 400, height: 400 },
      { x: 0, y: 0, width: 4, height: 4 },
    )

    expect(scaled.a).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })
})

const START = { x: 100, y: 100, width: 200, height: 100 }

describe('resizeBox', () => {
  it('grows from the southeast corner and keeps the position', () => {
    expect(resizeBox(START, 'se', 50, 20)).toEqual({
      x: 100,
      y: 100,
      width: 250,
      height: 120,
    })
  })

  it('pins the southeast corner while the northwest one moves', () => {
    expect(resizeBox(START, 'nw', 30, -40)).toEqual({
      x: 130,
      y: 60,
      width: 170,
      height: 140,
    })
  })

  it('pins the southwest corner while the northeast one moves', () => {
    expect(resizeBox(START, 'ne', -50, 10)).toEqual({
      x: 100,
      y: 110,
      width: 150,
      height: 90,
    })
  })

  it('stops the west edge 1 px short of the east one', () => {
    expect(resizeBox(START, 'sw', 500, 0)).toEqual({
      x: 299,
      y: 100,
      width: 1,
      height: 100,
    })
  })

  it('stops the south edge at 1 px tall', () => {
    expect(resizeBox(START, 'se', 0, -400).height).toBe(1)
  })

  it('rounds a fractional drag to whole pixels', () => {
    expect(resizeBox(START, 'se', 10.6, 0.4)).toEqual({
      x: 100,
      y: 100,
      width: 211,
      height: 100,
    })
  })
})

describe('resizeBox from an edge', () => {
  const START = { x: 100, y: 100, width: 200, height: 100 }

  it('moves the east edge alone, whatever the vertical drag', () => {
    expect(resizeBox(START, 'e', 40, 30)).toEqual({
      x: 100,
      y: 100,
      width: 240,
      height: 100,
    })
  })

  it('moves the west edge and its side alone, the east edge pinned', () => {
    expect(resizeBox(START, 'w', 40, 30)).toEqual({
      x: 140,
      y: 100,
      width: 160,
      height: 100,
    })
  })

  it('moves the south edge alone, whatever the horizontal drag', () => {
    expect(resizeBox(START, 's', 25, 20)).toEqual({
      x: 100,
      y: 100,
      width: 200,
      height: 120,
    })
  })

  it('grows both sides by the drag from the center, the center pinned', () => {
    expect(resizeBox(START, 'e', 20, 0, true)).toEqual({
      x: 80,
      y: 100,
      width: 240,
      height: 100,
    })
    expect(resizeBox(START, 'nw', -10, -10, true)).toEqual({
      x: 90,
      y: 90,
      width: 220,
      height: 120,
    })
  })
})

describe('anchorBox', () => {
  const START = { x: 100, y: 100, width: 200, height: 100 }

  it('pins the side opposite the handle', () => {
    expect(anchorBox(START, 'nw', { width: 100, height: 50 })).toEqual({
      x: 200,
      y: 150,
      width: 100,
      height: 50,
    })
    expect(anchorBox(START, 'se', { width: 100, height: 50 })).toEqual({
      x: 100,
      y: 100,
      width: 100,
      height: 50,
    })
  })

  it('pins the center from the center', () => {
    expect(anchorBox(START, 'e', { width: 100, height: 100 }, true)).toEqual({
      x: 150,
      y: 100,
      width: 100,
      height: 100,
    })
  })
})

describe('anchorBox past the pinned side', () => {
  const START = { x: 100, y: 100, width: 200, height: 100 }

  it('sets a crossed box on the far side of the side it pins', () => {
    expect(
      anchorBox(START, 'se', { width: 40, height: 20 }, false, {
        x: true,
        y: true,
      }),
    ).toEqual({ x: 60, y: 80, width: 40, height: 20 })
    expect(
      anchorBox(START, 'nw', { width: 40, height: 20 }, false, {
        x: true,
        y: false,
      }),
    ).toEqual({ x: 300, y: 180, width: 40, height: 20 })
  })
})

describe('flipResizeBox', () => {
  const START = { x: 100, y: 100, width: 200, height: 100 }
  const NONE = { x: false, y: false }

  it('sizes as resizeBox while the drag stays short of the pinned side', () => {
    expect(flipResizeBox(START, 'se', 40, 20)).toEqual({
      box: resizeBox(START, 'se', 40, 20),
      crossed: NONE,
    })
    expect(flipResizeBox(START, 'nw', -10, -10, true)).toEqual({
      box: resizeBox(START, 'nw', -10, -10, true),
      crossed: NONE,
    })
  })

  it('flips a corner dragged past the opposite one onto its far side', () => {
    expect(flipResizeBox(START, 'se', -260, -140)).toEqual({
      box: { x: 40, y: 60, width: 60, height: 40 },
      crossed: { x: true, y: true },
    })
  })

  it('flips the west edge past the east one on that axis alone', () => {
    expect(flipResizeBox(START, 'w', 250, 90)).toEqual({
      box: { x: 300, y: 100, width: 50, height: 100 },
      crossed: { x: true, y: false },
    })
  })

  it('holds 1 px at the pinned side, flipping nothing', () => {
    expect(flipResizeBox(START, 'e', -200, 0)).toEqual({
      box: { x: 100, y: 100, width: 1, height: 100 },
      crossed: NONE,
    })
  })

  it('flips past the center from the center', () => {
    expect(flipResizeBox(START, 'e', -130, 0, true)).toEqual({
      box: { x: 170, y: 100, width: 60, height: 100 },
      crossed: { x: true, y: false },
    })
  })
})
