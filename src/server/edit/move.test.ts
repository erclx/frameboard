import { describe, expect, it } from 'vitest'

import { frameFrom } from '../checks/frame-source'
import { type CrossingItem, moveAcross } from './move'

/** Wraps a body and a stylesheet in a frame, whose first body element sits at `first`. */
function page(body: string, css = '') {
  const style = css ? `<style>${css}</style>` : ''
  return {
    html: `<!doctype html><html><head>${style}</head><body>${body}</body></html>`,
    body: css ? 3 : 2,
    first: css ? 4 : 3,
  }
}

function frame(name: string, html: string) {
  return frameFrom({ root: '/board', project: 'p', page: 'home', name }, html)
}

function cross(
  source: ReturnType<typeof page>,
  target: ReturnType<typeof page>,
  items: readonly CrossingItem[],
  gap = { parent: target.body, before: null as number | null },
  shared = '',
) {
  return moveAcross(source.html, target.html, items, gap, {
    source: frame('a', source.html),
    target: (html) => frame('b', html),
    sheets: shared
      ? [{ css: shared, origin: 'token', path: '/board/tokens.css', offset: 0 }]
      : [],
  })
}

/** What the target's body holds after a move that landed. */
function bodyOf(moved: ReturnType<typeof moveAcross>): string {
  return moved.ok
    ? moved.target.html.replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, '')
    : moved.detail
}

