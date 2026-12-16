import { afterEach, describe, expect, it } from 'vitest'

import { readFrame } from '@/server/checks/frame-source'
import { tokenSheets } from '@/server/checks/tokens'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { parseFrame } from './address'
import {
  elementLayouts,
  elementName,
  elementPlaceFacts,
  elementRounds,
  elementTree,
} from './elements'

describe('elementTree', () => {
  it('lists each element under body with the index parseFrame gives it', () => {
    const source =
      '<!doctype html><html><head><title>t</title></head><body><main><h1>Hi</h1><p>x</p></main><footer></footer></body></html>'

    const tree = elementTree(source)

    expect(tree).toEqual([
      {
        index: 4,
        parent: null,
        tag: 'main',
        name: 'main',
        textOnly: false,
        layout: 'block',
        round: false,
        placed: false,
      },
      {
        index: 5,
        parent: 4,
        tag: 'h1',
        name: 'Hi',
        textOnly: true,
        layout: 'block',
        round: false,
        placed: false,
      },
      {
        index: 6,
        parent: 4,
        tag: 'p',
        name: 'x',
        textOnly: true,
        layout: 'block',
        round: false,
        placed: false,
      },
      {
        index: 7,
        parent: null,
        tag: 'footer',
        name: 'footer',
        textOnly: false,
        layout: 'block',
        round: false,
        placed: false,
      },
    ])
    expect(parseFrame(source).elements[5]?.tagName).toBe('h1')
  })

  it('carries the step an element holds, every default filled in', () => {
    const tree = elementTree(
      '<body><p>plain</p><p data-step="4">bare</p>' +
        '<video data-step="2" data-step-effect="fly" data-step-start="after" data-step-duration="900" data-step-delay="250" data-step-play></video>' +
        '<p data-step="0">none</p></body>',
    )

    expect(Array.isArray(tree) && tree.map((row) => row.step)).toEqual([
      undefined,
      {
        number: 4,
        effect: 'appear',
        start: 'click',
        durationMs: 400,
        delayMs: 0,
        plays: false,
      },
      {
        number: 2,
        effect: 'fly',
        start: 'after',
        durationMs: 900,
        delayMs: 250,
        plays: true,
      },
      undefined,
    ])
  })

  it('reads an empty paragraph as text, as a placed Text opens', () => {
    const tree = elementTree('<body><p data-name="Text"> </p></body>')

    expect(
      Array.isArray(tree) && tree.map((row) => [row.tag, row.textOnly]),
    ).toEqual([['p', true]])
  })

  it('marks a name the file states, so it is told apart from one read off its text', () => {
    const tree = elementTree(
      '<body><p data-name="Intro">Hi</p><p>Hi</p></body>',
    )

    expect(
      Array.isArray(tree) && tree.map((row) => [row.name, row.named]),
    ).toEqual([
      ['Intro', true],
      ['Hi', undefined],
    ])
  })

  it('reads an empty div or span, or a paragraph holding an element, as no text', () => {
    const tree = elementTree('<body><div></div><span></span><p><br></p></body>')

    expect(
      Array.isArray(tree) && tree.map((row) => [row.tag, row.textOnly]),
    ).toEqual([
      ['div', false],
      ['span', false],
      ['p', false],
      ['br', false],
    ])
  })

  it('leaves out what renders nothing and keeps the index of each element after it', () => {
    const source =
      '<body><script>a()</script><p>one</p><style>p{}</style><template><li>a</li></template><noscript><p>off</p></noscript><link rel="icon"><meta name="x"><script>b()</script><p>two</p></body>'

    const tree = elementTree(source)

    expect(
      Array.isArray(tree) && tree.map((row) => [row.index, row.name]),
    ).toEqual([
      [4, 'one'],
      [11, 'two'],
    ])
    expect(parseFrame(source).elements[11]?.tagName).toBe('p')
  })

  it('names the script right after an element, and no listed or missing sibling', () => {
    const tree = elementTree(
      '<body><main></main><script></script><p>one</p><p>two</p></body>',
    )

    expect(
      Array.isArray(tree) && tree.map((row) => [row.tag, row.unlistedNext]),
    ).toEqual([
      ['main', 4],
      ['p', undefined],
      ['p', undefined],
    ])
  })

  it('marks an element the read hides and one its attribute locks', () => {
    const tree = elementTree(
      '<body><p>a</p><p>b</p><p data-locked>c</p></body>',
      [],
      [],
      [],
      [false, false, false, true],
    )

    expect(
      Array.isArray(tree) &&
        tree.map(({ name, hidden, locked }) => [name, hidden, locked]),
    ).toEqual([
      ['a', true, undefined],
      ['b', undefined, undefined],
      ['c', undefined, true],
    ])
  })

  it('lists an element a rule hides', () => {
    const tree = elementTree('<body><p style="display: none">a</p></body>')

    expect(Array.isArray(tree) && tree.map((row) => row.tag)).toEqual(['p'])
  })

  it('gives each element the layout read at its index', () => {
    const tree = elementTree('<body><div><p>a</p></div></body>', [
      'block',
      'block',
      'block',
      'column',
    ])

    expect(
      Array.isArray(tree) && tree.map((row) => [row.tag, row.layout]),
    ).toEqual([
      ['div', 'column'],
      ['p', 'block'],
    ])
  })

  it('marks an empty element its read rounds as round', () => {
    const tree = elementTree(
      '<body><div></div><div><p>a</p></div></body>',
      [],
      [false, false, false, true, true],
    )

    expect(
      Array.isArray(tree) && tree.map((row) => [row.index, row.round]),
    ).toEqual([
      [3, true],
      [4, false],
      [5, false],
    ])
  })

  it('marks an absolute or fixed element placed and a relative one not', () => {
    const at = (position: string | null) => ({
      position,
      width: false,
      height: false,
    })
    const tree = elementTree(
      '<body><div></div><div></div><div></div></body>',
      [],
      [],
      [
        at(null),
        at(null),
        at(null),
        at('absolute'),
        at('fixed'),
        at('relative'),
      ],
    )

    expect(
      Array.isArray(tree) && tree.map((row) => [row.index, row.placed]),
    ).toEqual([
      [3, true],
      [4, true],
      [5, false],
    ])
  })

  it('refuses a frame where the browser builds an element the file does not state', () => {
    const tree = elementTree('<body><table><tr><td>a</td></tr></table></body>')

    expect(tree).toMatchObject({ ok: false, reason: 'address-mismatch' })
  })
})

