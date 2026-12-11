import { describe, expect, it } from 'vitest'

import type { TreeElement } from '@/shared/records/elements'

import { landsAfter, outdentAnchor } from './row-drop'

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

// <header 3/><div 4><h1 5/><p 6/></div><x-card 7><b 8/></x-card>
const TREE = [
  element(3, null, 'header'),
  element(4, null),
  element(5, 4, 'h1'),
  element(6, 4, 'p'),
  element(7, null, 'x-card'),
  element(8, 7, 'b'),
]

describe('outdentAnchor', () => {
  it('answers the parent of its last child', () => {
    expect(outdentAnchor(TREE, 6, false)).toBe(4)
  })

  it('answers nothing for a child with a sibling after it', () => {
    expect(outdentAnchor(TREE, 5, false)).toBeNull()
  })

  it('answers nothing for a child of body, already at the top', () => {
    expect(outdentAnchor(TREE, 4, false)).toBeNull()
  })

  it('answers nothing for a last child showing its own children under it', () => {
    const tree = [...TREE, element(9, 6, 'span')]

    expect(outdentAnchor(tree, 6, true)).toBeNull()
  })

  it('answers nothing inside a component copy', () => {
    expect(outdentAnchor(TREE, 8, false)).toBeNull()
  })
})

describe('landsAfter', () => {
  it('lets a child land after the container holding it', () => {
    expect(landsAfter(TREE, 6, 4)).toBe(true)
  })

  it('lets an element from elsewhere in the frame land there', () => {
    expect(landsAfter(TREE, 3, 4)).toBe(true)
  })

  it.each([
    ['the anchor itself', 4, 4],
    ['an element holding the anchor', 4, 5],
  ])('refuses %s', (_case, index, anchor) => {
    expect(landsAfter(TREE, index, anchor)).toBe(false)
  })

  it('refuses a part of a component copy, which stays closed to hand edits', () => {
    const tree = [...TREE, element(9, 8, 'i')]

    expect(landsAfter(tree, 9, 4)).toBe(false)
  })
})
