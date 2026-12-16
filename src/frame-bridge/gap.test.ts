import { afterEach, describe, expect, it } from 'vitest'

import type { FramePoint } from '@/shared/frame-bridge/messages'
import { ask, bridgedFrame, COPY_TAGS } from '@/test/frame-bridge'

const HASH = 'c'.repeat(64)

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

/** A 400 by 300 live frame showing `body`, once it has loaded. */
async function mount(body: string): Promise<HTMLIFrameElement> {
  iframe = await bridgedFrame(body, {
    hash: HASH,
    head: '<style>body{margin:0}div{height:40px}</style>',
    style: 'display:block;width:400px;height:300px;border:0',
  })
  return iframe
}

/** The gap the frame answers under a point, or for a carried element the gap it moves to. */
async function gapAt(
  frame: HTMLIFrameElement,
  at: FramePoint,
  carried?: number,
) {
  const asked = await ask(
    frame,
    'gap-at',
    carried === undefined ? { at } : { at, carried },
  )
  return 'value' in asked.reply ? (asked.reply.value?.gap ?? null) : undefined
}

// Indices past the injected stamp and bridge: html 0, head 1, style 2, body 3, then the body's own elements from 4.

describe('gap-at', () => {
  it('should read a column of blocks along y, before the child below the point', async () => {
    const frame = await mount(
      '<main style="padding:10px"><div></div><div></div></main>',
    )

    // The first div spans y 10 to 50, so 45 is past its middle.
    expect(await gapAt(frame, { x: 100, y: 45 })).toEqual({
      parent: 4,
      before: 6,
      row: false,
      flow: false,
      origin: { x: 0, y: 0 },
      room: 380,
      line: { x: 10, y: 50, width: 380, height: 0 },
    })
  })

  it('should read a flex row along x, between the two children', async () => {
    const frame = await mount(
      '<main style="display:flex;height:100px"><div style="width:100px"></div><div style="width:100px"></div></main>',
    )

    expect(await gapAt(frame, { x: 120, y: 20 })).toEqual({
      parent: 4,
      before: 6,
      row: true,
      flow: true,
      origin: { x: 0, y: 0 },
      room: 400,
      line: { x: 100, y: 0, width: 0, height: 40 },
    })
  })

  it('should read a reversed row from the right', async () => {
    const frame = await mount(
      '<main style="display:flex;flex-direction:row-reverse"><div style="width:100px"></div><div style="width:100px"></div></main>',
    )

    // The first child draws at x 300 to 400, so 330 sits on its left, after it in the file.
    expect(await gapAt(frame, { x: 330, y: 20 })).toMatchObject({
      before: 6,
      row: true,
      line: { x: 300 },
    })
  })

  it('should read a mirrored row from the right, answering the axis', async () => {
    const frame = await mount(
      '<main style="display:flex;scale:-1 1"><div style="width:100px"></div><div style="width:100px"></div></main>',
    )

    // The first child draws at x 300 to 400, so 330 sits on its left, after it in the file.
    expect(await gapAt(frame, { x: 330, y: 20 })).toMatchObject({
      before: 6,
      mirrored: { x: true, y: false },
      line: { x: 300 },
    })
  })

  it.each([
    ['across', 'scale:-1 1', '', { x: 297, y: 53 }, { x: true, y: false }],
    ['down', 'scale:1 -1', '', { x: 103, y: 147 }, { x: false, y: true }],
    [
      'across inside one flipped both ways',
      'scale:-1 1',
      'scale:-1 -1',
      { x: 103, y: 247 },
      { x: false, y: true },
    ],
  ])(
    'should count a container flipped %s from the side its offsets do',
    async (_name, look, outer, origin, mirrored) => {
      const frame = await mount(
        `<section style="position:absolute;inset:0;width:400px;height:300px;${outer}"><main style="position:absolute;left:100px;top:50px;width:200px;height:100px;box-sizing:border-box;border:3px solid;${look}"><div></div></main></section>`,
      )
      const at = outer ? { x: 200, y: 200 } : { x: 200, y: 100 }

      expect(await gapAt(frame, at)).toMatchObject({
        parent: 5,
        origin,
        mirrored,
      })
    },
  )

  it('should answer no axis inside two flips that cancel', async () => {
    const frame = await mount(
      '<section style="scale:-1 1"><main style="scale:-1 1"><div></div><div></div></main></section>',
    )

    expect(await gapAt(frame, { x: 100, y: 45 })).not.toHaveProperty('mirrored')
  })

  it('should read a grid along x', async () => {
    const frame = await mount(
      '<main style="display:grid;grid-template-columns:100px 100px"><div></div><div></div></main>',
    )

    expect(await gapAt(frame, { x: 120, y: 20 })).toMatchObject({
      parent: 4,
      before: 6,
      row: true,
    })
  })

  it('should take the parent of an element holding text, beside it', async () => {
    const frame = await mount(
      '<section><h1 style="margin:0;height:40px">Title</h1><h2 style="margin:0;height:40px">Sub</h2></section>',
    )

    // On the h1's lower half, so the gap is between the h1 and the h2.
    expect(await gapAt(frame, { x: 20, y: 30 })).toMatchObject({
      parent: 4,
      before: 6,
      row: false,
    })
  })

  it('should take the block around an inline element', async () => {
    const frame = await mount(
      '<section><p style="margin:0">Hi <code>there</code></p></section>',
    )
    const code = frame.contentDocument
      ?.querySelector('code')
      ?.getBoundingClientRect()
    if (!code) throw new Error('No code drawn.')

    expect(
      await gapAt(frame, { x: code.left + 2, y: code.top + 2 }),
    ).toMatchObject({
      parent: 4,
      before: 5,
    })
  })

  it('should land at the end of the body below its content', async () => {
    const frame = await mount('<div></div>')

    expect(await gapAt(frame, { x: 100, y: 200 })).toEqual({
      parent: 3,
      before: null,
      row: false,
      flow: false,
      origin: { x: 0, y: 0 },
      room: 400,
      line: { x: 0, y: 40, width: 400, height: 0 },
    })
  })

  it('should land behind a locked container that holds elements', async () => {
    const frame = await mount(
      '<section style="height:100px"><div></div></section><main data-locked="" style="position:absolute;inset:0"><div></div></main>',
    )

    expect(await gapAt(frame, { x: 100, y: 60 })).toMatchObject({
      parent: 4,
      before: null,
    })
  })

  it('should land beside an empty box rather than inside it', async () => {
    const frame = await mount(
      '<main><div style="height:100px"></div><div></div></main>',
    )

    // On the first box's upper half, so the gap is ahead of it.
    expect(await gapAt(frame, { x: 100, y: 20 })).toEqual({
      parent: 4,
      before: 5,
      row: false,
      flow: false,
      origin: { x: 0, y: 0 },
      room: 400,
      line: { x: 0, y: 0, width: 400, height: 0 },
    })
  })

  it('should land a text inside an empty shape, marked nested', async () => {
    const frame = await mount(
      '<main><div style="width:100px;height:100px;background:gray"></div></main>',
    )

    const asked = await ask(frame, 'gap-at', {
      at: { x: 50, y: 50 },
      nests: true,
    })

    expect(asked.reply).toMatchObject({
      value: { gap: { parent: 5, before: null, nested: true } },
    })
  })

  it('should land a shape tool point beside an empty shape, never nested', async () => {
    const frame = await mount(
      '<main><div style="width:100px;height:100px;background:gray"></div></main>',
    )

    const gap = await gapAt(frame, { x: 50, y: 70 })

    expect(gap).toMatchObject({ parent: 4, before: null })
    expect(gap).not.toHaveProperty('nested')
  })

  it('should land a text beside an empty inline box, which holds no block', async () => {
    const frame = await mount(
      '<main><span style="display:inline-block;width:100px;height:100px"></span></main>',
    )

    const asked = await ask(frame, 'gap-at', {
      at: { x: 50, y: 50 },
      nests: true,
    })

    expect(asked.reply).toMatchObject({ value: { gap: { parent: 4 } } })
  })

  it('should count a body placement from the document origin, past the scroll', async () => {
    const frame = await mount('<div style="height:1000px"></div>')
    frame.contentWindow?.scrollTo(0, 120)

    expect(await gapAt(frame, { x: 100, y: 20 })).toMatchObject({
      parent: 3,
      origin: { x: 0, y: -120 },
    })
  })

  it('should count a placement in a container from inside its border', async () => {
    const frame = await mount(
      '<main style="margin:30px 0 0 20px;border:4px solid;padding:10px"><div></div></main>',
    )

    expect(await gapAt(frame, { x: 100, y: 60 })).toMatchObject({
      parent: 4,
      origin: { x: 24, y: 34 },
    })
  })

  it('should read a grid as a flow a placed element joins', async () => {
    const frame = await mount('<main style="display:grid"><div></div></main>')

    expect(await gapAt(frame, { x: 100, y: 20 })).toMatchObject({ flow: true })
  })

  it('should land in an empty body at its top', async () => {
    const frame = await mount('')

    expect(await gapAt(frame, { x: 100, y: 100 })).toEqual({
      parent: 3,
      before: null,
      row: false,
      flow: false,
      origin: { x: 0, y: 0 },
      room: 400,
      line: { x: 0, y: 0, width: 400, height: 0 },
    })
  })
})

