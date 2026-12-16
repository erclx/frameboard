import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { parseFrame } from './address'
import type { PlaceFacts } from './place'
import { type ChildPlace, type Placing, unwrapElement } from './unwrap'

const FIXTURES = new URL('../../../test/fixtures/unwrap/', import.meta.url)
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES), 'utf8')

const NONE: PlaceFacts = { position: null, width: false, height: false }

/** Facts for every element of `source`, with the listed indices overridden. */
function factsFor(
  source: string,
  overrides: Record<number, Partial<PlaceFacts>> = {},
): PlaceFacts[] {
  return parseFrame(source).elements.map((_, index) => ({
    ...NONE,
    ...overrides[index],
  }))
}

const tags = (html: string) =>
  parseFrame(html).elements.map((element) => element.tagName)

describe('a text in a flipped container', () => {
  // html 0, head 1, body 2, main 3, then its children from 4.
  const unwrapped = (children: string) => {
    const source = `<!doctype html><html><head></head><body><main style="scale: -1 1">${children}</main></body></html>`
    const result = unwrapElement(
      source,
      3,
      factsFor(source, { 3: { mirrors: { x: true, y: false } } }),
    )
    return result.ok
      ? result.html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, '')
      : result.detail
  }

  it('loses the flip the Text tool wrote, so its letters still read', () => {
    expect(unwrapped('<p style="color: red; scale: -1 1">a</p>')).toBe(
      '<p style="color: red">a</p>',
    )
  })

  it('keeps a flip down the page a person wrote beside it', () => {
    expect(unwrapped('<p style="scale: -1 -1">a</p>')).toBe(
      '<p style="scale: 1 -1">a</p>',
    )
  })

  it('drops the flip of a text deeper in what it held, and leaves one that never had it', () => {
    expect(
      unwrapped('<section><p style="scale: -1 1">a</p><p>b</p></section>'),
    ).toBe('<section><p>a</p><p>b</p></section>')
  })

  it('takes the flip of one drawn mirrored, as it was seen', () => {
    expect(unwrapped('<p>a</p><i></i>')).toBe(
      '<p style="scale: -1 1">a</p><i></i>',
    )
  })
})

