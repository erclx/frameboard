import { afterEach, describe, expect, it } from 'vitest'

import {
  holdHover,
  hoverElement,
  hoverStore,
  trackHover,
  unhoverElement,
} from './hover'
import type { ElementKey } from './selection'

const HASH = 'a'.repeat(64)
const key = (index: number): ElementKey => ({
  frame: 'studio/home/hero',
  index,
  hash: HASH,
})
const hovered = () => hoverStore.getState().element

/** A pick whose answers the test hands back one at a time, in the order asked. */
function heldPick() {
  const asked: { at: { x: number; y: number }; deep: boolean }[] = []
  const answers: ((key: ElementKey | null) => void)[] = []
  const pick = (at: { x: number; y: number }, deep: boolean) => {
    asked.push({ at, deep })
    return new Promise<ElementKey | null>((resolve) => answers.push(resolve))
  }
  const answer = async (key: ElementKey | null) => {
    answers.shift()?.(key)
    // One macrotask drains every promise the answer settles through.
    await new Promise((drained) => setTimeout(drained))
  }
  return { pick, asked, answer }
}

afterEach(() => {
  holdHover(false)
  hoverElement(null)
})

describe('the hover during a drag', () => {
  it('lets the hover go once a drag starts', () => {
    hoverElement(key(3))

    holdHover(true)

    expect(hovered()).toBeNull()
  })

  it('takes no hover while the drag runs, and takes one after it ends', () => {
    holdHover(true)
    hoverElement(key(3))
    const during = hovered()

    holdHover(false)
    hoverElement(key(4))

    expect([during, hovered()]).toEqual([null, key(4)])
  })

  it("never lets a late leave clear the next row's hover", () => {
    hoverElement(key(4))

    unhoverElement(key(3))

    expect(hovered()).toEqual(key(4))
  })
})

describe('trackHover', () => {
  it('hovers what the pick answers under the pointer', async () => {
    const { pick, answer } = heldPick()
    const track = trackHover(pick)

    track.move({ x: 10, y: 20 }, false)
    await answer(key(5))

    expect(hovered()).toEqual(key(5))
  })

  it('keeps one pick in flight and asks once more for the last point', async () => {
    const { pick, asked, answer } = heldPick()
    const track = trackHover(pick)

    track.move({ x: 1, y: 1 }, false)
    track.move({ x: 2, y: 2 }, false)
    track.move({ x: 3, y: 3 }, true)
    const inFlight = asked.length
    await answer(key(5))

    expect(inFlight).toBe(1)
    expect(asked.map(({ at }) => at.x)).toEqual([1, 3])
    expect(asked[1]?.deep).toBe(true)
    expect(hovered()).toBeNull()
  })

  it('hovers the answer for the last point once it lands', async () => {
    const { pick, answer } = heldPick()
    const track = trackHover(pick)

    track.move({ x: 1, y: 1 }, false)
    track.move({ x: 3, y: 3 }, false)
    await answer(key(5))
    await answer(key(6))

    expect(hovered()).toEqual(key(6))
  })

  it('drops an answer that lands after the pointer left', async () => {
    const { pick, answer } = heldPick()
    const track = trackHover(pick)

    track.move({ x: 1, y: 1 }, false)
    track.clear()
    await answer(key(5))

    expect(hovered()).toBeNull()
  })

  it('lets the hover go over a bare body', async () => {
    const { pick, answer } = heldPick()
    const track = trackHover(pick)
    hoverElement(key(5))

    track.move({ x: 1, y: 1 }, false)
    await answer(null)

    expect(hovered()).toBeNull()
  })
})