describe('gap-at for a second Text', () => {
  const CENTERED = 'display:flex;align-items:center;justify-content:center'

  /** The gap the Text tool reads near the edge of a 200 by 100 container, off any words it holds. */
  async function textGap(body: string) {
    const asked = await ask(await mount(body), 'gap-at', {
      at: { x: 190, y: 90 },
      nests: true,
    })
    return 'value' in asked.reply ? asked.reply.value?.gap : undefined
  }
  const shape = (style: string, held = '<p style="margin:0">One</p>') =>
    `<div style="width:200px;height:100px;${style}">${held}</div>`

  it.each([
    ['the three declarations alone', CENTERED],
    [
      'a look, a place, and a flip beside them',
      `position:relative;background:gray;border-radius:8px;padding:4px;scale:-1 1;${CENTERED}`,
    ],
  ])('lands free in a shape centered by %s', async (_name, style) => {
    expect(await textGap(shape(style))).toMatchObject({
      parent: 4,
      flow: false,
    })
  })

  it('lands free past a second Text that already did', async () => {
    const free = '<p style="position:absolute;left:0;top:0;margin:0">Two</p>'

    expect(
      await textGap(shape(CENTERED, `<p style="margin:0">One</p>${free}`)),
    ).toMatchObject({ flow: false })
  })

  it.each([
    ['a gap', `${CENTERED};gap:8px`],
    ['a direction', `${CENTERED};flex-direction:column`],
    ['a wrap', `${CENTERED};flex-wrap:wrap`],
    ['another alignment', 'display:flex;align-items:center'],
  ])('joins the flow of a container laid out with %s', async (_name, style) => {
    expect(await textGap(shape(style))).toMatchObject({ flow: true })
  })

  it.each([
    ['an icon', '<svg width="20" height="20"></svg>'],
    ['two texts', '<p style="margin:0">One</p><p style="margin:0">Two</p>'],
  ])('joins the flow of a shape centering %s', async (_name, held) => {
    expect(await textGap(shape(CENTERED, held))).toMatchObject({ flow: true })
  })

  it('leaves a shape or a file joining the row it centers', async () => {
    const frame = await mount(shape(CENTERED))

    expect(await gapAt(frame, { x: 190, y: 90 })).toMatchObject({ flow: true })
  })
})

