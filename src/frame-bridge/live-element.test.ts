import { afterEach, describe, expect, it } from 'vitest'

import { ask, BRIDGE, bridgedFrame, COPY_TAGS } from '@/test/frame-bridge'

const HASH = 'c'.repeat(64)

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

/** A frame showing `body`, its indices past the injected style and script: html 0, head 1, body 2. */
async function frameOf(body: string): Promise<HTMLIFrameElement> {
  iframe = await bridgedFrame(body, { hash: HASH })
  return iframe
}

function heading(frame: HTMLIFrameElement): HTMLElement {
  const element = frame.contentDocument?.querySelector('h1')
  if (!element) throw new Error('The frame shows no heading')
  return element
}

describe('live-element', () => {
  it('reads each named element as the page computes it', async () => {
    const frame = await frameOf(
      '<h1 style="opacity:0.5;border-radius:4px;rotate:30deg">Title</h1><div data-step="2" data-step-duration="900" data-step-delay="250" data-step-play></div>',
    )

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3, 4],
    })

    expect(asked.reply).toMatchObject({
      value: [
        {
          opacity: 0.5,
          radius: 4,
          text: 'Title',
          textOnly: true,
          rotation: { degrees: 30 },
          inline: { color: false, border: false },
        },
        {
          holdsText: false,
          step: {
            step: '2',
            effect: null,
            duration: '900',
            delay: '250',
            play: '',
          },
        },
      ],
    })
  })

  it('reads the classes the file states, less any a script turned since', async () => {
    const frame = await frameOf(
      '<h1 class=" kit-button\n kit-quiet ">Title</h1><p>Plain</p>',
    )
    heading(frame).classList.add('is-open')
    heading(frame).classList.remove('kit-quiet')
    frame.contentDocument?.querySelector('p')?.classList.add('is-open')

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3, 4],
    })

    expect(asked.reply).toMatchObject({
      value: [{ classes: ['kit-button', 'kit-quiet'] }, { classes: [] }],
    })
  })

  it('reads an empty paragraph as text, as a placed Text opens', async () => {
    const frame = await frameOf('<p data-name="Text"> </p>')

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3],
    })

    expect(asked.reply).toMatchObject({
      value: [{ holdsText: true, textOnly: true }],
    })
  })

  it('reads an empty div or span as a box', async () => {
    const frame = await frameOf('<div></div><span></span>')

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3, 4],
    })

    expect(asked.reply).toMatchObject({
      value: [
        { holdsText: false, textOnly: false },
        { holdsText: false, textOnly: false },
      ],
    })
  })

  it('reads text held only in a child as none of a container’s own', async () => {
    const frame = await frameOf(
      '<div><p>Create account</p></div><p>Hello <strong>world</strong></p>',
    )

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3, 5],
    })

    expect(asked.reply).toMatchObject({
      value: [
        { holdsText: false, textOnly: false },
        { holdsText: true, textOnly: false },
      ],
    })
  })

  it('reads a paragraph holding only an element as no text-only', async () => {
    const frame = await frameOf('<p><br></p>')

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3],
    })

    expect(asked.reply).toMatchObject({
      value: [{ holdsText: false, textOnly: false }],
    })
  })

  it('answers null for bytes the page no longer shows', async () => {
    const frame = await frameOf('<h1>Title</h1>')

    const asked = await ask(frame, 'live-element', {
      hash: 'e'.repeat(64),
      indexes: [3],
    })

    expect(asked.reply).toEqual({ value: null })
  })

  it('answers null when the page holds no element at an index', async () => {
    const frame = await frameOf('<h1>Title</h1>')

    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3, 9],
    })

    expect(asked.reply).toEqual({ value: null })
  })
})