describe('elementLayouts', () => {
  let board: TempBoard | undefined

  afterEach(() => {
    board?.cleanup()
    board = undefined
  })

  /** The layout of the element with `id="t"`, read over the board's token sheet. */
  function layoutOf(body: string, css = '', tokens = '') {
    board = writeBoard({
      'tokens.css': tokens,
      'site/home/hero.html': `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`,
    })
    const source = readFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    })
    const layouts = elementLayouts(source, tokenSheets(board.root, 'site'))
    const index = source.elements.findIndex(
      (candidate) => candidate.attribs.id === 't',
    )
    return layouts[index]
  }

  it.each([
    [
      'a column flex',
      '<div id="t" style="display: flex; flex-direction: column"></div>',
      'column',
    ],
    ['a row flex', '<div id="t" style="display: flex"></div>', 'row'],
    [
      'a reversed column',
      '<div id="t" style="display: inline-flex; flex-direction: column-reverse"></div>',
      'column',
    ],
    [
      'flex-flow: row wrap',
      '<div id="t" style="display: flex; flex-flow: row wrap"></div>',
      'row',
    ],
    [
      'flex-flow naming a column',
      '<div id="t" style="display: flex; flex-flow: column wrap"></div>',
      'column',
    ],
    ['a grid', '<div id="t" style="display: grid"></div>', 'grid'],
    ['an img', '<img id="t" src="x.png">', 'block'],
    ['a plain block', '<div id="t"></div>', 'block'],
  ])('reads %s', (_case, body, expected) => {
    expect(layoutOf(body)).toBe(expected)
  })

  it('reads a flex a class sets', () => {
    const layout = layoutOf(
      '<div id="t" class="stack"></div>',
      '.stack { display: flex; flex-direction: column }',
    )

    expect(layout).toBe('column')
  })

  it('reads a flex a token sheet rule sets', () => {
    const layout = layoutOf(
      '<div id="t" class="toolbar"></div>',
      '',
      '.toolbar { display: flex }',
    )

    expect(layout).toBe('row')
  })

  it('lets a later flex-direction win over an earlier flex-flow', () => {
    const layout = layoutOf(
      '<div id="t" class="a"></div>',
      '.a { display: flex; flex-flow: column wrap } .a { flex-direction: row }',
    )

    expect(layout).toBe('row')
  })
})

describe('elementRounds', () => {
  let board: TempBoard | undefined

  afterEach(() => {
    board?.cleanup()
    board = undefined
  })

  /** Whether the element with `id="t"` reads as rounded to an ellipse. */
  function roundOf(body: string, css = '') {
    board = writeBoard({
      'tokens.css': '',
      'site/home/hero.html': `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`,
    })
    const source = readFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    })
    const rounds = elementRounds(source, tokenSheets(board.root, 'site'))
    const index = source.elements.findIndex(
      (candidate) => candidate.attribs.id === 't',
    )
    return rounds[index]
  }

  it.each([
    ['a 50% radius', '<div id="t" style="border-radius: 50%"></div>', true],
    [
      'a radius past 50%',
      '<div id="t" style="border-radius: 100%"></div>',
      true,
    ],
    ['a pixel radius', '<div id="t" style="border-radius: 8px"></div>', false],
    [
      'a radius under 50%',
      '<div id="t" style="border-radius: 25%"></div>',
      false,
    ],
    ['no radius', '<div id="t"></div>', false],
  ])('reads %s', (_case, body, expected) => {
    expect(roundOf(body)).toBe(expected)
  })

  it('reads a radius a class sets', () => {
    expect(
      roundOf('<div id="t" class="dot"></div>', '.dot { border-radius: 50% }'),
    ).toBe(true)
  })
})