describe('gap-at for a carried element', () => {
  it('answers the gap it would move to, with the hash it was read at', async () => {
    const frame = await mount('<div></div><div></div><div></div>')

    const asked = await ask(frame, 'gap-at', {
      // On the third div's upper half, so the gap is ahead of it.
      at: { x: 100, y: 90 },
      carried: 4,
    })

    expect(asked.reply).toMatchObject({
      value: { hash: HASH, gap: { parent: 3, before: 6 } },
    })
  })

  it('moves to the gap behind a locked container, never into it', async () => {
    const frame = await mount(
      '<div></div><div></div><main data-locked="" style="position:absolute;inset:0"><div></div></main>',
    )

    // On the second div's lower half, under the locked container.
    expect(await gapAt(frame, { x: 100, y: 75 }, 4)).toMatchObject({
      parent: 3,
    })
  })

  it('moves beside an empty shape from its outer quarter', async () => {
    const frame = await mount(
      '<p>Hi</p><div style="width:100px;height:100px;background:gray"></div>',
    )
    const shape = frame.contentDocument
      ?.querySelector('div')
      ?.getBoundingClientRect()
    if (!shape) throw new Error('No shape drawn.')

    const gap = await gapAt(frame, { x: 50, y: shape.bottom - 10 }, 4)

    expect(gap).toMatchObject({ parent: 3, before: null })
    expect(gap).not.toHaveProperty('nested')
  })

  it('moves a flex child into an empty shape under the point, nested', async () => {
    const frame = await mount(
      '<main style="display:flex;flex-direction:column"><p>Hi</p><div style="width:100px;height:100px;flex:none;background:gray"></div></main>',
    )

    // Below the paragraph, on the shape.
    expect(await gapAt(frame, { x: 50, y: 100 }, 5)).toMatchObject({
      parent: 6,
      before: null,
      nested: true,
    })
  })

  it('answers null where the move would leave a flex child in place', async () => {
    const frame = await mount(
      '<main style="display:flex"><div style="width:100px"></div><div style="width:100px"></div></main>',
    )

    expect(await gapAt(frame, { x: 20, y: 10 }, 5)).toBeNull()
  })

  it('answers null for a move of a flex child into the element itself', async () => {
    const frame = await mount(
      '<main style="display:flex"><section style="padding:10px"><div></div><div></div></section></main>',
    )

    expect(await gapAt(frame, { x: 15, y: 45 }, 5)).toBeNull()
  })

  it('answers the plain parent it has under its own pointer, where a drop lands free', async () => {
    const frame = await mount('<div></div><div></div>')

    const gap = await gapAt(frame, { x: 100, y: 10 }, 4)

    expect(gap).toMatchObject({ parent: 3, flow: false })
  })

  it('keeps a plain parent holding words of its own, which nothing new lands in', async () => {
    const frame = await mount(
      '<section style="height:200px">Words<div></div></section>',
    )

    expect(await gapAt(frame, { x: 100, y: 150 }, 5)).toMatchObject({
      parent: 4,
    })
    expect(await gapAt(frame, { x: 100, y: 150 })).toMatchObject({ parent: 3 })
  })

  it('lands one carried free on an empty shape beside it, never inside', async () => {
    const frame = await mount(
      '<p>Hi</p><div style="width:100px;height:100px;background:gray"></div>',
    )

    const gap = await gapAt(frame, { x: 50, y: 80 }, 4)

    expect(gap).toMatchObject({ parent: 3 })
    expect(gap).not.toHaveProperty('nested')
  })
})

