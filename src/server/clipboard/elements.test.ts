import { describe, expect, it } from 'vitest'

import { frameFrom } from '../checks/frame-source'
import { holdElements, pasteElements } from './elements'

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

function hold(source: ReturnType<typeof page>, indexes: readonly number[]) {
  return holdElements(frame('a', source.html), indexes, [])
}

function paste(
  source: ReturnType<typeof page>,
  indexes: readonly number[],
  target: ReturnType<typeof page>,
  gap = { parent: target.body, before: null as number | null },
) {
  const held = hold(source, indexes)
  if (!held.ok) return held
  return pasteElements(target.html, held.held, gap, {
    target: (html) => frame('b', html),
    sheets: [],
  })
}

/** What the target's body holds after a paste that landed. */
function bodyOf(pasted: ReturnType<typeof paste>): string {
  return pasted.ok
    ? pasted.target.html.replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, '')
    : pasted.detail
}

describe('holdElements', () => {
  it('holds each outermost element in document order, an inner one going with its outer', () => {
    const held = hold(page('<p>a</p><div><b>b</b></div>'), [5, 4, 3])

    expect(held).toMatchObject({
      ok: true,
      held: {
        project: 'p',
        items: [
          { index: 3, markup: '<p>a</p>' },
          { index: 4, markup: '<div><b>b</b></div>' },
        ],
      },
    })
  })

  it.each([
    ['a locked element', '<p data-locked>a</p>'],
    ['a part of a component copy', '<fb-card><p>a</p></fb-card>'],
  ])('refuses %s, holding nothing', (_case, body) => {
    const index = body.startsWith('<fb-card') ? 4 : 3

    expect(hold(page(body), [index])).toMatchObject({
      ok: false,
      reason: 'invalid-container',
    })
  })
})

describe('pasteElements', () => {
  it('lands an element in the flow at the gap, leaving the frame it was copied from alone', () => {
    const target = page('<u>x</u>')

    const pasted = paste(page('<i>a</i>'), [3], target, {
      parent: target.body,
      before: target.first,
    })

    expect(bodyOf(pasted)).toBe('<i>a</i><u>x</u>')
  })

  it('keeps the look its own frame gave it under a class the new frame styles otherwise', () => {
    const pasted = paste(
      page('<b class="tag">a</b>', '.tag { color: red }'),
      [4],
      page('', '.tag { color: blue }'),
    )

    expect(bodyOf(pasted)).toBe('<b class="tag" style="color: red">a</b>')
  })

  it('keeps a placed element at its own offsets, last in the parent', () => {
    const target = page('<u>x</u>')

    const pasted = paste(
      page('<i style="position: absolute; left: 10px; top: 20px">a</i>'),
      [3],
      target,
      { parent: target.body, before: target.first },
    )

    expect(bodyOf(pasted)).toBe(
      '<u>x</u><i style="position: absolute; left: 10px; top: 20px">a</i>',
    )
  })

  it('answers each pasted element by its index, in file order', () => {
    const pasted = paste(page('<i>a</i><b>b</b>'), [3, 4], page('<u>x</u>'))

    expect(pasted).toMatchObject({ ok: true, target: { indexes: [4, 5] } })
  })
})
