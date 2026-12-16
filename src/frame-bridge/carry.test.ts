import { afterEach, describe, expect, it } from 'vitest'

import type { FramePoint } from '@/shared/frame-bridge/messages'
import { ask, bridgedFrame, COPY_TAGS } from '@/test/frame-bridge'

const HASH = 'c'.repeat(64)
/** The first element of the body. Indices past the stamp and bridge: html 0, head 1, style 2, body 3. */
const FIRST = 4

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

async function mount(body: string, css = '') {
  iframe = await bridgedFrame(body, {
    hash: HASH,
    head: `<style>body{margin:0;font:16px/20px monospace}p{margin:0}${css}</style>`,
    style: 'display:block;width:400px;height:300px;border:0',
  })
  return iframe
}

/** Carries the element at `index` by a distance, the pointer at a point of the frame, answering where it draws. */
async function carry(
  frame: HTMLIFrameElement,
  by: FramePoint | undefined,
  at: FramePoint | null = { x: 390, y: 290 },
  index = FIRST,
) {
  const { reply } = await ask(frame, 'preview-move', {
    index,
    hash: HASH,
    at,
    by,
  })
  if ('error' in reply) throw new Error(reply.error)
  return reply.value?.measure.box ?? null
}

async function landing(
  frame: HTMLIFrameElement,
  by: FramePoint,
  index = FIRST,
  hash = HASH,
) {
  const { reply } = await ask(frame, 'lift-at', { index, hash, by })
  if ('error' in reply) throw new Error(reply.error)
  return reply.value
}

/** How the frame says a drag carries its first element, through the measure a selection follows. */
async function carriedAs(frame: HTMLIFrameElement, index = FIRST) {
  const { reply, close } = await ask(frame, 'measure', {
    hash: HASH,
    indexes: [index],
  })
  close()
  if ('error' in reply) throw new Error(reply.error)
  return reply.value?.[0]?.carriedAs ?? null
}

const topOf = (frame: HTMLIFrameElement, selector: string) =>
  frame.contentDocument?.querySelector(selector)?.getBoundingClientRect().top

