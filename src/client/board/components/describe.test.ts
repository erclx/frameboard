import { describe, expect, it } from 'vitest'

import { tileCaption, usedIn } from './describe'

describe('tileCaption', () => {
  it('counts every combination of variant values', () => {
    expect(
      tileCaption({
        variants: [
          { name: 'size', values: ['sm', 'md'] },
          { name: 'variant', values: ['primary', 'ghost', 'link'] },
        ],
        frames: ['a/b/c'],
        components: [],
      }),
    ).toBe('6 variants · in 1 frame')
  })
})

describe('usedIn', () => {
  it('names the frames and the mains holding a copy', () => {
    expect(usedIn(2, 1)).toBe('in 2 frames, 1 component')
  })

  it('says unused when nothing holds a copy', () => {
    expect(usedIn(0, 0)).toBe('unused')
  })
})