describe('whether an element draws with its text gone', () => {
  async function ownBoxOf(markup: string, index = 3) {
    const frame = await frameOf(markup)
    const { reply } = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [index],
    })
    if ('error' in reply) throw new Error(reply.error)
    return reply.value?.[0]?.ownBox
  }

  it.each([
    ['a plain paragraph', '<p>Doors</p>'],
    ['a clear fill', '<p style="background:rgb(0 0 0 / 0)">Doors</p>'],
    [
      'a clear fill in another color space',
      '<p style="background:oklch(0.5 0.1 200 / 0)">Doors</p>',
    ],
    [
      'a gradient clipped to its words',
      '<p style="background:linear-gradient(red,blue) text;color:transparent">Doors</p>',
    ],
  ])('answers no for %s', async (_what, markup) => {
    expect(await ownBoxOf(markup)).toBe(false)
  })

  it.each([
    ['a fill', '<p style="background:teal">Doors</p>'],
    ['a gradient', '<p style="background:linear-gradient(red,blue)">Doors</p>'],
    ['a border on one side', '<p style="border-bottom:1px solid">Doors</p>'],
    ['a shadow', '<p style="box-shadow:0 1px 2px red">Doors</p>'],
    ['an outline', '<p style="outline:1px solid">Doors</p>'],
    [
      'a button with no look of its own',
      '<button style="all:unset">Buy</button>',
    ],
    ['a video holding fallback text', '<video>No video</video>'],
  ])('answers yes for %s', async (_what, markup) => {
    expect(await ownBoxOf(markup)).toBe(true)
  })

  it('answers yes for a box drawn ahead of its words', async () => {
    // The style takes the index ahead of the paragraph.
    expect(
      await ownBoxOf(
        '<style>p::before{content:"";width:8px;height:8px;background:red}</style><p>Live</p>',
        4,
      ),
    ).toBe(true)
  })

  it('answers yes for a table cell', async () => {
    // html 0, head 1, body 2, table 3, tbody 4, tr 5, td 6.
    expect(
      await ownBoxOf('<table><tbody><tr><td>12</td></tr></tbody></table>', 6),
    ).toBe(true)
  })

  it('answers yes for a component copy', async () => {
    expect(await ownBoxOf(`${COPY_TAGS}<fb-card>Save</fb-card>`)).toBe(true)
  })
})

describe('live-element transform', () => {
  async function transformAt(body: string, index: number) {
    const frame = await frameOf(body)
    const asked = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [index],
    })
    if (!('value' in asked.reply)) throw new Error(asked.reply.error)
    return asked.reply.value?.[0]?.rotation.transform
  }

  it("reads the element's own transform as its style states it", async () => {
    expect(
      await transformAt(
        '<h1 style="transform: perspective(800px) rotateX(20deg)">T</h1>',
        3,
      ),
    ).toEqual({
      own: 'perspective(800px) rotateX(20deg)',
      ruled: false,
      reanchors: false,
    })
  })

  it('reads a transform a rule gives as ruled', async () => {
    expect(
      await transformAt(
        '<style>h1 { transform: rotate(5deg) }</style><h1>T</h1>',
        4,
      ),
    ).toMatchObject({ own: '', ruled: true })
  })

  it('reads an absolute descendant anchored above it as one a transform re-anchors', async () => {
    expect(
      await transformAt(
        '<div><p><span style="position: absolute">a</span></p></div>',
        3,
      ),
    ).toMatchObject({ reanchors: true })
  })

  it('reads an absolute descendant anchored inside it as staying put', async () => {
    expect(
      await transformAt(
        '<div><p style="position: relative"><span style="position: absolute">a</span></p></div>',
        3,
      ),
    ).toMatchObject({ reanchors: false })
  })

  it('reads a fixed descendant as one a transform re-anchors, positioned or not', async () => {
    expect(
      await transformAt(
        '<div style="position: relative"><span style="position: fixed">a</span></div>',
        3,
      ),
    ).toMatchObject({ reanchors: true })
  })
})

describe('live-body', () => {
  it("answers the body's file index at the bytes the page shows", async () => {
    const frame = await frameOf('<h1>Title</h1>')

    const asked = await ask(frame, 'live-body', {})

    expect(asked.reply).toEqual({ value: { index: 2, hash: HASH } })
  })

  it('answers null for a page the route never stamped', async () => {
    iframe = document.createElement('iframe')
    const loaded = new Promise((resolve) =>
      iframe?.addEventListener('load', resolve, { once: true }),
    )
    iframe.srcdoc = `<!doctype html><html><head>${BRIDGE}</head><body></body></html>`
    document.body.append(iframe)
    await loaded

    const asked = await ask(iframe, 'live-body', {})

    expect(asked.reply).toEqual({ value: null })
  })
})

