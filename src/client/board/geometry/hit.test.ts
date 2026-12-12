import { describe, expect, it } from 'vitest'

import { frameOf } from '@/test/board'

import {
  cornerAt,
  cornerCursor,
  frameAt,
  framesIn,
  ghostAt,
  handleAt,
  handleCursor,
  onOutline,
  ROTATE_CURSOR,
  rotateAt,
  selectedElementBox,
  selectedElementBoxes,
  selectedGroupBox,
} from './hit'

const BACK = frameOf('back', {
  box: { x: 0, y: 0, width: 400, height: 300 },
  order: 0,
})
const FRONT = frameOf('front', {
  box: { x: 200, y: 100, width: 400, height: 300 },
  order: 1,
})
const HIDDEN = frameOf('hidden', {
  box: { x: 0, y: 0, width: 800, height: 800 },
  order: 2,
  hidden: true,
})

describe('frameAt', () => {
  it('answers the topmost frame where two overlap', () => {
    expect(frameAt([BACK, FRONT], { x: 300, y: 200 }, 1)?.name).toBe('front')
  })

  it('answers the frame beneath where only it sits', () => {
    expect(frameAt([BACK, FRONT], { x: 50, y: 50 }, 1)?.name).toBe('back')
  })

  it('counts the label strip above a frame as the frame', () => {
    expect(frameAt([BACK], { x: 10, y: -15 }, 1)?.name).toBe('back')
  })

  it('answers the frame for a point on a linked width it draws', () => {
    const linked = { ...BACK, widths: [{ width: 200, height: 500 }] }

    expect(frameAt([linked], { x: 500, y: 450 }, 1)?.name).toBe('back')
  })

  it('answers no frame in the gap before its linked width', () => {
    const linked = { ...BACK, widths: [{ width: 200, height: 500 }] }

    expect(frameAt([linked], { x: 440, y: 100 }, 1)).toBeNull()
  })

  it('answers a linked width where its body moved it, and nothing where it stood bare', () => {
    const shown = {
      ...BACK,
      device: 'phone' as const,
      showDevice: true,
      widths: [{ width: 834, height: 1194 }],
    }

    expect(frameAt([shown], { x: 1350, y: 100 }, 1)?.name).toBe('back')
    expect(frameAt([shown], { x: 500, y: 100 }, 1)).toBeNull()
  })

  it('keeps the strip its screen height when zoomed out', () => {
    expect(frameAt([BACK], { x: 10, y: -60 }, 0.25)?.name).toBe('back')
  })

  it('answers nothing above the strip', () => {
    expect(frameAt([BACK], { x: 10, y: -25 }, 1)).toBeNull()
  })

  it('never hits a hidden frame', () => {
    expect(frameAt([BACK, HIDDEN], { x: 700, y: 700 }, 1)).toBeNull()
  })
})

describe('cornerAt', () => {
  const BOUNDS = { x: 100, y: 100, width: 200, height: 100 }

  it.each([
    [{ x: 104, y: 97 }, 'nw'],
    [{ x: 300, y: 100 }, 'ne'],
    [{ x: 95, y: 205 }, 'sw'],
    [{ x: 302, y: 199 }, 'se'],
  ] as const)('takes the handle in reach of %o', (point, corner) => {
    expect(cornerAt(BOUNDS, point, 1)).toBe(corner)
  })

  it('answers nothing along an edge away from the corners', () => {
    expect(cornerAt(BOUNDS, { x: 200, y: 100 }, 1)).toBeNull()
  })

  it('keeps the reach its screen size when zoomed out', () => {
    expect(cornerAt(BOUNDS, { x: 120, y: 80 }, 0.25)).toBe('nw')
  })
})