describe('carrying an element out of the flow', () => {
  const TWO =
    '<div id="a" style="margin:10px;width:80px;height:40px"></div><div id="b" style="width:60px;height:30px"></div>'

  it('draws it as far as the pointer went, its siblings closing up', async () => {
    const frame = await mount(TWO)

    const box = await carry(frame, { x: 50, y: 70 })

    expect(box).toEqual({ x: 60, y: 80, width: 80, height: 40 })
    await expect.poll(() => topOf(frame, '#b')).toBe(0)
  })

  it('puts it back with its style as it was', async () => {
    const frame = await mount(TWO)
    const before = frame.contentDocument?.body.innerHTML
    await carry(frame, { x: 50, y: 70 })

    const box = await carry(frame, undefined, null)

    expect(box).toEqual({ x: 10, y: 10, width: 80, height: 40 })
    expect(frame.contentDocument?.body.innerHTML).toBe(before)
  })

  it('follows past the frame, where no point of it is under the pointer', async () => {
    const frame = await mount(TWO)

    expect(await carry(frame, { x: 500, y: 0 }, null)).toMatchObject({
      x: 510,
      y: 10,
    })
  })

  it('answers where it stands whatever holds it, so any container takes it', async () => {
    const frame = await mount(
      `<section style="position:relative;margin:20px;border:3px solid">${TWO}</section>`,
    )
    const drawn = await carry(frame, { x: 50, y: 70 }, undefined, FIRST + 1)

    const held = await landing(frame, { x: 50, y: 70 }, FIRST + 1)

    // Its own 10 px margin still pushes it off the point its offsets name.
    expect(held).toEqual({
      hash: HASH,
      parent: FIRST,
      x: (drawn?.x ?? 0) - 10,
      y: (drawn?.y ?? 0) - 10,
      // And off the far side's, where a mirrored container counts from.
      far: { x: (drawn?.x ?? 0) + 90, y: (drawn?.y ?? 0) + 50 },
      width: 80,
      height: 40,
    })
  })

  it('keeps the parent it closed up without, over the box that parent drew', async () => {
    const frame = await mount(
      '<main><section><div style="width:80px;height:100px"></div></section></main>',
    )
    const CHILD = FIRST + 2
    await carry(frame, { x: 30, y: 20 }, { x: 60, y: 80 }, CHILD)
    const parentAt = async (at: FramePoint) => {
      const { reply } = await ask(frame, 'gap-at', { at, carried: CHILD })
      return 'value' in reply ? reply.value?.gap.parent : reply.error
    }

    expect(await parentAt({ x: 60, y: 80 })).toBe(FIRST + 1)
    expect(await parentAt({ x: 60, y: 180 })).toBe(3)
  })

  it('answers where an Alt drag draws the copy, leaving the original in the flow', async () => {
    const frame = await mount(TWO)

    const held = await landing(frame, { x: 50, y: 70 })

    expect(held).toMatchObject({ x: 50, y: 70 })
    expect(topOf(frame, '#b')).toBe(60)
  })

  it.each([
    'position: relative',
    'backdrop-filter: blur(8px)',
    'filter: blur(0px)',
    'translate: 4px 0',
    'contain: layout',
    'will-change: transform',
  ])('answers the same landing out of a card with %s', async (anchors) => {
    const card = (style: string) =>
      `<section style="margin:20px;padding:10px;${style}"><div style="width:80px;height:40px"></div></section>`
    const plain = await landing(
      await mount(
        card(anchors.startsWith('translate') ? 'margin-left:24px' : ''),
      ),
      { x: 50, y: 70 },
      FIRST + 1,
    )
    iframe?.remove()

    const anchored = await mount(card(anchors))
    const drawn = await carry(anchored, { x: 50, y: 70 }, undefined, FIRST + 1)
    const held = await landing(anchored, { x: 50, y: 70 }, FIRST + 1)

    expect(held).toEqual(plain)
    expect(drawn).toMatchObject({ x: held?.x, y: held?.y })
  })

  it('draws past a card that crops its content', async () => {
    const frame = await mount(
      '<section style="position:relative;overflow:hidden;width:100px;height:60px"><div id="a" style="width:80px;height:40px"></div></section>',
    )

    await carry(frame, { x: 150, y: 150 }, { x: 190, y: 170 }, FIRST + 1)

    await expect
      .poll(() => frame.contentDocument?.elementFromPoint(190, 170)?.id)
      .toBe('a')
  })

  it('answers nothing on a page showing other bytes', async () => {
    const frame = await mount(TWO)

    expect(
      await landing(frame, { x: 1, y: 1 }, FIRST, 'd'.repeat(64)),
    ).toBeNull()
  })

  it('carries a block as wide as its parent at the width it drew', async () => {
    const frame = await mount('<div style="height:40px"></div>')

    expect(await carry(frame, { x: 5, y: 5 })).toMatchObject({ width: 400 })
  })

  it('hugs one line of text to its words, which stay under the pointer', async () => {
    const frame = await mount('<p style="text-align:center">Hi</p>')
    const words = document.createRange()
    const text = frame.contentDocument?.querySelector('p')?.firstChild
    if (!text) throw new Error('No text drawn')
    words.selectNodeContents(text)
    const { left } = words.getBoundingClientRect()

    const box = await carry(frame, { x: 10, y: 30 })

    expect(box?.x).toBe(Math.round(left + 10))
    expect(await landing(frame, { x: 10, y: 30 })).toMatchObject({
      line: 'nowrap',
    })
  })

  it('keeps wrapped text at its width', async () => {
    const frame = await mount(
      `<p style="width:100px">${'Doors open at eight '.repeat(3)}</p>`,
    )

    expect(await landing(frame, { x: 0, y: 0 })).toMatchObject({
      line: 'wrap',
      width: 100,
    })
  })
})

