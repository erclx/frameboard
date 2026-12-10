import { describe, expect, it } from 'vitest'

import { parseFrame } from './address'
import { type PartChange, partStyles, writePartRule } from './part-rule'

/** A frame whose head holds `head` and whose body holds `body`. */
function page(head: string, body = '<fb-button id="save">Save</fb-button>') {
  return `<!doctype html>\n<html lang="en">\n<head>${head}</head>\n<body>\n${body}\n</body>\n</html>\n`
}

/** The index of the first `fb-button` in a frame. */
function copyIn(source: string): number {
  return parseFrame(source).elements.findIndex(
    (element) => element.tagName === 'fb-button',
  )
}

function set(property: string, value: string): PartChange {
  return { kind: 'style', property, value }
}

/** The frame once its copy's `label` part takes `change`. */
function written(source: string, change: PartChange, part = 'label') {
  const result = writePartRule(source, copyIn(source), part, change)
  if (!result.ok) throw new Error(result.detail)
  return result
}

/** Why the change to the copy's part was refused. */
function refusal(source: string, change: PartChange, part = 'label') {
  const result = writePartRule(source, copyIn(source), part, change)
  if (result.ok) throw new Error('The change was written')
  return result.reason
}

describe('writePartRule', () => {
  describe('where the copy has no rule', () => {
    it('adds one at the end of the sheet, keeping every other byte', () => {
      const source = page(
        "<style>\n  h1{color:RED} /* Agent's own. */\n  fb-button::part(label) { color: gray; }\n</style>",
      )

      const result = written(source, set('color', 'var(--primary)'))

      expect(result.html).toBe(
        source.replace(
          '\n</style>',
          '\n  #save::part(label) {\n    color: var(--primary);\n  }\n</style>',
        ),
      )
    })

    it('keeps a CRLF frame on CRLF', () => {
      const result = written(
        page('<style>\nh1 { color: red; }\n</style>').replaceAll('\n', '\r\n'),
        set('color', 'blue'),
      )

      expect(result.html).not.toMatch(/(?<!\r)\n/)
    })

    it('writes the rule into the last sheet of several', () => {
      const result = written(
        page('<style>h1 {}</style><style>h2 {}</style>'),
        set('color', 'blue'),
      )

      expect(result.html).toContain(
        '<style>h1 {}</style><style>h2 {}\n#save::part(label) {\n  color: blue;\n}\n</style>',
      )
    })

    it('skips a sheet only some media reads', () => {
      const result = written(
        page('<style>h1 {}</style><style media="print">h2 {}</style>'),
        set('color', 'blue'),
      )

      expect(result.html).toContain('<style media="print">h2 {}</style>')
    })

    it('adds a sheet to the head of a frame holding none, and answers where the copy moved', () => {
      const source = page('\n  <title>Settings</title>\n')

      const result = written(source, set('color', 'blue'))

      expect(result.html).toContain(
        '</title>\n  <style>\n  #save::part(label) {\n',
      )
      expect(result.html).toContain(
        '    color: blue;\n  }\n  </style>\n</head>',
      )
      expect(result.index).toBe(copyIn(source) + 1)
      expect(result.added).toBe(3)
    })
  })

  describe('the copy’s id', () => {
    it('keeps the one it holds', () => {
      const result = written(page('<style></style>'), set('color', 'blue'))

      expect(result.html).toContain('<fb-button id="save">Save</fb-button>')
    })

    it('adds one where it has none, past any the frame holds', () => {
      const result = written(
        page(
          '<style></style>',
          '<fb-button>Save</fb-button><p id="fb-button-1"></p>',
        ),
        set('color', 'blue'),
      )

      expect(result.html).toContain(
        '<fb-button id="fb-button-2">Save</fb-button>',
      )
      expect(result.html).toContain('#fb-button-2::part(label) {')
    })

    it('never takes one a stale rule still names', () => {
      const result = written(
        page(
          '<style>#fb-button-1::part(icon) { color: red; }</style>',
          '<fb-button>Save</fb-button>',
        ),
        set('color', 'blue'),
      )

      expect(result.html).toContain('<fb-button id="fb-button-2">')
    })

    it('escapes one CSS could not read as written', () => {
      const source = page(
        '<style></style>',
        '<fb-button id="1st:save">Save</fb-button>',
      )

      const result = written(source, set('color', 'blue'))

      expect(result.html).toContain('#\\31 st\\:save::part(label) {')
      expect(partStyles(result.html, copyIn(result.html)).get('label')).toEqual(
        { color: 'blue' },
      )
    })
  })

  describe('where the copy has a rule', () => {
    const RULE = page(
      '<style>#save::part(label) {\n  color: red;\n  padding: 4px;\n}\nh1 { margin: 0; }</style>',
    )

    it('changes a declaration it holds', () => {
      const result = written(RULE, set('padding', '8px'))

      expect(result.html).toContain(
        '#save::part(label) {\n  color: red;\n  padding: 8px;\n}\nh1 { margin: 0; }',
      )
    })

    it('adds one it lacks', () => {
      const result = written(RULE, set('font-size', '12px'))

      expect(result.html).toContain(
        '  color: red;\n  padding: 4px;\n  font-size: 12px;\n}',
      )
    })

    it('puts a shorthand past the longhands that would override it', () => {
      const result = written(
        page(
          '<style>#save::part(label) { padding: 4px; padding-top: 9px; }</style>',
        ),
        set('padding', '8px'),
      )

      expect(result.html).toContain(
        '#save::part(label) { padding-top: 9px; padding: 8px; }',
      )
    })

    it('drops a declaration set to nothing', () => {
      const result = written(RULE, set('color', ''))

      expect(result.html).toContain('#save::part(label) {\n  padding: 4px;\n}')
    })

    it('drops the rule with its last declaration', () => {
      const result = written(
        page('<style>\n#save::part(label) { color: red; }\nh1 {}\n</style>'),
        set('color', ''),
      )

      expect(result.html).not.toContain('::part')
      expect(result.html).toContain('h1 {}\n</style>')
    })

    it('drops every rule of the part on a clear, and no other part’s', () => {
      const result = written(
        page(
          '<style>\n#save::part(label) { color: red; }\n#save::part(icon) { color: blue; }\n#save::part( label ) { padding: 0; }\n</style>',
        ),
        { kind: 'clear' },
      )

      expect(result.html).toBe(
        page('<style>\n#save::part(icon) { color: blue; }\n</style>'),
      )
    })
  })

  describe('with nothing to write', () => {
    it.each([
      ['a clear', { kind: 'clear' } as const],
      ['a blank value', set('color', '  ')],
    ])('leaves the frame as it was on %s', (_, change) => {
      const source = page('', '<fb-button>Save</fb-button>')

      expect(written(source, change).html).toBe(source)
    })

    it('leaves the frame as it was on a value the rule already holds', () => {
      const source = page('<style>#save::part(label){color:red}</style>')

      expect(written(source, set('color', 'red')).html).toBe(source)
    })
  })

  describe('refusing', () => {
    const SOURCE = page('<style>h1 {}</style>')

    it.each(['red; margin: 0', 'red }', '</style>', 'rgb(1', '"red', 'red\\'])(
      'the value %s, which would break the sheet',
      (value) => {
        expect(refusal(SOURCE, set('color', value))).toBe('invalid-edit')
      },
    )

    it.each(['label)', 'a b', '1st', 'x{}', ''])(
      'the part name %j, which CSS would read as syntax',
      (part) => {
        expect(refusal(SOURCE, set('color', 'red'), part)).toBe('invalid-edit')
      },
    )

    it('a frame whose sheet does not parse', () => {
      expect(
        refusal(page('<style>h1 { color: "</style>'), set('color', 'red')),
      ).toBe('verify-failed')
    })

    it('an element that is no copy', () => {
      const result = writePartRule(SOURCE, 0, 'label', set('color', 'red'))

      expect(result).toMatchObject({ ok: false, reason: 'invalid-address' })
    })
  })
})