describe('moveAcross', () => {
  it('takes the element out of its frame and lands it in the gap', () => {
    const target = page('<u>x</u>')

    const moved = cross(page('<i>a</i><b>b</b>'), target, [{ index: 3 }], {
      parent: target.body,
      before: target.first,
    })

    expect(moved).toMatchObject({
      ok: true,
      source: { html: page('<b>b</b>').html },
      target: { html: page('<i>a</i><u>x</u>').html, indexes: [3] },
    })
  })

  it('lands several at their offsets, the first in the file lowest', () => {
    const moved = cross(page('<i>a</i><b>b</b><u>c</u>'), page('<p>x</p>'), [
      { index: 5, at: { left: 9, top: 8 } },
      { index: 3, at: { left: 7, top: 6 } },
    ])

    expect(bodyOf(moved)).toBe(
      '<p>x</p><i style="position: absolute; left: 7px; top: 6px">a</i><u style="position: absolute; left: 9px; top: 8px">c</u>',
    )
    expect(moved).toMatchObject({
      source: { html: page('<b>b</b>').html },
      target: { indexes: [4, 5] },
    })
  })

  it('drops the offsets of a placed element joining a flow', () => {
    const moved = cross(
      page('<i style="position: absolute; left: 40px; top: 9px">a</i>'),
      page(''),
      [{ index: 3 }],
    )

    expect(bodyOf(moved)).toBe(
      '<i style="position: relative; inset: auto">a</i>',
    )
  })

  it('joins the flow where placing it would move an element anchored above', () => {
    const target = page(
      '<main><p style="position: absolute; left: 0px; top: 0px">x</p></main>',
    )

    const moved = cross(
      page('<i>a</i>'),
      target,
      [{ index: 3, at: { left: 1, top: 1, orFlow: true } }],
      { parent: target.first, before: null },
    )

    expect(bodyOf(moved)).toContain('</p><i>a</i></main>')
  })

  it.each([
    ['a locked element', '<i data-locked="">a</i>', 3],
    ['a part of a component copy', '<x-card><b>b</b></x-card>', 4],
  ])('refuses the whole move for %s', (_case, body, index) => {
    expect(cross(page(body), page(''), [{ index }])).toMatchObject({
      ok: false,
      reason: 'invalid-container',
    })
  })

  it('reads where each element of both frames now sits', () => {
    const target = page('<u>x</u>')

    const moved = cross(
      page('<div><i>a</i></div><b>b</b>'),
      target,
      [{ index: 3 }],
      { parent: target.body, before: target.first },
    )

    expect(moved.ok && [3, 4, 5].map(moved.source.remap)).toEqual([
      null,
      null,
      3,
    ])
    expect(moved.ok && moved.target.remap(target.first)).toBe(5)
  })

  it("brings a model the viewer's script", () => {
    const moved = cross(
      page('<model-viewer src="../assets/a.glb"></model-viewer>'),
      page(''),
      [{ index: 3 }],
    )

    expect(moved).toMatchObject({ ok: true, target: { scripted: true } })
    expect(moved.ok && moved.target.html).toContain('<script type="module"')
  })

  describe('the look it keeps', () => {
    it("writes what its old frame's class gave it and what it holds", () => {
      const moved = cross(
        page(
          '<div class="card"><b class="card-title">a</b></div>',
          '.card { background: red; padding: 4px } .card .card-title { color: blue }',
        ),
        page(''),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<div class="card" style="background: red; padding: 4px"><b class="card-title" style="color: blue">a</b></div>',
      )
    })

    it('writes what it inherited, and the variable that names', () => {
      const moved = cross(
        page(
          '<i>a</i>',
          ':root { --ink: navy } body { color: var(--ink); font-size: 18px }',
        ),
        page(''),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<i style="color: var(--ink); font-size: 18px; --ink: navy">a</i>',
      )
    })

    it('writes no type an empty box inherited, only the color its border draws in', () => {
      const moved = cross(
        page('<div></div>', 'body { color: navy; font-size: 18px }'),
        page(''),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe('<div style="color: navy"></div>')
    })

    it('writes nothing the new frame draws alike', () => {
      const css = '.card { background: red } body { color: navy }'

      const moved = cross(
        page('<div class="card">a</div>', css),
        page('', css),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe('<div class="card">a</div>')
    })

    it("beats a rule of the new frame's that reads otherwise", () => {
      const moved = cross(
        page('<div class="card">a</div>', '.card { background: red }'),
        page('', '.card { background: green }'),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<div class="card" style="background: red">a</div>',
      )
    })

    it('undoes a property only a rule of the new frame sets on it', () => {
      const moved = cross(
        page('<div class="card">a</div>', '.card { background: red }'),
        page('', '.card { padding: 24px }'),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<div class="card" style="background: red; padding: revert">a</div>',
      )
    })

    it('undoes what only the new frame would have it inherit', () => {
      const moved = cross(
        page('<p>a</p>'),
        page('', 'body { font-family: Georgia }'),
        [{ index: 3 }],
      )

      expect(bodyOf(moved)).toBe('<p style="font-family: initial">a</p>')
    })

    it('takes the sheet both frames share over the browser where a new rule beat it', () => {
      const moved = cross(
        page('<p>a</p>'),
        page('', 'p { color: red }'),
        [{ index: 3 }],
        undefined,
        'p { color: navy }',
      )

      expect(bodyOf(moved)).toBe('<p style="color: navy">a</p>')
    })

    it('keeps a shorthand a longhand of the new frame would split', () => {
      const moved = cross(
        page('<div class="card">a</div>', '.card { padding: 4px }'),
        page('', '.card { padding: 4px; padding-left: 24px }'),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<div class="card" style="padding: 4px">a</div>',
      )
    })

    it('keeps a longhand over the shorthand the new frame sets', () => {
      const moved = cross(
        page('<div class="card">a</div>', '.card { padding-left: 4px }'),
        page('', '.card { padding: 24px }'),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<div class="card" style="padding: revert; padding-left: 4px">a</div>',
      )
    })

    it('leaves a heading the size the browser gives it, past what its frame inherits', () => {
      const moved = cross(
        page('<h1>a</h1>', 'body { font-size: 18px; color: navy }'),
        page(''),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe('<h1 style="color: navy">a</h1>')
    })

    it('keeps its own style over the rule it beat', () => {
      const moved = cross(
        page(
          '<i style="background-color: teal">a</i>',
          'i { background: red; opacity: 0.5 }',
        ),
        page(''),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe(
        '<i style="background-color: teal; opacity: 0.5">a</i>',
      )
    })

    it('leaves out a rule that styles it in some views alone', () => {
      const moved = cross(
        page(
          '<i>a</i>',
          '@media (prefers-color-scheme: dark) { i { color: red } }',
        ),
        page(''),
        [{ index: 4 }],
      )

      expect(bodyOf(moved)).toBe('<i>a</i>')
    })
  })

  describe('a text whose frames turn it differently', () => {
    const FLIPPED = '<main style="scale: -1 1"><b></b></main>'
    const into = (target: ReturnType<typeof page>) => ({
      parent: target.first,
      before: null,
    })

    it('takes the opposite flip going into a flipped shape', () => {
      const target = page(FLIPPED)

      const moved = cross(
        page('<p>a</p>'),
        target,
        [{ index: 3, at: { left: 4, top: 5 } }],
        into(target),
      )

      expect(bodyOf(moved)).toContain(
        '<p style="position: absolute; left: 4px; top: 5px; scale: -1 1">a</p>',
      )
    })

    it('drops the flip the tool wrote coming out to a plain parent', () => {
      const source = page(
        '<main style="scale: -1 1"><p style="scale: -1 1">a</p></main>',
      )

      const moved = cross(source, page(''), [{ index: 4 }])

      expect(bodyOf(moved)).toBe('<p>a</p>')
    })

    it('writes no flip between two shapes flipped alike, nor on a shape', () => {
      const target = page(FLIPPED)

      const moved = cross(
        page('<main style="scale: -1 1"><p>a</p></main><i></i>'),
        target,
        [{ index: 4 }, { index: 5 }],
        into(target),
      )

      expect(bodyOf(moved)).toBe(
        '<main style="scale: -1 1"><b></b><p>a</p><i></i></main>',
      )
    })
  })
})