describe('carrying an element inside a flipped parent', () => {
  /** A 200 by 100 parent at 100, 50, holding an 80 by 40 child with a 10 px margin and one after it. */
  const flipped = (look: string, child = '') =>
    `<section style="position:absolute;left:100px;top:50px;width:200px;height:100px;${look}"><div id="a" style="margin:10px;width:80px;height:40px;${child}"></div><div></div></section>`

  it.each([
    ['across', 'scale:-1 1', { x: 210, y: 60 }],
    ['down', 'scale:1 -1', { x: 110, y: 100 }],
    ['both ways', 'scale:-1 -1', { x: 210, y: 100 }],
    ['across by a transform', 'transform:scaleX(-1)', { x: 210, y: 60 }],
  ])(
    'draws it as far as the pointer went in one flipped %s',
    async (_name, look, rests) => {
      const frame = await mount(flipped(look))

      const box = await carry(frame, { x: -30, y: 20 }, undefined, FIRST + 1)

      expect(box).toEqual({
        x: rests.x - 30,
        y: rests.y + 20,
        width: 80,
        height: 40,
      })
    },
  )

  it('answers the point each side of a container counts to, its margin past both', async () => {
    const frame = await mount(flipped('scale:-1 1'))

    expect(await landing(frame, { x: -30, y: 20 }, FIRST + 1)).toMatchObject({
      x: 170,
      y: 70,
      far: { x: 270, y: 130 },
    })
  })
})

describe('carrying a component copy', () => {
  it('draws it as far as the pointer went, in the box its place needs', async () => {
    const frame = await mount(`${COPY_TAGS}<fb-card></fb-card><div></div>`)

    const box = await carry(frame, { x: 50, y: 70 })

    expect(await carriedAs(frame)).toBe('free')
    expect(box).toEqual({ x: 50, y: 70, width: 80, height: 40 })
    expect(await landing(frame, { x: 50, y: 70 })).toEqual({
      hash: HASH,
      parent: FIRST - 1,
      x: 50,
      y: 70,
      far: { x: 130, y: 110 },
    })
  })

  it('puts it back as it was', async () => {
    const frame = await mount(`${COPY_TAGS}<fb-card></fb-card>`)
    const before = frame.contentDocument?.body.innerHTML
    await carry(frame, { x: 50, y: 70 })

    const box = await carry(frame, undefined, null)

    expect(box).toEqual({ x: 0, y: 0, width: 80, height: 40 })
    expect(frame.contentDocument?.body.innerHTML).toBe(before)
  })

  it('keeps the width of one whose main fills its parent', async () => {
    const frame = await mount(`${COPY_TAGS}<fb-fill></fb-fill>`)

    expect(await carry(frame, { x: 5, y: 5 })).toMatchObject({ width: 400 })
    expect(await landing(frame, { x: 5, y: 5 })).toMatchObject({ width: 400 })
  })

  it('follows the pointer from where a main holding its own place draws', async () => {
    const frame = await mount(`${COPY_TAGS}<fb-old></fb-old>`)

    expect(await carry(frame, { x: 10, y: 20 })).toEqual({
      x: 50,
      y: 80,
      width: 80,
      height: 40,
    })
    expect(await landing(frame, { x: 10, y: 20 })).toMatchObject({
      x: 10,
      y: 20,
    })
  })

  it('still carries one a placement left with no box', async () => {
    const frame = await mount(
      `${COPY_TAGS}<fb-card style="position:absolute;left:240px;top:270px"></fb-card>`,
    )

    expect(await carriedAs(frame)).toBe('free')
    expect(await carry(frame, { x: 50, y: 70 })).toMatchObject({ x: 50, y: 70 })
  })

  it.each([
    [
      'a wrapper drawing no box',
      '<div style="display:contents"><i></i></div>',
      FIRST,
    ],
    [
      'a table row',
      '<table><tbody><tr><td>x</td></tr></tbody></table>',
      FIRST + 2,
    ],
  ])('never lifts or places %s', async (_case, body, index) => {
    const frame = await mount(body)
    const before = frame.contentDocument?.body.innerHTML

    await carry(frame, { x: 50, y: 200 }, undefined, index)

    expect(await carriedAs(frame, index)).toBeNull()
    expect(frame.contentDocument?.body.innerHTML).toBe(before)
    expect(await landing(frame, { x: 50, y: 200 }, index)).toBeNull()
  })
})