describe('partStyles', () => {
  it('reads what the copy’s own rules set, by part, the last one winning', () => {
    const source = page(
      '<style>#save::part(label) { color: red; padding: 4px; } #save::part(icon) { color: blue; } fb-button::part(label) { color: gray; }</style><style>#save::part(label) { COLOR: green !important; }</style>',
    )

    expect(partStyles(source, copyIn(source))).toEqual(
      new Map([
        ['label', { color: 'green !important', padding: '4px' }],
        ['icon', { color: 'blue' }],
      ]),
    )
  })

  it('reads nothing from a rule under a condition, which the copy may not meet', () => {
    const source = page(
      '<style>@media print { #save::part(label) { color: red; } }</style>',
    )

    expect(partStyles(source, copyIn(source)).size).toBe(0)
  })

  it('reads nothing for a copy with no id', () => {
    const source = page(
      '<style>#save::part(label) { color: red; }</style>',
      '<fb-button>Save</fb-button>',
    )

    expect(partStyles(source, copyIn(source)).size).toBe(0)
  })

  it('reads past a sheet that does not parse', () => {
    const source = page(
      '<style>h1 { color: "</style><style>#save::part(label) { color: red; }</style>',
    )

    expect(partStyles(source, copyIn(source))).toEqual(
      new Map([['label', { color: 'red' }]]),
    )
  })
})