describe('preview-style', () => {
  it('previews a declaration over the page and puts the replaced one back', async () => {
    const frame = await frameOf('<h1 style="opacity: 0.5">Title</h1>')

    await ask(frame, 'preview-style', {
      index: 3,
      property: 'opacity',
      value: '0.2',
    })
    const previewed = heading(frame).getAttribute('style')
    await ask(frame, 'preview-style', {
      index: 3,
      property: 'opacity',
      value: null,
    })

    expect(previewed).toBe('opacity: 0.2 !important;')
    expect(heading(frame).getAttribute('style')).toBe('opacity: 0.5;')
  })

  it('takes a style it added away whole on the put-back', async () => {
    const frame = await frameOf('<h1>Title</h1>')

    await ask(frame, 'preview-style', {
      index: 3,
      property: 'width',
      value: '120px',
    })
    await ask(frame, 'preview-style', {
      index: 3,
      property: 'width',
      value: null,
    })

    expect(heading(frame).hasAttribute('style')).toBe(false)
  })

  it('puts a preview back after a restamp, which checks no hash', async () => {
    const frame = await frameOf('<h1>Title</h1>')
    await ask(frame, 'preview-style', {
      index: 3,
      property: 'width',
      value: '120px',
    })

    await ask(frame, 'restamp', { hash: 'd'.repeat(64) })
    await ask(frame, 'preview-style', {
      index: 3,
      property: 'width',
      value: null,
    })

    expect(heading(frame).hasAttribute('style')).toBe(false)
  })
})

describe('keep-previews', () => {
  it('keeps what a preview shows once it is written, so a later put-back leaves it', async () => {
    const frame = await frameOf('<h1>Title</h1>')
    await ask(frame, 'preview-style', {
      index: 3,
      property: 'width',
      value: '120px',
    })

    await ask(frame, 'keep-previews', {})
    await ask(frame, 'preview-style', {
      index: 3,
      property: 'width',
      value: null,
    })

    expect(heading(frame).style.width).toBe('120px')
  })
})

describe('where Absolute holds a component copy', () => {
  async function placementOf(copy: string) {
    const frame = await bridgedFrame(`${COPY_TAGS}${copy}`, {
      hash: HASH,
      head: '<style data-frameboard>body{margin:0}</style>',
      style: 'display:block;width:400px;height:300px;border:0',
    })
    iframe = frame
    const { reply } = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [3],
    })
    if ('error' in reply) throw new Error(reply.error)
    return reply.value?.[0]?.placement
  }

  it('answers where it draws and no size, with the text it carries its main’s', async () => {
    expect(await placementOf('<fb-card>Save</fb-card>')).toMatchObject({
      free: false,
      left: 0,
      top: 0,
      width: null,
      height: null,
      lines: null,
      wordsLeft: null,
    })
  })

  it('answers the width of one whose main fills its parent', async () => {
    expect(await placementOf('<fb-fill></fb-fill>')).toMatchObject({
      width: 400,
      height: null,
    })
  })

  it('counts from the tag where its main holds a place of its own', async () => {
    expect(await placementOf('<fb-old></fb-old>')).toMatchObject({
      left: 0,
      top: 0,
    })
  })

  it('reads one whose place draws no box as in the flow', async () => {
    expect(
      await placementOf(
        '<fb-card style="position:absolute;left:240px;top:270px"></fb-card>',
      ),
    ).toMatchObject({ free: false, left: 0, top: 0 })
  })
})