describe('pick-at', () => {
  const BEHIND =
    '<main style="height:200px"><div style="position:absolute;inset:0;height:100px" data-locked=""><b style="display:block">Held</b></div></main>'

  async function chainOf(body: string, unlocked: boolean) {
    const asked = await ask(await mount(body), 'pick-at', {
      at: { x: 20, y: 5 },
      unlocked,
    })
    return 'value' in asked.reply
      ? asked.reply.value?.chain.map(({ tag }) => tag)
      : undefined
  }

  it('should pass over a locked element and what it holds for what sits behind it', async () => {
    expect(
      await chainOf(
        '<section style="height:100px"></section><div data-locked="" style="position:absolute;inset:0"><b>Held</b></div>',
        true,
      ),
    ).toEqual(['section'])
  })

  it('should land on the unlocked parent of a locked child', async () => {
    expect(await chainOf(BEHIND, true)).toEqual(['main'])
  })

  it('should answer nothing where a locked element covers the body alone', async () => {
    expect(await chainOf('<div data-locked="">Held</div>', true)).toEqual([])
  })

  it('should answer a locked element to a press that asks for any', async () => {
    expect(await chainOf(BEHIND, false)).toEqual(['b', 'div', 'main'])
  })

  it('should pass over an element that renders nothing the page draws anyway', async () => {
    expect(
      await chainOf(
        '<style style="display:block;height:40px">p{}</style>',
        false,
      ),
    ).toEqual([])
  })
})

