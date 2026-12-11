import { describe, expect, it } from 'vitest'

import type { TreeElement } from '@/shared/records/elements'

import {
  afterGap,
  down,
  gapAfter,
  partOfCopy,
  sibling,
  siblingGap,
  up,
} from './walk'

function element(
  index: number,
  parent: number | null,
  tag = 'div',
): TreeElement {
  return {
    index,
    parent,
    tag,
    name: tag,
    textOnly: false,
    layout: 'block',
    round: false,
    placed: false,
  }
}

// <main 6><h1 7/><p 8/><a 9/></main><footer 10/>
const TREE = [
  element(6, null, 'main'),
  element(7, 6, 'h1'),
  element(8, 6, 'p'),
  element(9, 6, 'a'),
  element(10, null, 'footer'),
]

describe('down', () => {
  it("goes from the frame to body's first child", () => {
    expect(down(TREE, null)).toBe(6)
  })

  it('goes from an element to its first child', () => {
    expect(down(TREE, 6)).toBe(7)
  })

  it('stays at an element with no children', () => {
    expect(down(TREE, 7)).toBeUndefined()
  })

  it('stays at a frame with nothing in its body', () => {
    expect(down([], null)).toBeUndefined()
  })
})

describe('up', () => {
  it('goes from an element to its parent', () => {
    expect(up(TREE, 8)).toBe(6)
  })

  it('goes from a child of body to the frame', () => {
    expect(up(TREE, 6)).toBeNull()
  })

  it('stays for an index the tree does not hold', () => {
    expect(up(TREE, 99)).toBeUndefined()
  })
})

describe('sibling', () => {
  it('steps to the next sibling', () => {
    expect(sibling(TREE, 7, 1)).toBe(8)
  })

  it('wraps from the last sibling to the first', () => {
    expect(sibling(TREE, 9, 1)).toBe(7)
  })

  it('wraps from the first sibling to the last going back', () => {
    expect(sibling(TREE, 7, -1)).toBe(9)
  })

  it("steps among body's children apart from their descendants", () => {
    expect(sibling(TREE, 6, 1)).toBe(10)
  })

  it('stays on an only child', () => {
    expect(sibling([element(6, null), element(7, 6)], 7, 1)).toBe(7)
  })
})

describe('siblingGap', () => {
  it('goes before the previous sibling one place up', () => {
    expect(siblingGap(TREE, 8, (at) => at - 1)).toEqual({
      parent: 6,
      before: 7,
    })
  })

  it("goes to the parent's end from the next-to-last place down", () => {
    expect(siblingGap(TREE, 8, (at) => at + 1)).toEqual({
      parent: 6,
      before: null,
    })
  })

  it('goes before the sibling that holds the place a drop names', () => {
    expect(siblingGap(TREE, 9, () => 0)).toEqual({ parent: 6, before: 7 })
  })

  it("names body by the index just before its first child's", () => {
    expect(siblingGap(TREE, 10, (at) => at - 1)).toEqual({
      parent: 5,
      before: 6,
    })
  })

  it('names body by the index given, past a script the tree leaves out', () => {
    expect(siblingGap(TREE, 10, (at) => at - 1, 4)).toEqual({
      parent: 4,
      before: 6,
    })
  })

  it('stays ahead of a script closing the parent at the end', () => {
    const tree = [
      element(6, null, 'main'),
      { ...element(7, null, 'footer'), unlistedNext: 8 },
    ]

    expect(siblingGap(tree, 6, (_at, count) => count - 1)).toEqual({
      parent: 5,
      before: 8,
    })
  })

  it('has nowhere to go above the first child', () => {
    expect(siblingGap(TREE, 7, (at) => at - 1)).toBeUndefined()
  })

  it('has nowhere to go below the last child', () => {
    expect(siblingGap(TREE, 9, (at) => at + 1)).toBeUndefined()
  })

  it('has nowhere to go for the place it already holds', () => {
    expect(siblingGap(TREE, 8, () => 1)).toBeUndefined()
  })

  it('has nowhere to go for an index the tree does not hold', () => {
    expect(siblingGap(TREE, 99, (at) => at + 1)).toBeUndefined()
  })
})

describe('afterGap', () => {
  it('goes right after its parent, one level up', () => {
    expect(afterGap(TREE, 9, 6)).toEqual({ parent: 5, before: 10 })
  })

  it("goes to the grandparent's end when the parent is its last child", () => {
    const tree = [...TREE.slice(0, 4), element(10, 6, 'b')]

    expect(afterGap(tree, 10, 6)).toEqual({ parent: 5, before: null })
  })

  it('stays ahead of a script closing the grandparent at the end', () => {
    const tree = [
      { ...element(6, null, 'main'), unlistedNext: 11 },
      element(7, 6),
    ]

    expect(afterGap(tree, 7, 6)).toEqual({ parent: 5, before: 11 })
  })

  it('names body by the index given, past a script the tree leaves out', () => {
    expect(afterGap(TREE, 9, 6, 4)).toEqual({ parent: 4, before: 10 })
  })

  it('takes an element from elsewhere in the frame', () => {
    expect(afterGap(TREE, 10, 7)).toEqual({ parent: 6, before: 8 })
  })

  it.each([
    ['the element itself', 6, 6],
    ['a child of the element', 6, 7],
  ])('answers nothing after %s', (_case, at, after) => {
    expect(afterGap(TREE, at, after)).toBeUndefined()
  })

  it('answers nothing for a place it already holds', () => {
    expect(afterGap(TREE, 10, 6)).toBeUndefined()
  })
})

describe('gapAfter', () => {
  it('goes before the next sibling', () => {
    expect(gapAfter(TREE, 7)).toEqual({ parent: 6, before: 8 })
  })

  it("goes to the parent's end after the last child", () => {
    expect(gapAfter(TREE, 9)).toEqual({ parent: 6, before: null })
  })

  it('answers nothing for an element the tree does not hold', () => {
    expect(gapAfter(TREE, 99)).toBeUndefined()
  })
})

describe('partOfCopy', () => {
  // <x-card 6><div 7><b 8/></div></x-card>
  const COPY = [element(6, null, 'x-card'), element(7, 6), element(8, 7, 'b')]

  it.each([7, 8])('reads %i, inside a copy, as part of it', (at) => {
    expect(partOfCopy(COPY, at)).toBe(true)
  })

  it('reads the copy itself as no part of one', () => {
    expect(partOfCopy(COPY, 6)).toBe(false)
  })
})