describe('where Absolute holds an element in a flipped parent', () => {
  const PARENTS = [
    ['across', 'scale:-1 1'],
    ['both ways', 'scale:-1 -1'],
    ['across by a transform', 'transform:scaleX(-1)'],
  ] as const
  const CHILDREN = [
    [
      'a shape with a margin',
      '<div style="margin:12px;width:80px;height:40px">',
    ],
    [
      'a hugging line of text',
      '<p style="padding:0 3px 0 9px;width:fit-content">Doors',
    ],
    [
      'a hugging line of text flipped back',
      '<p style="padding:0 3px 0 9px;width:fit-content;scale:-1 1">Doors',
    ],
  ] as const

  it.each(
    PARENTS.flatMap(([way, look]) =>
      CHILDREN.map(([child, markup]) => ({ way, look, child, markup })),
    ),
  )(
    'answers the offsets that keep $child put in one flipped $way',
    async ({ look, markup }) => {
      const frame = await bridgedFrame(
        `<main style="position:relative;width:300px;height:200px;border:3px solid;${look}">${markup}</main>`,
        {
          hash: HASH,
          head: '<style data-frameboard>body{margin:0}</style>',
          style: 'display:block;width:400px;height:300px;border:0',
        },
      )
      iframe = frame
      const child =
        frame.contentDocument?.querySelector<HTMLElement>('main > *')
      if (!child) throw new Error('No child drawn')
      const before = child.getBoundingClientRect()

      const { reply } = await ask(frame, 'live-element', {
        hash: HASH,
        indexes: [4],
      })
      const placement = 'value' in reply ? reply.value?.[0]?.placement : null
      child.style.position = 'absolute'
      child.style.left = `${placement?.wordsLeft ?? placement?.left}px`
      child.style.top = `${placement?.top}px`

      const after = child.getBoundingClientRect()
      expect(after.left).toBeCloseTo(before.left, -0.5)
      expect(after.top).toBeCloseTo(before.top, -0.5)
    },
  )
})

describe('where Absolute holds a hidden element', () => {
  /** The second line of a card with 30 px of padding, read and left as the frame holds it after. */
  async function secondLine(attributes: string, card = '', head = '') {
    const frame = await bridgedFrame(
      `<section style="padding:30px" ${card}><p style="margin:0;height:34px">One</p><p id="second" ${attributes}>Two</p></section>`,
      {
        hash: HASH,
        head: `<style data-frameboard>body{margin:0}#second{margin:0}</style>${head}`,
        style: 'display:block;width:400px;height:300px;border:0',
      },
    )
    iframe = frame
    const second = () => {
      const { attributes } =
        frame.contentDocument?.querySelector('#second') ?? {}
      return Object.fromEntries(
        [...(attributes ?? [])].map(({ name, value }) => [name, value]),
      )
    }
    const before = second()
    // The rules under test sit in a style of the frame's own, which takes an index.
    const { reply } = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [head ? 6 : 5],
    })
    if ('error' in reply) throw new Error(reply.error)
    return { live: reply.value?.[0], before, after: second() }
  }

  it.each([
    ['its hidden attribute', 'hidden'],
    ['the inline none a hide writes', 'hidden style="display: none"'],
    [
      'the inline none a hide writes over a display it keeps',
      'hidden style="display: none !important" data-shown-display="block"',
    ],
  ])('answers where it would show past %s', async (_how, attributes) => {
    const { live, before, after } = await secondLine(attributes)

    expect(live?.placement).toMatchObject({
      left: 30,
      top: 64,
      width: 340,
      placeable: true,
    })
    expect(after).toEqual(before)
  })

  it('keeps the flow its class gives it', async () => {
    const { live } = await secondLine(
      'class="row" hidden style="display: none"',
      '',
      '<style>.row{display:flex}</style>',
    )

    expect(live?.layout.flow).toBe('horizontal')
    expect(live?.placement).toMatchObject({ left: 30, top: 64 })
  })

  it('answers where it would show past a rule that hides it', async () => {
    const { live, before, after } = await secondLine(
      'class="off"',
      '',
      '<style>.off{display:none !important}</style>',
    )

    expect(live?.placement).toMatchObject({
      left: 30,
      top: 64,
      placeable: true,
    })
    expect(after).toEqual(before)
  })

  it('answers no place under a parent that is hidden too', async () => {
    const { live } = await secondLine('hidden', 'hidden')

    expect(live?.placement.placeable).toBe(false)
  })
})