describe('paint', () => {
  it("resolves a fill in the page's own theme", async () => {
    const frame = await mount('')
    frame.contentDocument?.documentElement.style.setProperty(
      '--fill',
      'rgb(1, 2, 3)',
    )

    const asked = await ask(frame, 'paint', { fill: 'var(--fill)' })

    expect(asked.reply).toEqual({ value: 'rgb(1, 2, 3)' })
    expect(frame.contentDocument?.body.childElementCount).toBe(0)
  })
})

describe('copy-corner', () => {
  async function cornerOf(
    body: string,
    name: string,
    { hash = HASH, step = 16 } = {},
  ) {
    const frame = await mount(`${COPY_TAGS}${body}`)
    const before = frame.contentDocument?.body.innerHTML
    const { reply } = await ask(frame, 'copy-corner', {
      name,
      hash,
      parent: 3,
      at: { x: 200, y: 150 },
      step,
    })
    expect(frame.contentDocument?.body.innerHTML).toBe(before)
    return 'value' in reply ? reply.value : reply.error
  }

  const AT = (left: number, top: number) =>
    `<fb-card style="position:absolute;left:${left}px;top:${top}px;display:block"></fb-card>`

  it('centers an 80 by 40 copy on the point', async () => {
    expect(await cornerOf('', 'fb-card')).toEqual({ x: 160, y: 130 })
  })

  it('steps past each copy drawn from that corner already', async () => {
    expect(await cornerOf(`${AT(160, 130)}${AT(176, 146)}`, 'fb-card')).toEqual(
      { x: 192, y: 162 },
    )
  })

  it('steps by what the board asks, which its zoom sets', async () => {
    expect(await cornerOf(AT(160, 130), 'fb-card', { step: 32 })).toEqual({
      x: 192,
      y: 162,
    })
  })

  it('counts from the tag where its main holds a place of its own', async () => {
    expect(await cornerOf('', 'fb-old')).toEqual({ x: 120, y: 70 })
  })

  it.each(['fb-card', 'fb-old'])(
    'answers the corner that centers %s on the point in a flipped container',
    async (name) => {
      const frame = await mount(
        `${COPY_TAGS}<main style="position:relative;width:400px;height:300px;scale:-1 -1"></main>`,
      )
      const { reply } = await ask(frame, 'copy-corner', {
        name,
        hash: HASH,
        parent: 4,
        at: { x: 200, y: 150 },
        step: 16,
      })
      const corner = 'value' in reply ? reply.value : null
      const main = frame.contentDocument?.querySelector('main')
      if (!corner || !main) throw new Error('No corner answered')

      // Counted from the far corner, as an insert at it writes the offsets.
      main.innerHTML = `<${name} style="display:block;position:absolute;left:${400 - corner.x}px;top:${300 - corner.y}px"></${name}>`
      const drawn = main.firstElementChild?.shadowRoot
        ?.querySelector('section')
        ?.getBoundingClientRect()

      expect(drawn && drawn.left + drawn.width / 2).toBe(200)
      expect(drawn && drawn.top + drawn.height / 2).toBe(150)
    },
  )

  it('answers nothing on a page showing other bytes', async () => {
    expect(await cornerOf('', 'fb-card', { hash: 'd'.repeat(64) })).toBeNull()
  })
})

describe('a point over a placed copy', () => {
  it('gives the gap of what holds it, never one inside it', async () => {
    const frame = await mount(
      `${COPY_TAGS}<fb-card style="position:absolute;left:20px;top:20px;display:block"><i></i></fb-card>`,
    )

    expect(await gapAt(frame, { x: 40, y: 40 })).toMatchObject({ parent: 3 })
  })
})
