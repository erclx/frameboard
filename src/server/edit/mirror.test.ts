import { describe, expect, it } from 'vitest'

import { frameFrom } from '../checks/frame-source'
import { elementPlaceFacts } from './elements'
import { keptReading, mirrorsAbove, UPRIGHT } from './mirror'

const factsOf = (html: string) =>
  elementPlaceFacts(
    frameFrom({ root: '/board', project: 'p', page: 'home', name: 'a' }, html),
    [],
  )

/** A frame holding `body`, its first element at 4 past the stylesheet. */
const page = (body: string, css = '') =>
  `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`

const FLIPPED = { x: true, y: false }

describe('mirrorsAbove', () => {
  it('counts every flip above the element and none of its own', () => {
    const html = page(
      '<main style="scale: -1 -1"><div class="card"><p style="scale: 1 -1">a</p></div></main>',
      '.card { transform: scaleX(-1) }',
    )

    expect(mirrorsAbove(html, 6, factsOf(html))).toEqual({ x: false, y: true })
  })
})

describe('keptReading', () => {
  /** What the body holds once the first element is read as drawn under `was`. */
  function kept(body: string, was = UPRIGHT, index = 4, css = '') {
    const result = keptReading(page(body, css), index, was, factsOf)
    return result.ok
      ? result.html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, '')
      : result.detail
  }

  it('writes the opposite flip on a text that is now mirrored', () => {
    expect(kept('<main style="scale: -1 1"><p></p></main>', UPRIGHT, 5)).toBe(
      '<main style="scale: -1 1"><p style="scale: -1 1"></p></main>',
    )
  })

  it('drops the flip of a text inside a card coming out of a flipped shape', () => {
    expect(
      kept('<div><p style="color: red; scale: -1 1">a</p></div>', FLIPPED),
    ).toBe('<div><p style="color: red">a</p></div>')
  })

  it('keeps the size a person scaled it to', () => {
    expect(kept('<p style="scale: 2 1.5">a</p>', FLIPPED)).toBe(
      '<p style="scale: -2 1.5">a</p>',
    )
  })

  it('states its own scale over the one a rule gives', () => {
    expect(kept('<p class="m">a</p>', FLIPPED, 4, '.m { scale: -1 1 }')).toBe(
      '<p class="m" style="scale: 1 1">a</p>',
    )
  })

  it.each([
    ['a text holding bold words', '<p>a <b>c</b></p>'],
    ['a button', '<button>Go</button>'],
  ])('reads %s as words', (_name, body) => {
    expect(kept(body, FLIPPED)).toContain('scale: -1 1')
  })

  it.each([
    ['a shape', '<div></div>'],
    ['a card holding a text', '<div><p>a</p></div>'],
    ['an icon', '<svg></svg>'],
    ['a component copy', '<fb-card>a</fb-card>'],
    ['a text scaled in 3D', '<p style="scale: 1 1 2">a</p>'],
  ])('leaves %s to draw as its place does', (_name, body) => {
    expect(kept(body, FLIPPED)).toBe(body)
  })
})
