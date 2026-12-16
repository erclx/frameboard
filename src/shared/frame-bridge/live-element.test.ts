import { describe, expect, it } from 'vitest'

import { mirroredThrough, mirrorsOf } from './live-element'

describe('mirrorsOf', () => {
  it.each([
    ['no scale or transform', 'none', 'none', { x: false, y: false }],
    ['a scale flipping x', '-1 1', 'none', { x: true, y: false }],
    ['a scale flipping both', '-1', 'none', { x: true, y: true }],
    ['a written scaleX', '', 'scaleX(-1)', { x: true, y: false }],
    [
      'a written scale',
      '',
      'rotate(10deg) scale(1, -1)',
      { x: false, y: true },
    ],
    [
      'a computed flip of x',
      'none',
      'matrix(-1, 0, 0, 1, 4, 0)',
      { x: true, y: false },
    ],
    [
      'a computed flip of y',
      'none',
      'matrix(1, 0, 0, -1, 0, 0)',
      { x: false, y: true },
    ],
    [
      'a computed half turn',
      'none',
      'matrix(-1, 0, 0, -1, 0, 0)',
      { x: false, y: false },
    ],
    [
      'a scale undone by its transform',
      '-1 1',
      'scaleX(-1)',
      { x: false, y: false },
    ],
    ['a shrink', '0.5', 'scale(0.2)', { x: false, y: false }],
  ])('reads %s', (_name, scale, transform, mirrored) => {
    expect(mirrorsOf(scale, transform)).toEqual(mirrored)
  })
})

describe('mirroredThrough', () => {
  it('cancels two flips of one axis and keeps one of the other', () => {
    expect(
      mirroredThrough({ x: true, y: false }, { x: true, y: true }),
    ).toEqual({ x: false, y: true })
  })
})