describe('rotateAt', () => {
  const BOUNDS = { x: 100, y: 100, width: 200, height: 100 }

  it.each([
    [{ x: 90, y: 90 }, 'nw'],
    [{ x: 315, y: 85 }, 'ne'],
    [{ x: 85, y: 210 }, 'sw'],
    [{ x: 308, y: 220 }, 'se'],
    [{ x: 290, y: 88 }, 'ne'],
  ] as const)('takes the corner a turn starts from at %o', (point, corner) => {
    expect(rotateAt(BOUNDS, point, 1)).toBe(corner)
  })

  it('answers nothing within the resize reach or past 20 px', () => {
    expect(rotateAt(BOUNDS, { x: 304, y: 204 }, 1)).toBeNull()
    expect(rotateAt(BOUNDS, { x: 325, y: 200 }, 1)).toBeNull()
    expect(rotateAt(BOUNDS, { x: 200, y: 90 }, 1)).toBeNull()
  })

  it('answers nothing inside the box', () => {
    expect(rotateAt(BOUNDS, { x: 290, y: 190 }, 1)).toBeNull()
  })

  it('reads its reach in screen pixels', () => {
    expect(rotateAt(BOUNDS, { x: 311, y: 211 }, 2)).toBeNull()
    expect(rotateAt(BOUNDS, { x: 305, y: 205 }, 2)).toBe('se')
  })

  it('draws a cursor the browser can fall back from', () => {
    expect(ROTATE_CURSOR).toMatch(
      /^url\("data:image\/svg\+xml,.+"\) 12 12, crosshair$/,
    )
  })
})

describe('handleAt', () => {
  const BOUNDS = { x: 100, y: 100, width: 200, height: 100 }

  it.each([
    [{ x: 200, y: 103 }, 'n'],
    [{ x: 200, y: 197 }, 's'],
    [{ x: 97, y: 150 }, 'w'],
    [{ x: 303, y: 150 }, 'e'],
    [{ x: 104, y: 97 }, 'nw'],
    [{ x: 302, y: 199 }, 'se'],
  ] as const)('takes the handle in reach of %o', (point, handle) => {
    expect(handleAt(BOUNDS, point, 1)).toBe(handle)
  })

  it('answers nothing past the 8 px zone across an edge', () => {
    expect(handleAt(BOUNDS, { x: 200, y: 106 }, 1)).toBeNull()
    expect(handleAt(BOUNDS, { x: 200, y: 150 }, 1)).toBeNull()
  })

  it('keeps the edges and corners of a 10 px tall element apart', () => {
    const thin = { x: 100, y: 100, width: 200, height: 10 }

    expect(handleAt(thin, { x: 300, y: 105 }, 1)).toBe('e')
    expect(handleAt(thin, { x: 300, y: 100 }, 1)).toBe('ne')
    expect(handleAt(thin, { x: 200, y: 101 }, 1)).toBe('n')
    expect(handleAt(thin, { x: 200, y: 109 }, 1)).toBe('s')
  })
})

describe('handleCursor', () => {
  it.each([
    ['n', 'ns-resize'],
    ['s', 'ns-resize'],
    ['e', 'ew-resize'],
    ['w', 'ew-resize'],
    ['nw', 'nwse-resize'],
    ['ne', 'nesw-resize'],
  ] as const)('points the %s handle along its axis', (handle, cursor) => {
    expect(handleCursor(handle)).toBe(cursor)
  })
})

describe('cornerCursor', () => {
  it.each([
    ['nw', 'nwse-resize'],
    ['se', 'nwse-resize'],
    ['ne', 'nesw-resize'],
    ['sw', 'nesw-resize'],
  ] as const)('points the %s corner along its diagonal', (corner, cursor) => {
    expect(cornerCursor(corner)).toBe(cursor)
  })
})