describe('carrying a child of flex', () => {
  const CARD =
    '<section style="display:flex;width:200px;height:60px"><div id="a" style="width:80px"></div><div id="b" style="width:80px"></div></section>'
  const CHILD = FIRST + 1

  it('follows the pointer over a plain container outside it', async () => {
    const frame = await mount(CARD)

    const box = await carry(
      frame,
      { x: 100, y: 150 },
      { x: 140, y: 200 },
      CHILD,
    )

    expect(box).toEqual({ x: 100, y: 150, width: 80, height: 60 })
  })

  it('goes back among its siblings over its own container', async () => {
    const frame = await mount(CARD)
    await carry(frame, { x: 100, y: 150 }, { x: 140, y: 200 }, CHILD)

    const box = await carry(frame, { x: 110, y: 0 }, { x: 150, y: 20 }, CHILD)

    expect(box).toMatchObject({ x: 80, y: 0 })
    expect(
      frame.contentDocument?.querySelector<HTMLElement>('#a')?.style.position,
    ).toBe('')
  })

  it('stays in place over a gap of another flex container, whose line shows it', async () => {
    const frame = await mount(
      `${CARD}<footer style="display:flex;height:60px"><i style="width:50px"></i></footer>`,
    )

    const box = await carry(frame, { x: 20, y: 80 }, { x: 60, y: 90 }, CHILD)

    expect(box).toMatchObject({ x: 0, y: 0 })
  })
})

describe('how a drag carries an element', () => {
  it.each([
    ['a shape in the body', '<div></div>', FIRST, 'free'],
    ['a paragraph', '<p>Words</p>', FIRST, 'free'],
    ['a picture beside shapes', '<img alt=""><div></div>', FIRST, 'free'],
    ['a link on its own', '<a href="#">Link</a>', FIRST, 'free'],
    [
      'a link inside a paragraph',
      '<p>Read <a href="#">this</a></p>',
      FIRST + 1,
      'text',
    ],
    ['code filling a paragraph', '<p><code>run</code></p>', FIRST + 1, 'text'],
    [
      'a word beside words in a block',
      '<div>Words <b>bold</b></div>',
      FIRST + 1,
      'text',
    ],
    [
      'a button beside another',
      '<div><button>One</button> <button>Two</button></div>',
      FIRST + 1,
      'free',
    ],
    [
      'a badge beside a label',
      '<div><span>Label</span> <b style="display:inline-flex">3</b></div>',
      FIRST + 2,
      'free',
    ],
    [
      'a button inside a sentence',
      '<div>Press <button>Go</button> now</div>',
      FIRST + 1,
      'text',
    ],
    [
      'a child of flex',
      '<div style="display:flex"><i></i></div>',
      FIRST + 1,
      null,
    ],
    [
      'a child of grid',
      '<div style="display:grid"><i></i></div>',
      FIRST + 1,
      null,
    ],
    [
      'a copy drawn as a badge in a sentence',
      `${COPY_TAGS}<p>New <fb-chip></fb-chip></p>`,
      FIRST + 1,
      'text',
    ],
    ['a placed shape', '<div style="position:absolute"></div>', FIRST, null],
    [
      'a table row',
      '<table><tbody><tr><td>x</td></tr></tbody></table>',
      FIRST + 2,
      null,
    ],
  ])('reads %s', async (_case, body, index, as) => {
    expect(await carriedAs(await mount(body), index)).toBe(as)
  })

  it('never moves words out of their text', async () => {
    const frame = await mount('<p>Read <a href="#">this</a></p>')
    const before = frame.contentDocument?.body.innerHTML

    await carry(frame, { x: 50, y: 70 }, undefined, FIRST + 1)

    expect(frame.contentDocument?.body.innerHTML).toBe(before)
  })
})

