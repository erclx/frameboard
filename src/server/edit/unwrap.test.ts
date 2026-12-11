import { describe, expect, it } from 'vitest'

import { parseFrame } from './address'
import { unwrapElement } from './unwrap'

const tags = (html: string) =>
  parseFrame(html).elements.map((element) => element.tagName)

describe('unwrapElement', () => {
  // html 0, head 1, body 2, header 3, div 4, h1 5, p 6, footer 7
  const SOURCE = [
    '<body>',
    '  <header></header>',
    '  <div data-name="Card" style="display: flex; padding: 16px; background: red; border-radius: 8px">',
    '    <h1>Title</h1>',
    '    <p>Body</p>',
    '  </div>',
    '  <footer></footer>',
    '</body>',
  ].join('\n')

  it('puts the children in the container’s place in order, one level out', () => {
    const unwrapped = unwrapElement(SOURCE, 4)

    expect(unwrapped).toMatchObject({
      ok: true,
      html: [
        '<body>',
        '  <header></header>',
        '  <h1>Title</h1>',
        '  <p>Body</p>',
        '  <footer></footer>',
        '</body>',
      ].join('\n'),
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
    const source = `<!doctype html><html><head><title>t</title></head>${SOURCE}</html>`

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
