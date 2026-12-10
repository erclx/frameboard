import { describe, expect, it } from 'vitest'

import {
  mainParts,
  mainSlots,
  mainSurface,
  mainVariants,
  variantCopies,
} from './variants'

describe('mainSurface', () => {
  it('lays out a labeled copy for each variant the main reads', () => {
    const surface = mainSurface(
      'fb-button',
      '<style>:host([variant="primary"]) b {} :host([variant="ghost"]) b {}</style><b><slot>Go</slot></b>',
    )

    expect(surface).toContain(
      '<figure><figcaption>primary</figcaption><fb-button variant="primary"></fb-button></figure>',
    )
    expect(surface).toContain(
      '<figure><figcaption>ghost</figcaption><fb-button variant="ghost"></fb-button></figure>',
    )
  })

  it('escapes a value in its label', () => {
    const surface = mainSurface(
      'fb-chip',
      '<style>:host([tone="<b>"]) i {}</style><i></i>',
    )

    expect(surface).toContain('<figcaption>&lt;b&gt;</figcaption>')
  })
})

/** A main whose head holds `css` and whose body holds `body`. */
function mainOf(css: string, body = '<button><slot>Go</slot></button>') {
  return `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`
}

describe('mainVariants', () => {
  it('reads each property and its values in the order the sheet first names them', () => {
    const variants = mainVariants(
      mainOf(
        ':host([variant="primary"]) button { color: red }\n:host([size="sm"]) button { font-size: 12px }\n:host([variant="ghost"]) button { color: gray }\n:host([size="md"]) button {}',
      ),
    )

    expect(variants).toEqual([
      { name: 'size', values: ['sm', 'md'] },
      { name: 'variant', values: ['primary', 'ghost'] },
    ])
  })

  it('reads a value written in single quotes or bare, each once', () => {
    const variants = mainVariants(
      mainOf(
        ':host([tone=\'calm\']) b {}\n:host([tone=loud]) b {}\n:host([tone="calm"]):hover b {}',
      ),
    )

    expect(variants).toEqual([{ name: 'tone', values: ['calm', 'loud'] }])
  })

  it('skips an attribute named with no value, which is no variant', () => {
    expect(mainVariants(mainOf(':host([disabled]) b {}'))).toEqual([])
  })

  it('reads none from a main with no style', () => {
    expect(mainVariants('<b>Bold</b>')).toEqual([])
  })
})

describe('mainSlots', () => {
  it('names the default slot first, then each named slot once', () => {
    const slots = mainSlots(
      mainOf(
        '',
        '<div><slot name="icon"></slot><slot>Go</slot><slot name="icon"></slot><slot name="hint"></slot></div>',
      ),
    )

    expect(slots).toEqual(['', 'icon', 'hint'])
  })

  it('reads none from a main with no slot', () => {
    expect(mainSlots(mainOf('', '<hr>'))).toEqual([])
  })
})

describe('mainParts', () => {
  it('reads none from a main naming none', () => {
    expect(mainParts(mainOf('', '<button><slot></slot></button>'))).toEqual([])
  })

  it('reads a part by its name', () => {
    expect(mainParts(mainOf('', '<b part="label"></b>'))).toEqual(['label'])
  })

  it('names each part of an element naming two, once over the main in document order', () => {
    const parts = mainParts(
      mainOf(
        '',
        '<div part="box"><i part="label icon"></i><b part="label"></b></div>',
      ),
    )

    expect(parts).toEqual(['box', 'label', 'icon'])
  })

  it('skips a name no ::part() rule could write as it stands', () => {
    expect(mainParts(mainOf('', '<b part="a.b 1st label"></b>'))).toEqual([
      'label',
    ])
  })
})

describe('variantCopies', () => {
  it('lays out one copy per combination of values, each labeled', () => {
    const copies = variantCopies('fb-button', [
      { name: 'size', values: ['sm', 'md'] },
      { name: 'variant', values: ['primary', 'ghost'] },
    ])

    expect(copies.map((copy) => copy.label)).toEqual([
      'sm · primary',
      'sm · ghost',
      'md · primary',
      'md · ghost',
    ])
    expect(copies[1]?.markup).toBe(
      '<fb-button size="sm" variant="ghost"></fb-button>',
    )
  })

  it('lays out the bare copy for a main with no variants', () => {
    expect(variantCopies('fb-card', [])).toEqual([
      { label: 'fb-card', markup: '<fb-card></fb-card>' },
    ])
  })

  it('stops at the cap, so a main with many values stays one row', () => {
    const copies = variantCopies('fb-chip', [
      { name: 'a', values: ['1', '2', '3', '4'] },
      { name: 'b', values: ['1', '2', '3', '4'] },
    ])

    expect(copies).toHaveLength(12)
  })

  it('escapes a value that would close its attribute', () => {
    const [copy] = variantCopies('fb-chip', [{ name: 'tone', values: ['a"b'] }])

    expect(copy?.markup).toBe('<fb-chip tone="a&quot;b"></fb-chip>')
  })
})
