import { describe, expect, it } from 'vitest'

import { carriedBy, redrawnAt, travelled } from './offsets'

const PLACED = { left: 20, top: 30 }
const ACROSS = { x: true, y: false }
const DOWN = { x: false, y: true }
const BOTH = { x: true, y: true }

describe('carriedBy', () => {
  it('adds the travel in an upright parent', () => {
    expect(carriedBy(PLACED, 5, 7)).toEqual({ left: 25, top: 37 })
  })

  it.each([
    ['across', ACROSS, { left: 15, top: 37 }],
    ['down', DOWN, { left: 25, top: 23 }],
    ['both ways', BOTH, { left: 15, top: 23 }],
  ])('turns the travel in a parent mirrored %s', (_name, mirrored, at) => {
    expect(carriedBy({ ...PLACED, mirrored }, 5, 7)).toMatchObject(at)
  })

  it('keeps the axes, so a second drag turns too', () => {
    const once = carriedBy({ ...PLACED, mirrored: ACROSS }, 5, 0)

    expect(carriedBy(once, 5, 0)).toMatchObject({ left: 10 })
  })
})

describe('travelled', () => {
  it.each([
    ['upright', undefined],
    ['mirrored across', ACROSS],
    ['mirrored both ways', BOTH],
  ])('reads back the travel in a parent %s', (_name, mirrored) => {
    const placed = { ...PLACED, mirrored }

    expect(travelled(placed, carriedBy(placed, 5, -7))).toEqual({
      dx: 5,
      dy: -7,
    })
  })
})

describe('redrawnAt', () => {
  const FROM = { x: 100, y: 100, width: 50, height: 40 }

  it('follows the near side in an upright parent, whatever the size', () => {
    const to = { x: 90, y: 100, width: 60, height: 40 }

    expect(redrawnAt(PLACED, FROM, to)).toEqual({ left: 10, top: 30 })
  })

  it('follows the far side on a mirrored axis, which growing away from the pinned one moves', () => {
    const wider = { x: 100, y: 100, width: 60, height: 40 }

    expect(
      redrawnAt({ ...PLACED, mirrored: ACROSS }, FROM, wider),
    ).toMatchObject({ left: 10, top: 30 })
  })

  it('keeps the offset where a mirrored axis grows toward its near side', () => {
    const wider = { x: 90, y: 100, width: 60, height: 40 }

    expect(
      redrawnAt({ ...PLACED, mirrored: ACROSS }, FROM, wider),
    ).toMatchObject({ left: 20, top: 30 })
  })
})
