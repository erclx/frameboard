import { afterEach, describe, expect, it } from 'vitest'

import type { ElementTree } from '@/shared/records/elements'
import { frameOf } from '@/test/board'

import { request } from '../bridge/channel'
import type { BoardPoint } from '../notes/pick'
import {
  elementsIn,
  type Ground,
  groundAt,
  onBareFrame,
  pickAtDepth,
  pickBelow,
  pickElement,
  pickElementRead,
} from './pick'

const HASH = 'c'.repeat(64)
const BRIDGE =
  '<script data-frameboard type="module" src="/src/frame-bridge/main.ts"></script>'
const HERO = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})

// Indices past the injected style and script, which are skipped: html 0, head 1, body 2, main 3, h1 4, span 5.
const SOURCE = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}h1{margin:0;height:40px;font-size:10px}span{display:inline-block;width:60px;height:20px}</style>${BRIDGE}</head><body><main style="padding:20px"><h1>Hi <span>there</span></h1></main></body></html>`

const TREE: ElementTree = {
  ref: HERO.ref,
  hash: HASH,
  elements: [
    {
      index: 3,
      parent: null,
      tag: 'main',
      name: 'main',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
    },
    {
      index: 4,
      parent: 3,
      tag: 'h1',
      name: 'h1',
      textOnly: false,
      layout: 'block',
      round: false,
      placed: false,
    },
    {
      index: 5,
      parent: 4,
      tag: 'span',
      name: 'there',
      textOnly: true,
      layout: 'block',
      round: false,
      placed: false,
    },
  ],
}

let layer: HTMLDivElement | undefined

afterEach(() => {
  layer?.remove()
  layer = undefined
})

/** A canvas layer at `zoom` holding one live frame, resolved once its page has loaded. */
async function mount(zoom: number, source = SOURCE): Promise<HTMLDivElement> {
  layer = document.createElement('div')
  layer.style.cssText = `position:absolute;left:0;top:0;transform-origin:0 0;transform:scale(${zoom})`
  const frame = document.createElement('div')
  frame.dataset.frame = HERO.ref
  frame.style.cssText = `position:absolute;left:${HERO.box.x}px;top:${HERO.box.y}px;width:${HERO.box.width}px;height:${HERO.box.height}px`
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'display:block;width:100%;height:100%;border:0'
  const loaded = new Promise((resolve) =>
    iframe.addEventListener('load', resolve, { once: true }),
  )
  iframe.srcdoc = source
  frame.append(iframe)
  layer.append(frame)
  document.body.append(layer)
  await loaded
  // Its reply follows the hash the bridge announced as it started.
  await request(iframe, 'element-box', { index: 0, hash: '' })
  iframe.dataset.renderedAt = HERO.modifiedAt
  return layer
}

describe('pickElement', () => {
  it.each([0.35, 1])(
    'picks the deepest stated element at a board point at %s zoom',
    async (zoom) => {
      const container = await mount(zoom)

      // 20 px of padding, then the span past "Hi ".
      const key = await pickElement(
        container,
        [HERO],
        { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 },
        () => TREE,
      )

      expect(key).toEqual({ frame: HERO.ref, index: 5, hash: HASH })
    },
  )

  it("answers null over the frame's body", async () => {
    const container = await mount(1)

    const key = await pickElement(
      container,
      [HERO],
      { x: HERO.box.x + 300, y: HERO.box.y + 250 },
      () => TREE,
    )

    expect(key).toBeNull()
  })

  it('passes over an element the file does not state for its stated parent', async () => {
    const container = await mount(1)
    const appended = container
      .querySelector('iframe')
      ?.contentDocument?.querySelector('span')
    appended?.replaceWith(
      Object.assign(document.createElement('b'), {
        textContent: 'there',
      }),
    )
    const tree: ElementTree = {
      ...TREE,
      elements: TREE.elements.slice(0, 2),
    }

    const key = await pickElement(
      container,
      [HERO],
      { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 },
      () => tree,
    )

    expect(key).toEqual({ frame: HERO.ref, index: 4, hash: HASH })
  })

  it('answers null for a frame the route never stamped', async () => {
    const container = await mount(
      1,
      `<!doctype html><head>${BRIDGE}</head><body><main style="height:200px">x</main></body>`,
    )

    const key = await pickElement(
      container,
      [HERO],
      { x: HERO.box.x + 10, y: HERO.box.y + 10 },
      () => TREE,
    )

    expect(key).toBeNull()
  })

  it('passes over a locked element for what sits behind it', async () => {
    const container = await mount(
      1,
      SOURCE.replace('<h1>', '<h1 data-locked="">'),
    )

    const key = await pickElement(
      container,
      [HERO],
      { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 },
      () => TREE,
    )

    expect(key).toEqual({ frame: HERO.ref, index: 3, hash: HASH })
  })

  it("answers null while the frame's tree is not held", async () => {
    const container = await mount(1)

    const key = await pickElement(
      container,
      [HERO],
      { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 },
      () => null,
    )

    expect(key).toBeNull()
  })
})

describe('pickBelow', () => {
  /** Over the span, past "Hi " inside the h1 inside main. */
  const ON_SPAN = { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 }
  /** Over "Hi", inside the h1 but off the span. */
  const ON_HEADING = { x: HERO.box.x + 20 + 4, y: HERO.box.y + 20 + 10 }
  const key = (index: number) => ({ frame: HERO.ref, index, hash: HASH })

  it('steps from the frame to its own child under the point', async () => {
    const container = await mount(1)

    const below = await pickBelow(
      container,
      [HERO],
      ON_SPAN,
      null,
      async () => TREE,
    )

    expect(below).toEqual(key(3))
  })

  it('steps one level down from the element selected', async () => {
    const container = await mount(1)

    const below = await pickBelow(
      container,
      [HERO],
      ON_SPAN,
      key(3),
      async () => TREE,
    )

    expect(below).toEqual(key(4))
  })

  it('stays on the deepest element under the point', async () => {
    const container = await mount(1)

    const below = await pickBelow(
      container,
      [HERO],
      ON_SPAN,
      key(5),
      async () => TREE,
    )

    expect(below).toEqual(key(5))
  })

  it('steps to the element under the point at the depth of a selection off it', async () => {
    const container = await mount(1)

    const below = await pickBelow(
      container,
      [HERO],
      ON_HEADING,
      key(5),
      async () => TREE,
    )

    expect(below).toEqual(key(4))
  })

  it("steps to a selected element's sibling under the point, never its parent", async () => {
    // main 3 holding h1 4 and a box 5 beside it.
    const container = await mount(
      1,
      SOURCE.replace(
        '<h1>Hi <span>there</span></h1>',
        '<h1>Hi</h1><div style="height:40px"></div>',
      ),
    )
    const [main, heading] = TREE.elements
    if (!main || !heading) throw new Error('The tree lost a row')
    const tree: ElementTree = {
      ...TREE,
      elements: [
        main,
        { ...heading, textOnly: true },
        { ...heading, index: 5, tag: 'div', name: 'div', textOnly: false },
      ],
    }

    const below = await pickBelow(
      container,
      [HERO],
      { x: HERO.box.x + 40, y: HERO.box.y + 20 + 40 + 20 },
      key(4),
      async () => tree,
    )

    expect(below).toEqual(key(5))
  })

  it("steps from the frame's own child for a selection in another frame", async () => {
    const container = await mount(1)

    const below = await pickBelow(
      container,
      [HERO],
      ON_SPAN,
      { ...key(4), frame: 'studio/home/about' },
      async () => TREE,
    )

    expect(below).toEqual(key(3))
  })

  it('stops at a component copy, never stepping into what it holds', async () => {
    const container = await mount(
      1,
      SOURCE.replace('<h1>', '<fb-card style="display:block"><h1>').replace(
        '</h1>',
        '</h1></fb-card>',
      ),
    )
    // main 3, fb-card 4, h1 5, span 6.
    const [main, heading, span] = TREE.elements
    if (!main || !heading || !span) throw new Error('The tree lost a row')
    const tree: ElementTree = {
      ...TREE,
      elements: [
        main,
        { ...heading, tag: 'fb-card', name: 'fb-card' },
        { ...heading, index: 5, parent: 4 },
        { ...span, index: 6, parent: 5 },
      ],
    }

    const below = await pickBelow(
      container,
      [HERO],
      ON_SPAN,
      key(4),
      async () => tree,
    )

    expect(below).toEqual(key(4))
  })

  it("answers null over the frame's body", async () => {
    const container = await mount(1)

    const below = await pickBelow(
      container,
      [HERO],
      { x: HERO.box.x + 300, y: HERO.box.y + 250 },
      null,
      async () => TREE,
    )

    expect(below).toBeNull()
  })
})

describe('pickAtDepth', () => {
  /** Over the span, past "Hi " inside the h1 inside main. */
  const ON_SPAN = { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 }
  const key = (index: number) => ({ frame: HERO.ref, index, hash: HASH })
  /** main 3 holding a card 4 with an h1 5, and a card 6 with an h1 7, stacked 40 px apart. */
  const CARDS = SOURCE.replace(
    '<h1>Hi <span>there</span></h1>',
    '<section><h1>One</h1></section><section><h1>Two</h1></section>',
  )
  const cardsTree = (): ElementTree => {
    const [main, heading] = TREE.elements
    if (!main || !heading) throw new Error('The tree lost a row')
    const card = { ...heading, tag: 'section', name: 'section' }
    return {
      ...TREE,
      elements: [
        main,
        { ...card, index: 4, parent: 3 },
        { ...heading, index: 5, parent: 4 },
        { ...card, index: 6, parent: 3 },
        { ...heading, index: 7, parent: 6 },
      ],
    }
  }
  /** Over the second card's heading. */
  const ON_SECOND = { x: HERO.box.x + 40, y: HERO.box.y + 20 + 40 + 10 }

  it("picks the frame's own child under the point with nothing held", async () => {
    const container = await mount(1)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SPAN,
      null,
      async () => TREE,
    )

    expect(picked).toEqual(key(3))
  })

  it("picks the frame's own child for a selection in another frame", async () => {
    const container = await mount(1)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SPAN,
      { ...key(5), frame: 'studio/home/about' },
      async () => TREE,
    )

    expect(picked).toEqual(key(3))
  })

  it('picks the deepest element under the point while deep', async () => {
    const container = await mount(1)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SPAN,
      null,
      async () => TREE,
      { deep: true },
    )

    expect(picked).toEqual(key(5))
  })

  it("picks a held element's sibling under the point, staying at its depth", async () => {
    const container = await mount(1, CARDS)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SECOND,
      key(4),
      async () => cardsTree(),
    )

    expect(picked).toEqual(key(6))
  })

  it('picks the child of the nearest ancestor the point shares with a held element', async () => {
    const container = await mount(1, CARDS)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SECOND,
      key(5),
      async () => cardsTree(),
    )

    expect(picked).toEqual(key(6))
  })

  it("picks the held element's parent over the parent's own padding", async () => {
    const container = await mount(
      1,
      CARDS.replaceAll('<section>', '<section style="padding-left:80px">'),
    )

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SECOND,
      key(7),
      async () => cardsTree(),
    )

    expect(picked).toEqual(key(6))
  })

  it('keeps the held element on a click inside it', async () => {
    const container = await mount(1, CARDS)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SECOND,
      key(7),
      async () => cardsTree(),
    )

    expect(picked).toEqual(key(7))
  })

  it('picks the deepest element past the held depth while deep', async () => {
    const container = await mount(1, CARDS)

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SECOND,
      key(4),
      async () => cardsTree(),
      { deep: true },
    )

    expect(picked).toEqual(key(7))
  })

  it('stops at a component copy, never picking what it holds', async () => {
    const container = await mount(
      1,
      SOURCE.replace('<h1>', '<fb-card style="display:block"><h1>').replace(
        '</h1>',
        '</h1></fb-card>',
      ),
    )
    // main 3, fb-card 4, h1 5, span 6.
    const [main, heading, span] = TREE.elements
    if (!main || !heading || !span) throw new Error('The tree lost a row')
    const tree: ElementTree = {
      ...TREE,
      elements: [
        main,
        { ...heading, tag: 'fb-card', name: 'fb-card' },
        { ...heading, index: 5, parent: 4 },
        { ...span, index: 6, parent: 5 },
      ],
    }

    const picked = await pickAtDepth(
      container,
      [HERO],
      ON_SPAN,
      null,
      async () => tree,
      { deep: true },
    )

    expect(picked).toEqual(key(4))
  })

  it("answers null over the frame's body", async () => {
    const container = await mount(1)

    const picked = await pickAtDepth(
      container,
      [HERO],
      { x: HERO.box.x + 300, y: HERO.box.y + 250 },
      null,
      async () => TREE,
    )

    expect(picked).toBeNull()
  })
})

describe('pickElementRead', () => {
  it('waits for the tree and passes over an element a script inserted ahead of the rest', async () => {
    const container = await mount(1)
    const frameDocument = container.querySelector('iframe')?.contentDocument
    const main = frameDocument?.querySelector('main')
    main?.prepend(frameDocument?.createElement('p') ?? '')

    const key = await pickElementRead(
      container,
      [HERO],
      { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 },
      async () => TREE,
    )

    expect(key).toEqual({ frame: HERO.ref, index: 3, hash: HASH })
  })

  it('answers null when the server refuses the tree', async () => {
    const container = await mount(1)

    const key = await pickElementRead(
      container,
      [HERO],
      { x: HERO.box.x + 20 + 30, y: HERO.box.y + 20 + 10 },
      async () => null,
    )

    expect(key).toBeNull()
  })
})

describe('elementsIn', () => {
  // Past the skipped style: html 0, head 1, body 2, then two boxes, the first holding a third.
  const BOXES = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}">body{margin:0}div{position:absolute;left:0;width:50px;height:50px}</style>${BRIDGE}</head><body><div style="top:0"><span>a</span></div><div style="top:100px"></div></body></html>`
  const row = (index: number, parent: number | null, tag: string) => ({
    index,
    parent,
    tag,
    name: tag,
    textOnly: false,
    layout: 'block' as const,
    round: false,
    placed: false,
  })
  const BOXES_TREE: ElementTree = {
    ref: HERO.ref,
    hash: HASH,
    elements: [row(3, null, 'div'), row(4, 3, 'span'), row(5, null, 'div')],
  }
  const indexes = async (rect: {
    x: number
    y: number
    width: number
    height: number
  }) =>
    (await elementsIn(layer as HTMLDivElement, HERO, BOXES_TREE))(rect).map(
      ({ key }) => key.index,
    )

  it('answers each touched element once, leaving what one holds to it', async () => {
    await mount(1, BOXES)

    expect(await indexes({ x: 100, y: 50, width: 60, height: 150 })).toEqual([
      3, 5,
    ])
  })

  it('answers only what the rectangle reaches, with its box on the canvas', async () => {
    const container = await mount(1, BOXES)

    const touching = await elementsIn(container, HERO, BOXES_TREE)

    expect(touching({ x: 110, y: 160, width: 5, height: 5 })).toEqual([
      {
        key: { frame: HERO.ref, index: 5, hash: HASH },
        box: { x: 100, y: 150, width: 50, height: 50 },
      },
    ])
  })

  it('leaves out a locked element and what it holds', async () => {
    const container = await mount(1, BOXES)

    const touching = await elementsIn(container, HERO, {
      ...BOXES_TREE,
      elements: BOXES_TREE.elements.map((held) =>
        held.index === 3 ? { ...held, locked: true } : held,
      ),
    })

    expect(
      touching({ x: 100, y: 50, width: 60, height: 150 }).map(
        ({ key }) => key.index,
      ),
    ).toEqual([5])
  })

  it('reads a point on a locked element over the body as bare', async () => {
    const container = await mount(
      1,
      BOXES.replace(
        '<div style="top:0">',
        '<div data-locked="" style="top:0">',
      ),
    )

    await expect(
      onBareFrame(container, [HERO], { x: 110, y: 60 }, BOXES_TREE),
    ).resolves.toBe(true)
  })

  it('answers nothing while the frame shows other bytes', async () => {
    const container = await mount(1, BOXES)

    const touching = await elementsIn(container, HERO, {
      ...BOXES_TREE,
      hash: 'd'.repeat(64),
    })

    expect(touching({ x: 100, y: 50, width: 60, height: 150 })).toEqual([])
  })

  describe('groundAt', () => {
    const BESIDE = { x: 300, y: 200 }
    const ON_BOX = { x: 110, y: 60 }

    it.each<[string, BoardPoint, ElementTree | null, Ground]>([
      ['bare beside what the frame holds', BESIDE, BOXES_TREE, 'bare'],
      [
        'empty in a frame holding nothing',
        BESIDE,
        { ...BOXES_TREE, elements: [] },
        'empty',
      ],
      [
        'unread while the page shows other bytes than the tree',
        BESIDE,
        { ...BOXES_TREE, hash: 'd'.repeat(64) },
        'unread',
      ],
      [
        'closed in a frame whose tree the server refuses',
        BESIDE,
        null,
        'closed',
      ],
      [
        'closed on an element no refused tree vouches for',
        ON_BOX,
        null,
        'closed',
      ],
      ['unread on an element', ON_BOX, BOXES_TREE, 'unread'],
    ])('reads a point as %s', async (_case, at, tree, expected) => {
      const container = await mount(1, BOXES)

      const ground = await groundAt(container, [HERO], at, async () => tree)

      expect(ground).toBe(expected)
    })

    it('reads a frame drawn with no live page as closed', async () => {
      const container = await mount(1, BOXES)
      container.querySelector('iframe')?.remove()

      const ground = await groundAt(
        container,
        [HERO],
        BESIDE,
        async () => BOXES_TREE,
      )

      expect(ground).toBe('closed')
    })

    it('reads a point on an element as unread while its page is still loading', async () => {
      const container = await mount(1, BOXES)
      delete container.querySelector('iframe')?.dataset.renderedAt

      const ground = await groundAt(
        container,
        [HERO],
        ON_BOX,
        async () => BOXES_TREE,
      )

      expect(ground).toBe('unread')
    })
  })

  it('reads a point on the body as bare and one on an element as not', async () => {
    const container = await mount(1, BOXES)

    await expect(
      onBareFrame(container, [HERO], { x: 300, y: 200 }, BOXES_TREE),
    ).resolves.toBe(true)
    await expect(
      onBareFrame(container, [HERO], { x: 110, y: 60 }, BOXES_TREE),
    ).resolves.toBe(false)
  })

  it('reads a frame with nothing in it as not bare, so a drag still moves it', async () => {
    const container = await mount(1, BOXES)

    await expect(
      onBareFrame(
        container,
        [HERO],
        { x: 300, y: 200 },
        { ...BOXES_TREE, elements: [] },
      ),
    ).resolves.toBe(false)
  })
})
