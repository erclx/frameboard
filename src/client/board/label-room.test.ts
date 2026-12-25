import { describe, expect, it } from 'vitest'

import {
  foldRooms,
  labelRoom,
  markCrowded,
  markFolded,
  markHovered,
} from './label-room'

const at = (ref: string, x: number, y: number, width = 100, height = 100) => ({
  ref,
  box: { x, y, width, height },
})

describe('labelRoom', () => {
  it('measures the gap up to a frame stacked above', () => {
    const rooms = labelRoom([at('top', 0, 0), at('below', 0, 180)])

    expect(rooms.get('below')).toBe(80)
  })

  it('takes the nearest of several frames above', () => {
    const rooms = labelRoom([
      at('far', 0, 0),
      at('near', 50, 150),
      at('below', 0, 300),
    ])

    expect(rooms.get('below')).toBe(50)
  })

  it('counts a frame above that overlaps across in part', () => {
    const rooms = labelRoom([at('offset', 90, 0), at('below', 0, 140)])

    expect(rooms.get('below')).toBe(40)
  })

  it('leaves a frame beside the column out', () => {
    const rooms = labelRoom([at('beside', 120, 0), at('below', 0, 140)])

    expect(rooms.get('below')).toBe(Infinity)
  })

  it('gives a lone frame unbounded room', () => {
    expect(labelRoom([at('lone', 0, 0)]).get('lone')).toBe(Infinity)
  })

  it('gives no room under a frame overlapping its top', () => {
    const rooms = labelRoom([at('over', 0, 0), at('under', 20, 60)])

    expect(rooms.get('under')).toBe(0)
  })
})

function layerOf(...refs: string[]): HTMLElement {
  const layer = document.createElement('div')
  for (const ref of refs) {
    const element = document.createElement('div')
    element.dataset.frame = ref
    layer.append(element)
  }
  return layer
}

const marked = (layer: HTMLElement, attribute: string) =>
  [...layer.querySelectorAll<HTMLElement>(`[${attribute}]`)].map(
    (element) => element.dataset.frame,
  )

describe('markCrowded', () => {
  const rooms = new Map([
    ['top', Infinity],
    ['below', 80],
  ])

  it('marks a frame whose gap is shorter than the label at the zoom', () => {
    const layer = layerOf('top', 'below')

    markCrowded(layer, rooms, 0.19)

    expect(marked(layer, 'data-label-crowded')).toEqual(['below'])
  })

  it('clears the mark once the zoom gives the label room', () => {
    const layer = layerOf('top', 'below')
    markCrowded(layer, rooms, 0.19)

    markCrowded(layer, rooms, 1)

    expect(marked(layer, 'data-label-crowded')).toEqual([])
  })
})

describe('markHovered', () => {
  it('moves the hover mark to the frame under the pointer', () => {
    const layer = layerOf('a', 'b')
    markHovered(layer, 'a')

    markHovered(layer, 'b')

    expect(marked(layer, 'data-label-hover')).toEqual(['b'])
  })

  it('marks the ribbon part a frame folded into along with the frame', () => {
    const layer = layerOf('a', 'b')
    const fold = document.createElement('span')
    fold.dataset.ribbonFold = 'b'
    layer.append(fold)

    markHovered(layer, 'b')
    const marks = [fold.hasAttribute('data-label-hover')]
    markHovered(layer, 'a')
    marks.push(fold.hasAttribute('data-label-hover'))

    expect(marks).toEqual([true, false])
  })
})

const member = (
  ref: string,
  y: number,
  extra: { showDevice?: boolean; device?: 'laptop' } = {},
) => ({
  ref,
  name: ref,
  box: { x: 100, y, width: 1280, height: 800 },
  widths: [],
  ...extra,
})

const holding = (
  name: string,
  y: number,
  frames: string[],
  tone: 'picked' | null = 'picked',
) => ({ name, tone, frames, box: { x: 0, y, width: 2000, height: 2000 } })

describe('foldRooms', () => {
  it('measures the room from the section edge down to its frame', () => {
    const folds = foldRooms(
      [member('hero', 200)],
      [holding('flow', 0, ['hero'])],
    )

    expect(folds.get('hero')).toEqual({ section: 'flow', room: 200 })
  })

  it('measures to the top of a device body, where the label sits', () => {
    const folds = foldRooms(
      [member('hero', 200, { showDevice: true, device: 'laptop' })],
      [holding('flow', 0, ['hero'])],
    )

    expect(folds.get('hero')?.room).toBeLessThan(200)
  })

  it('measures a frame in a section with no tone, whose strip carries it too', () => {
    const folds = foldRooms(
      [member('hero', 200)],
      [holding('flow', 0, ['hero'], null)],
    )

    expect(folds.get('hero')).toEqual({ section: 'flow', room: 200 })
  })

  it('leaves out a frame no section holds', () => {
    const folds = foldRooms([member('hero', 200)], [holding('flow', 0, [])])

    expect(folds.has('hero')).toBe(false)
  })
})

describe('markFolded', () => {
  const folds = new Map([
    ['hero', { section: 'flow', room: 200 }],
    ['menu', { section: 'flow', room: 400 }],
  ])

  it('folds a label whose room inside the section is under its height', () => {
    const layer = layerOf('hero', 'menu')

    const held = markFolded(layer, folds, 0.08)

    expect([held, marked(layer, 'data-label-folded')]).toEqual([
      { flow: ['hero'] },
      ['hero'],
    ])
    expect(
      layer.querySelector<HTMLElement>('[data-label-folded]')?.dataset,
    ).toMatchObject({ labelFolded: 'alone' })
  })

  it('marks each label shared once several fold into one ribbon', () => {
    const layer = layerOf('hero', 'menu')

    const held = markFolded(layer, folds, 0.04)

    expect(held).toEqual({ flow: ['hero', 'menu'] })
    expect(
      [...layer.querySelectorAll<HTMLElement>('[data-label-folded]')].map(
        (element) => element.dataset.labelFolded,
      ),
    ).toEqual(['shared', 'shared'])
  })

  it('unfolds every label once the zoom gives it room', () => {
    const layer = layerOf('hero', 'menu')
    markFolded(layer, folds, 0.04)

    const held = markFolded(layer, folds, 1)

    expect([held, marked(layer, 'data-label-folded')]).toEqual([{}, []])
  })
})