describe('unwrapElement', () => {
  // html 0, head 1, body 2, header 3, div 4, h1 5, p 6, footer 7
  const SOURCE = fixture('card.html')

  it('puts the children in the container’s place in order, one level out', () => {
    const unwrapped = unwrapElement(SOURCE, 4)

    expect(unwrapped).toMatchObject({
      ok: true,
      html: fixture('card-unwrapped.html'),
    })
  })

  it('drops the container with its own styles', () => {
    const unwrapped = unwrapElement(SOURCE, 4)

    expect(unwrapped.ok && unwrapped.html).not.toContain('border-radius')
    expect(unwrapped.ok && tags(unwrapped.html)).toEqual([
      'html',
      'head',
      'body',
      'header',
      'h1',
      'p',
      'footer',
    ])
  })

  it('answers each child’s index as written', () => {
    const unwrapped = unwrapElement(SOURCE, 4)

    expect(unwrapped.ok && unwrapped.children).toEqual([4, 5])
  })

  it('maps the container to nothing and each later element one back', () => {
    const unwrapped = unwrapElement(SOURCE, 4)

    expect(
      unwrapped.ok && [0, 3, 4, 5, 6, 7].map((old) => unwrapped.remap(old)),
    ).toEqual([0, 3, null, 4, 5, 6])
  })

  it('records the parent’s whole element on both sides for one undo', () => {
    const unwrapped = unwrapElement(SOURCE, 4)

    expect(unwrapped.ok && unwrapped.span).toMatchObject({
      scope: 'element',
      index: 2,
      before: expect.stringContaining('data-name="Card"'),
      after: expect.not.stringContaining('data-name="Card"'),
    })
  })

  it('leaves every byte outside the parent unchanged', () => {
    const source = `<!doctype html><html><head><title>t</title></head>${SOURCE.trimEnd()}</html>`

    const unwrapped = unwrapElement(source, 5)

    expect(unwrapped.ok && unwrapped.html.startsWith(source.slice(0, 50))).toBe(
      true,
    )
    expect(unwrapped.ok && unwrapped.html.endsWith('</body></html>')).toBe(true)
  })

  it('carries a nested child’s whole subtree out', () => {
    const source = '<body><div><section><b>a</b></section><i>b</i></div></body>'

    const unwrapped = unwrapElement(source, 3)

    expect(unwrapped).toMatchObject({
      ok: true,
      html: '<body><section><b>a</b></section><i>b</i></body>',
      children: [3, 5],
    })
  })

  it('keeps the whitespace inside a child’s text, as a code block holds it', () => {
    const source = fixture('pre.html')

    const unwrapped = unwrapElement(source, 3)

    expect(unwrapped.ok && unwrapped.html).toContain(
      '<pre>function a() {\n  return 1\n}</pre>',
    )
  })

  it('refuses a positioned container holding a placed child, whose place counts from it', () => {
    const source =
      '<body><div style="position: relative"><b style="position: absolute; left: 4px; top: 4px">a</b></div></body>'

    const unwrapped = unwrapElement(
      source,
      3,
      factsFor(source, {
        3: { position: 'relative' },
        4: { position: 'absolute' },
      }),
    )

    expect(unwrapped).toMatchObject({ ok: false, reason: 'invalid-container' })
  })

  describe('with the places its children stood at', () => {
    const SOURCE =
      '<body><p>Before</p><div style="position: absolute; left: 60px; top: 120px; display: flex"><i></i><b>Hi</b></div></body>'
    const AT = { 4: { position: 'absolute' } } as const
    const placing = (...places: ChildPlace[]): Placing => ({
      places,
      factsOf: (html) => factsFor(html),
    })
    const unwrapped = unwrapElement(
      SOURCE,
      4,
      factsFor(SOURCE, AT),
      placing(
        { index: 5, left: 60, top: 120, width: 40, height: 30, pin: true },
        { index: 6, left: 100, top: 120, line: 'nowrap', pin: true },
      ),
    )

    it('stands each child there, a line of text kept on its line', () => {
      expect(unwrapped).toMatchObject({
        ok: true,
        html: '<body><p>Before</p><i style="position: absolute; left: 60px; top: 120px; width: 40px; height: 30px"></i><b style="position: absolute; left: 100px; top: 120px; white-space: nowrap">Hi</b></body>',
        children: [4, 5],
      })
    })

    it('holds the removal and the places in one span, so one undo takes back both', () => {
      expect(unwrapped.ok && unwrapped.span).toMatchObject({
        scope: 'element',
        index: 2,
        before: SOURCE,
        after: unwrapped.ok && unwrapped.html,
      })
    })

    it('leaves a static parent static, which the places never count from', () => {
      const source = `<body><section>${'<div style="position: absolute"><i></i></div>'}</section></body>`

      const placed = unwrapElement(
        source,
        4,
        factsFor(source, AT),
        placing({ index: 5, left: 1, top: 2 }),
      )

      expect(placed).toMatchObject({
        ok: true,
        html: '<body><section><i style="position: absolute; left: 1px; top: 2px"></i></section></body>',
      })
    })

    it('takes out a container holding a placed child given a place', () => {
      const source =
        '<body><div style="position: absolute; left: 10px; top: 10px"><b style="position: absolute; left: 4px; top: 4px">a</b></div></body>'

      const placed = unwrapElement(
        source,
        3,
        factsFor(source, {
          3: { position: 'absolute' },
          4: { position: 'absolute' },
        }),
        placing({ index: 4, left: 14, top: 14 }),
      )

      expect(placed).toMatchObject({
        ok: true,
        html: '<body><b style="position: absolute; left: 14px; top: 14px">a</b></body>',
      })
    })

    it('holds both sizes of a child holding text alone, which its insets gave it', () => {
      const source =
        '<body><div style="position: absolute"><b style="position: absolute; inset: 10px">New</b></div></body>'

      const placed = unwrapElement(
        source,
        3,
        factsFor(source, {
          3: { position: 'absolute' },
          4: { position: 'absolute' },
        }),
        placing({
          index: 4,
          left: 14,
          top: 14,
          width: 180,
          height: 80,
          line: 'wrap',
          pin: true,
        }),
      )

      expect(placed.ok && placed.html).toContain('width: 180px; height: 80px')
    })

    it('writes over a length its container’s percentage limit cut', () => {
      const source =
        '<body><div style="position: absolute"><b style="position: absolute; width: 300px; max-width: 100%"><i></i></b></div></body>'
      const cut = { 4: { position: 'absolute' } }

      const placed = unwrapElement(
        source,
        3,
        factsFor(source, { ...cut, 3: { position: 'absolute' } }),
        {
          places: [{ index: 4, left: 1, top: 2, width: 100, pin: true }],
          factsOf: (html) =>
            factsFor(html, { 3: { width: true, limited: { width: '100%' } } }),
        },
      )

      expect(placed.ok && placed.html).toContain(
        'width: 100px; max-width: 100%',
      )
    })

    it('refuses a place for an element the container does not hold', () => {
      const placed = unwrapElement(
        SOURCE,
        4,
        factsFor(SOURCE, AT),
        placing({ index: 3, left: 0, top: 0 }),
      )

      expect(placed).toMatchObject({ ok: false, reason: 'invalid-address' })
    })
  })

  it('takes out a static container holding a placed child, whose place counts from past it', () => {
    const source =
      '<body><div><b style="position: absolute; left: 4px; top: 4px">a</b></div></body>'

    const unwrapped = unwrapElement(
      source,
      3,
      factsFor(source, { 4: { position: 'absolute' } }),
    )

    expect(unwrapped).toMatchObject({ ok: true })
  })

  it.each([
    ['an element holding no child element', '<body><div></div></body>', 3],
    ['the body', '<body><div><b>a</b></div></body>', 2],
    ['an index past the file', '<body><div><b>a</b></div></body>', 9],
  ])('refuses %s', (_case, source, index) => {
    const unwrapped = unwrapElement(source, index)

    expect(unwrapped).toMatchObject({ ok: false, reason: 'invalid-address' })
  })

  it('refuses a container holding text of its own, which would land loose', () => {
    const source = '<body><div>Hello <b>a</b></div></body>'

    const unwrapped = unwrapElement(source, 3)

    expect(unwrapped).toMatchObject({ ok: false, reason: 'invalid-container' })
  })

  it.each([
    ['a component copy', '<body><x-card><b>a</b></x-card></body>', 3],
    [
      'an element inside a component copy',
      '<body><x-card><div><b>a</b></div></x-card></body>',
      4,
    ],
  ])('refuses %s, which stays closed to hand edits', (_case, source, index) => {
    const unwrapped = unwrapElement(source, index)

    expect(unwrapped).toMatchObject({ ok: false, reason: 'invalid-container' })
  })
})