describe('elementName', () => {
  function named(html: string): string {
    const element = parseFrame(`<body>${html}</body>`).elements[3]
    if (!element) throw new Error('no element at index 3')
    return elementName(element)
  }

  it.each([
    ['a stated data-name', '<h1 data-name="Headline">Hello</h1>', 'Headline'],
    ['a text-only element', '<p>  Hello,\n   world  </p>', 'Hello, world'],
    [
      'text past 40 characters, cut',
      `<p>${'a'.repeat(45)}</p>`,
      'a'.repeat(40),
    ],
    [
      'an image by its alt',
      '<img alt="Sunset over water">',
      'Sunset over water',
    ],
    ['an image with no alt by its tag', '<img src="x.png">', 'img'],
    [
      'an element holding markup by its tag',
      '<div><span>a</span></div>',
      'div',
    ],
    ['a blank data-name by the next rung', '<p data-name=" ">Hi</p>', 'Hi'],
    ['an id, which never names', '<div id="hero"></div>', 'div'],
  ])('names %s', (_case, html, expected) => {
    expect(named(html)).toBe(expected)
  })
})

describe('elementPlaceFacts', () => {
  let board: TempBoard | undefined

  afterEach(() => {
    board?.cleanup()
    board = undefined
  })

  /** The facts of the element with `id="t"`, read over the board's token sheet. */
  function factsOf(body: string, css = '', tokens = '') {
    board = writeBoard({
      'tokens.css': tokens,
      'site/home/hero.html': `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`,
    })
    const source = readFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    })
    const facts = elementPlaceFacts(source, tokenSheets(board.root, 'site'))
    const index = source.elements.findIndex(
      (candidate) => candidate.attribs.id === 't',
    )
    return facts[index]
  }

  it('reads a position a rule sets', () => {
    expect(factsOf('<div id="t"></div>', '#t { position: relative }')).toEqual({
      position: 'relative',
      width: false,
      height: false,
    })
  })

  it('reads an element a rule keeps from drawing', () => {
    expect(
      factsOf('<p id="t" hidden>x</p>', '[hidden] { display: none }'),
    ).toMatchObject({ undrawn: true })
  })

  it.each([
    ['gives its tag a box', ':host { display: flex }', { boxed: true }],
    ['states no display', 'i { color: red }', { boxed: true }],
    [
      'lists others beside the host',
      ':host, i { display: grid }',
      { boxed: true },
    ],
    [
      'draws no box for its tag',
      ':host { display: contents } :host([wide]) { display: flex }',
      {},
    ],
    [
      'gives a variant the copy names a box',
      ':host([wide]) { display: flex } :host { display: contents }',
      { boxed: true },
      'wide',
    ],
    [
      'gives its tag a box the copy’s variant drops',
      ':host([bare]) { display: contents } :host { display: flex }',
      {},
      'bare',
    ],
  ])('reads a copy whose main %s', (_case, css, expected, attribute = '') => {
    board = writeBoard({
      'tokens.css': '',
      'site/home/hero.html': `<body><fb-row ${attribute}></fb-row></body>`,
      'site/assets/components/fb-row.html': `<!doctype html><html><head><style>${css}</style></head><body><i></i></body></html>`,
    })
    const source = readFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    })

    const facts = elementPlaceFacts(source, tokenSheets(board.root, 'site'))

    expect(facts[3]).toEqual({
      position: null,
      width: false,
      height: false,
      ...expected,
    })
  })

  it('names a size that counts from the parent, leaving out a length', () => {
    expect(
      factsOf('<div id="t" style="width: 100%; height: 40px"></div>'),
    ).toEqual({
      position: null,
      width: true,
      height: true,
      counted: { width: '100%' },
    })
  })

  it('names a percentage limit apart from a size that counts from the parent', () => {
    expect(
      factsOf('<div id="t" style="width: 300px; max-width: 100%"></div>'),
    ).toEqual({
      position: null,
      width: true,
      height: false,
      limited: { width: '100%' },
    })
  })

  it('reads a position and a width the style attribute sets', () => {
    expect(
      factsOf('<div id="t" style="position: absolute; width: 40px"></div>'),
    ).toEqual({ position: 'absolute', width: true, height: false })
  })

  it('reads a transform a rule sets and a translate the style attribute sets', () => {
    expect(
      factsOf(
        '<p id="t" style="translate: 4px">x</p>',
        '#t { transform: translateX(-50%) }',
      ),
    ).toMatchObject({ transform: 'translateX(-50%)', translate: '4px' })
  })

  it('reads no position when only an ancestor sets one', () => {
    expect(
      factsOf('<div><p id="t">a</p></div>', 'div { position: relative }'),
    ).toEqual({ position: null, width: false, height: false })
  })
})