describe('where the children of a removed container stand', () => {
  async function placesOf(body: string, index = FIRST) {
    const frame = await mount(body)
    const before = frame.contentDocument?.body.innerHTML
    const { reply } = await ask(frame, 'unwrap-places', { index, hash: HASH })
    expect(frame.contentDocument?.body.innerHTML).toBe(before)
    return 'value' in reply ? reply.value : reply.error
  }

  const AT = 'position:absolute;left:60px;top:120px'
  const ROW =
    '<div style="width:40px;height:30px"></div><div style="width:50px;height:30px"></div>'

  it('counts the container’s border, padding, and margin, and each child’s size', async () => {
    const places = await placesOf(
      `<main style="${AT};display:flex;gap:10px;margin:2px;border:3px solid;padding:5px">${ROW}</main>`,
    )

    expect(places).toEqual([
      { index: FIRST + 1, left: 70, top: 130, width: 40, height: 30 },
      { index: FIRST + 2, left: 120, top: 130, width: 50, height: 30 },
    ])
  })

  it('shifts a placed child’s own offsets and leaves its size to its file', async () => {
    const places = await placesOf(
      `<main style="${AT};width:200px;height:80px;border:3px solid"><i style="position:absolute;left:10px;top:20px;width:9px"></i></main>`,
    )

    expect(places).toEqual([{ index: FIRST + 1, left: 73, top: 143 }])
  })

  it.each([
    [
      'both sides of an inset',
      'inset:10px',
      { left: 70, top: 130, width: 180, height: 80 },
    ],
    [
      'a percentage',
      'left:10px;top:10px;width:50%;height:50%',
      { left: 70, top: 130, width: 100, height: 50 },
    ],
    [
      'a percentage limit on a length',
      'left:10px;top:10px;width:300px;max-width:100%;height:20px',
      { left: 70, top: 130, width: 200 },
    ],
  ])(
    'sends the size a placed child takes from the container by %s',
    async (_case, style, place) => {
      const places = await placesOf(
        `<main style="${AT};width:200px;height:100px"><i style="position:absolute;${style}"><b></b></i></main>`,
      )

      expect(places).toEqual([{ index: FIRST + 1, ...place }])
    },
  )

  it('keeps the lines a container wraps a placed child’s text on', async () => {
    const places = await placesOf(
      `<main style="${AT};width:60px;height:80px"><p style="position:absolute;left:0;top:0">Doors open at eight</p></main>`,
    )

    expect(places).toMatchObject([{ width: 60, line: 'wrap' }])
  })

  it('reads a child copy with no box of its own where it draws, not at its offsets', async () => {
    const places = await placesOf(
      `<main style="${AT};width:200px;height:80px"><fb-card style="position:absolute;left:10px;top:10px"></fb-card></main>${COPY_TAGS}`,
    )

    expect(places).toEqual([{ index: FIRST + 1, left: 60, top: 120 }])
  })

  it('keeps a line of text on its line', async () => {
    const places = await placesOf(`<main style="${AT}"><p>Hi there</p></main>`)

    expect(places).toEqual([
      { index: FIRST + 1, left: 60, top: 120, line: 'nowrap' },
    ])
  })

  it.each([
    ['turned', 'rotate:30deg'],
    ['flipped', 'scale:-1 1'],
    ['turned by a transform', 'transform:rotate(30deg)'],
  ])('reads a container %s as it stands unturned', async (_case, look) => {
    const places = await placesOf(
      `<main style="${AT};display:flex;${look}">${ROW}</main>`,
    )

    expect(places).toMatchObject([
      { left: 60, top: 120 },
      { left: 100, top: 120 },
    ])
  })

  it('counts each place from the mirrored side under a flipped parent', async () => {
    const outer = (inner: string) =>
      `<section style="position:absolute;left:0;top:0;width:400px;height:300px;scale:-1 1">${inner}</section>`
    const places = await placesOf(
      outer(
        `<main style="${AT};border:3px solid">${ROW}<i style="position:absolute;left:10px;top:20px;width:9px"></i></main>`,
      ),
      FIRST + 1,
    )

    expect(places).toEqual([
      { index: FIRST + 2, left: 63, top: 123, width: 40, height: 30 },
      { index: FIRST + 3, left: 63, top: 153, width: 50, height: 30 },
      { index: FIRST + 4, left: 73, top: 143 },
    ])
  })

  it('keeps the shift that centers a container', async () => {
    const places = await placesOf(
      `<main style="position:absolute;left:200px;top:100px;display:flex;transform:translate(-50%, -50%)">${ROW}</main>`,
    )

    expect(places).toMatchObject([
      { left: 155, top: 85 },
      { left: 195, top: 85 },
    ])
  })

  it.each([
    ['a container in the flow', `<main>${ROW}</main>`, FIRST],
    [
      'a container flex lays out around',
      `<section style="display:flex;position:relative"><main style="${AT}">${ROW}</main></section>`,
      FIRST + 1,
    ],
  ])('answers none for %s, whose children join it', async (_c, body, index) => {
    expect(await placesOf(body, index)).toEqual([])
  })
})