describe('onOutline', () => {
  const BOX = { x: 100, y: 100, width: 200, height: 100 }

  it.each([
    [{ x: 200, y: 97 }, 'the top edge'],
    [{ x: 304, y: 150 }, 'the right edge'],
    [{ x: 200, y: 203 }, 'the bottom edge'],
    [{ x: 96, y: 150 }, 'the left edge'],
    [{ x: 95, y: 95 }, 'a corner mark'],
  ] as const)('answers true at %o, on %s', (point, _edge) => {
    expect(onOutline(BOX, point, 1)).toBe(true)
  })

  it('answers false inside the box away from its edges', () => {
    expect(onOutline(BOX, { x: 200, y: 150 }, 1)).toBe(false)
  })

  it('answers false beside an edge past the box’s ends', () => {
    expect(onOutline(BOX, { x: 400, y: 100 }, 1)).toBe(false)
  })

  it('keeps the reach its screen size when zoomed out', () => {
    expect(onOutline(BOX, { x: 200, y: 80 }, 0.25)).toBe(true)
  })
})

describe('framesIn', () => {
  it('answers every shown frame the rectangle touches', () => {
    const touched = framesIn([BACK, FRONT, HIDDEN], {
      x: 350,
      y: 50,
      width: 100,
      height: 100,
    })

    expect(touched.map((frame) => frame.name)).toEqual(['back', 'front'])
  })

  it('answers a frame whose linked width alone the rectangle touches', () => {
    const linked = { ...BACK, widths: [{ width: 200, height: 500 }] }

    const touched = framesIn([linked], {
      x: 550,
      y: 400,
      width: 20,
      height: 20,
    })

    expect(touched.map((frame) => frame.name)).toEqual(['back'])
  })

  it('answers nothing for a rectangle over empty canvas', () => {
    expect(
      framesIn([BACK, FRONT], { x: 700, y: 700, width: 50, height: 50 }),
    ).toEqual([])
  })
})

describe('a locked selection', () => {
  const layerOf = (markup: string) => {
    const layer = document.createElement('div')
    layer.innerHTML = markup
    return layer
  }
  const outline = (index: number, locked = '') =>
    `<i data-element-selection data-element-index="${index}" ${locked} style="left:0;top:0;width:10px;height:10px"></i>`

  it('takes no press on its outline', () => {
    const layer = layerOf(outline(4, 'data-element-locked'))

    expect(selectedElementBox(layer)).toBeNull()
  })

  it('leaves the outlines of those selected beside it', () => {
    const layer = layerOf(outline(4, 'data-element-locked') + outline(5))

    expect(selectedElementBoxes(layer).map(({ index }) => index)).toEqual([5])
  })

  it('takes no press on the box around a group holding one', () => {
    const layer = layerOf(
      '<i data-element-group data-element-locked style="left:0;top:0;width:10px;height:10px"></i>',
    )

    expect(selectedGroupBox(layer)).toBeNull()
  })
})

describe('ghostAt', () => {
  const HASH = 'a'.repeat(64)

  /** A layer drawing BACK's element 4 as a ghost at a canvas box running past its right edge. */
  function layerWithGhost() {
    const layer = document.createElement('div')
    const ghost = document.createElement('div')
    Object.assign(ghost.dataset, {
      elementGhost: '',
      ghostFrame: BACK.ref,
      ghostIndex: '4',
      ghostHash: HASH,
    })
    Object.assign(ghost.style, {
      left: '350px',
      top: '20px',
      width: '100px',
      height: '50px',
    })
    layer.append(ghost)
    return layer
  }

  it('answers the element whose ghost sits under the point, past the frame, with its box', () => {
    expect(ghostAt(layerWithGhost(), [BACK], { x: 420, y: 40 })).toEqual({
      key: { frame: BACK.ref, index: 4, hash: HASH },
      box: { x: 350, y: 20, width: 100, height: 50 },
    })
  })

  it('leaves a point inside the frame to the frame', () => {
    expect(ghostAt(layerWithGhost(), [BACK], { x: 380, y: 40 })).toBeNull()
  })

  it('answers nothing beside the ghost', () => {
    expect(ghostAt(layerWithGhost(), [BACK], { x: 420, y: 90 })).toBeNull()
  })
})
