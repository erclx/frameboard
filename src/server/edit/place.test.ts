import { describe, expect, it } from 'vitest'

import { parseFrame } from './address'
import { hideElement } from './hide'
import { placeElement, type PlaceFacts, standInFlow } from './place'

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

describe('placeElement', () => {
  it('writes one tag for a child of body, which anchors to the frame', () => {
    const source = '<body><p>x</p></body>'

    const placed = placeElement(
      source,
      3,
      { left: 10, top: 20 },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="position: absolute; left: 10px; top: 20px">x</p></body>',
    })
    expect(placed.ok && placed.spans).toHaveLength(1)
  })

  it('writes the static parent then the element, and nothing else', () => {
    const source = '<body><section><div><p>x</p></div></section></body>'

    const placed = placeElement(
      source,
      5,
      { left: 4, top: 8 },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><section><div style="position: relative"><p style="position: absolute; left: 4px; top: 8px">x</p></div></section></body>',
    })
    expect(placed.ok && placed.spans.map((span) => span.index)).toEqual([4, 5])
  })

  it('leaves a parent a rule already positions alone', () => {
    const source = '<body><div class="card"><p>x</p></div></body>'

    const placed = placeElement(
      source,
      4,
      { left: 0, top: 0 },
      factsFor(source, { 3: { position: 'relative' } }),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><div class="card"><p style="position: absolute; left: 0px; top: 0px">x</p></div></body>',
    })
    expect(placed.ok && placed.spans).toHaveLength(1)
  })

  it('writes the rendered size only on an axis no rule sizes', () => {
    const source = '<body><div></div></body>'

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2, width: 120.333, height: 40 },
      factsFor(source, { 3: { width: true } }),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><div style="position: absolute; left: 1px; top: 2px; height: 40px"></div></body>',
      sized: ['height'],
    })
  })

  it('writes no size on an element holding text alone, so placed text hugs', () => {
    const source = '<body><p>Hello there</p></body>'

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2, width: 1424, height: 18 },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="position: absolute; left: 1px; top: 2px">Hello there</p></body>',
      sized: [],
    })
  })

  it('keeps one line of text on its line with nowrap and no size', () => {
    const source = '<body><p>Hello there</p></body>'

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2, width: 275, height: 18, line: 'nowrap' },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="position: absolute; left: 1px; top: 2px; white-space: nowrap">Hello there</p></body>',
      sized: [],
    })
  })

  it('keeps wrapped text at its rendered width and no height', () => {
    const source = '<body><p>Hello there</p></body>'

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2, width: 103, height: 36, line: 'wrap' },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="position: absolute; left: 1px; top: 2px; width: 103px">Hello there</p></body>',
      sized: ['width'],
    })
  })

  it.each([
    ['a percentage', 'width: 100%', { width: '100%' }, 'width: 240px'],
    ['an auto size', 'width: auto', { width: 'auto' }, 'width: 240px'],
    ['no stated length', 'width: 12em', undefined, 'width: 12em'],
  ])(
    'pins the rendered width over %s a drag would count from its new parent',
    (_case, stated, counted, kept) => {
      const source = `<body><div style="${stated}"><i></i></div></body>`

      const placed = placeElement(
        source,
        3,
        { left: 1, top: 2, width: 240, pin: true },
        factsFor(source, { 3: { width: true, ...(counted && { counted }) } }),
      )

      expect(placed).toMatchObject({
        ok: true,
        html: `<body><div style="${kept}; position: absolute; left: 1px; top: 2px"><i></i></div></body>`,
      })
    },
  )

  it('keeps a length a percentage limit cuts through a drag and back in flow', () => {
    const source =
      '<body><div style="width: 300px; max-width: 100%"><i></i></div></body>'
    const facts = factsFor(source, {
      3: { width: true, limited: { width: '100%' } },
    })

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2, width: 100, pin: true },
      facts,
    )

    const back = placed.ok
      ? placeElement(placed.html, 3, null, facts, placed.sized)
      : placed

    expect(placed).toMatchObject({ ok: true, sized: [] })
    expect(back).toMatchObject({ ok: true, html: source })
  })

  it('pins a percentage on one line of text, which aligns in it, and lets an auto one hug', () => {
    const line = (width: string) => {
      const source = `<body><p style="width: ${width}">Hi</p></body>`
      const placed = placeElement(
        source,
        3,
        { left: 1, top: 2, width: 240, line: 'nowrap', pin: true },
        factsFor(source, { 3: { width: true, counted: { width } } }),
      )
      return placed.ok && placed.sized
    }

    expect([line('100%'), line('auto')]).toEqual([['width'], []])
  })

  it('leaves a hugging static parent hugging what stays in its flow, writing only its position', () => {
    const source =
      '<body><div style="display: flex; flex-direction: column"><p>Hi</p><div></div></div></body>'

    const placed = placeElement(
      source,
      4,
      { left: 0, top: 0, line: 'nowrap' },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><div style="display: flex; flex-direction: column; position: relative"><p style="position: absolute; left: 0px; top: 0px; white-space: nowrap">Hi</p><div></div></div></body>',
    })
    expect(placed.ok && placed.spans.map((span) => span.index)).toEqual([3, 4])
  })

  it('keeps the fixed width a parent states when its child is placed', () => {
    const source =
      '<body><div style="display: flex; width: 200px"><p>x</p></div></body>'

    const placed = placeElement(
      source,
      4,
      { left: 0, top: 0 },
      factsFor(source, { 3: { width: true } }),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><div style="display: flex; width: 200px; position: relative"><p style="position: absolute; left: 0px; top: 0px">x</p></div></body>',
    })
  })

  it('writes the rendered size on text holding an element', () => {
    const source = '<body><p>Hello <b>there</b></p></body>'

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2, width: 120, height: 18 },
      factsFor(source),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="position: absolute; left: 1px; top: 2px; width: 120px; height: 18px">Hello <b>there</b></p></body>',
      sized: ['width', 'height'],
    })
  })

  it('drops the sizes back in flow names and keeps the rest', () => {
    const source =
      '<body><p style="position: absolute; left: 3px; top: 4px; width: 80px; height: 40px">x</p></body>'

    const placed = placeElement(source, 3, null, factsFor(source), ['height'])

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="width: 80px">x</p></body>',
    })
  })

  describe('back in flow beside what an older placement froze', () => {
    const FROZEN =
      '<body><div style="display: flex; position: relative; width: 274.77px; height: 161px"><p style="position: absolute; left: 0px; top: 0px; white-space: nowrap">Hi</p><b>x</b></div></body>'

    it('keeps the parent sizes with nothing remembered, as a picked Fixed size is kept', () => {
      const placed = placeElement(FROZEN, 4, null, factsFor(FROZEN))

      expect(placed.ok && placed.html).toContain(
        '<div style="display: flex; position: relative; width: 274.77px; height: 161px">',
      )
    })

    it('still drops a frozen size a release names while the file states it', () => {
      const placed = placeElement(FROZEN, 4, null, factsFor(FROZEN), [], {
        parent: { width: '274.77px' },
      })

      expect(placed.ok && placed.html).toContain(
        '<div style="display: flex; position: relative; height: 161px">',
      )
    })

    it('keeps a parent size changed since a release named it', () => {
      const source = FROZEN.replace('width: 274.77px', 'width: 300px')

      const placed = placeElement(source, 4, null, factsFor(source), [], {
        parent: { width: '274.77px' },
      })

      expect(placed.ok && placed.html).toContain('width: 300px')
    })
  })

  describe('back in flow taking off nowrap', () => {
    it('drops the nowrap text alone states, with nothing remembered', () => {
      const source =
        '<body><p style="position: absolute; left: 0px; top: 0px; white-space: nowrap">Hi</p></body>'

      const placed = placeElement(source, 3, null, factsFor(source))

      expect(placed).toMatchObject({ ok: true, html: '<body><p>Hi</p></body>' })
    })

    it('keeps the nowrap of an element holding more than text', () => {
      const source =
        '<body><p style="position: absolute; left: 0px; top: 0px; white-space: nowrap">Hi <b>x</b></p></body>'

      const placed = placeElement(source, 3, null, factsFor(source))

      expect(placed.ok && placed.html).toContain(
        '<p style="white-space: nowrap">',
      )
    })
  })

  it('writes position static back in flow where only a rule places the element', () => {
    const source = '<body><p class="badge">x</p></body>'

    const placed = placeElement(
      source,
      3,
      null,
      factsFor(source, { 3: { position: 'absolute' } }),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p class="badge" style="position: static">x</p></body>',
    })
  })

  it('refuses a static parent holding another element anchored above it', () => {
    const source = '<body><div><p>x</p><span><i>badge</i></span></div></body>'

    const placed = placeElement(
      source,
      4,
      { left: 0, top: 0 },
      factsFor(source, { 6: { position: 'absolute' } }),
    )

    expect(placed).toMatchObject({ ok: false, reason: 'reanchors-descendant' })
  })

  it('places beside an absolute descendant a positioned wrapper already anchors', () => {
    const source = '<body><div><p>x</p><span><i>badge</i></span></div></body>'

    const placed = placeElement(
      source,
      4,
      { left: 0, top: 0 },
      factsFor(source, {
        5: { position: 'relative' },
        6: { position: 'absolute' },
      }),
    )

    expect(placed).toMatchObject({ ok: true })
  })

  it('puts a placed element back in the flow and keeps its sizes', () => {
    const source =
      '<body><p style="position: absolute; left: 3px; top: 4px; width: 80px">x</p></body>'

    const placed = placeElement(source, 3, null, factsFor(source))

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><p style="width: 80px">x</p></body>',
    })
  })

  it('refuses an index naming no element', () => {
    const source = '<body><p>x</p></body>'

    const placed = placeElement(
      source,
      9,
      { left: 0, top: 0 },
      factsFor(source),
    )

    expect(placed).toMatchObject({ ok: false, reason: 'invalid-address' })
  })
})

describe('placing a component copy', () => {
  const place = (source: string, spot: Parameters<typeof placeElement>[2]) =>
    placeElement(source, 3, spot, factsFor(source))

  it('gives its tag the box the offsets need, and no nowrap on the text it carries', () => {
    const placed = place('<body><fb-chip>New</fb-chip></body>', {
      left: 40,
      top: 60,
      line: 'nowrap',
    })

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><fb-chip style="position: absolute; left: 40px; top: 60px; display: block">New</fb-chip></body>',
      sized: [],
    })
  })

  it('writes the width a drag pinned and no height, which the main gives it', () => {
    const placed = place('<body><fb-card>Hi</fb-card></body>', {
      left: 1,
      top: 2,
      width: 684,
      height: 40,
      pin: true,
    })

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><fb-card style="position: absolute; left: 1px; top: 2px; width: 684px; display: block">Hi</fb-card></body>',
      sized: ['width'],
    })
  })

  it('leaves a tag whose main gives it a box as that main draws it', () => {
    const source = '<body><fb-row></fb-row></body>'

    const placed = placeElement(
      source,
      3,
      { left: 1, top: 2 },
      factsFor(source, { 3: { boxed: true } }),
    )

    expect(placed).toMatchObject({
      ok: true,
      html: '<body><fb-row style="position: absolute; left: 1px; top: 2px"></fb-row></body>',
    })
  })

  it.each([
    ['an inline block', 'display: inline-block'],
    ['a block', 'display: block'],
  ])('keeps %s someone wrote, in the place and back in flow', (_case, own) => {
    const source = `<body><fb-chip style="${own}"></fb-chip></body>`

    const placed = place(source, { left: 1, top: 2 })
    const back = placed.ok ? place(placed.html, null) : placed

    expect(placed).toMatchObject({
      ok: true,
      html: `<body><fb-chip style="${own}; position: absolute; left: 1px; top: 2px"></fb-chip></body>`,
    })
    expect(back).toMatchObject({ ok: true, html: source })
  })

  it('carries nothing the placement wrote once back in the flow', () => {
    const source = '<body><fb-card style="opacity: 0.5"></fb-card></body>'
    const placed = place(source, { left: 1, top: 2, width: 684, pin: true })

    const back = placed.ok ? place(placed.html, null) : placed

    expect(back).toMatchObject({ ok: true, html: source })
  })

  describe('while it is hidden', () => {
    it('keeps the box for the show rather than showing it', () => {
      const placed = place(
        '<body><fb-chip hidden="" style="display: none"></fb-chip></body>',
        { left: 1, top: 2 },
      )

      expect(placed).toMatchObject({
        ok: true,
        html: '<body><fb-chip hidden="" style="position: absolute; left: 1px; top: 2px; display: none" data-shown-display="block"></fb-chip></body>',
      })
      expect(placed.ok && placed.spans).toHaveLength(1)
    })

    it("hides it by its own style too where a frame's rule did, which the box would beat", () => {
      const source = '<body><fb-chip hidden=""></fb-chip></body>'

      const placed = placeElement(
        source,
        3,
        { left: 1, top: 2 },
        factsFor(source, { 3: { undrawn: true } }),
      )

      expect(placed).toMatchObject({
        ok: true,
        html: '<body><fb-chip hidden="" style="position: absolute; left: 1px; top: 2px; display: none" data-shown-display="block"></fb-chip></body>',
      })
    })

    it('takes the box back in the flow once a show brought it out', () => {
      const placed = place(
        '<body><fb-chip hidden="" style="display: none"></fb-chip></body>',
        { left: 1, top: 2 },
      )
      const shown = placed.ok
        ? hideElement(placed.html, 3, false, () => true)
        : placed

      const back = shown.ok ? place(shown.html, null) : shown

      expect(shown.ok && shown.html).toContain('display: block')
      expect(back).toMatchObject({
        ok: true,
        html: '<body><fb-chip></fb-chip></body>',
      })
    })

    it('brings back no box with the show once it is in the flow again', () => {
      const placed = place(
        '<body><fb-chip hidden="" style="position: absolute; left: 1px; top: 2px; display: none" data-shown-display="block"></fb-chip></body>',
        null,
      )

      expect(placed).toMatchObject({
        ok: true,
        html: '<body><fb-chip hidden="" style="display: none"></fb-chip></body>',
      })
    })

    it('keeps the display someone wrote for the show', () => {
      const source =
        '<body><fb-chip hidden="" style="display: none" data-shown-display="inline-block"></fb-chip></body>'

      const placed = place(source, { left: 1, top: 2 })
      const back = placed.ok ? place(placed.html, null) : placed

      expect(placed.ok && placed.html).toContain(
        'data-shown-display="inline-block"',
      )
      expect(back).toMatchObject({ ok: true, html: source })
    })
  })
})

describe('standInFlow', () => {
  it('takes the box a placement gave a component copy', () => {
    const source =
      '<body><fb-chip style="position: absolute; left: 4px; top: 6px; display: block"></fb-chip></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, { 3: { position: 'absolute' } }),
    )

    expect(stood).toMatchObject({
      ok: true,
      html: '<body><fb-chip style="position: relative; inset: auto"></fb-chip></body>',
    })
  })

  it('drops the offsets of a placed element and keeps it the box its own count from', () => {
    const source =
      '<body><div style="position: absolute; left: 300px; top: 40px; width: 80px"><i></i></div></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, { 3: { position: 'absolute' } }),
    )

    expect(stood).toMatchObject({
      ok: true,
      html: '<body><div style="position: relative; width: 80px; inset: auto"><i></i></div></body>',
    })
  })

  it('writes over the offsets a rule places the element at', () => {
    const source = '<body><div class="toast">x</div></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, { 3: { position: 'fixed' } }),
    )

    expect(stood).toMatchObject({
      ok: true,
      html: '<body><div class="toast" style="position: relative; inset: auto">x</div></body>',
    })
  })

  it.each([
    ['translate(-50%, -50%)', 'none'],
    ['translateX(-50%) rotate(5deg)', 'rotate(5deg)'],
    ['scale(2)translate3d(0, calc(1px + (2px * 3)), 0)', 'scale(2)'],
    ['rotate(5deg)\ntranslateX(-50%)', 'rotate(5deg)'],
    [
      'translateX(-50%)\n\tmatrix(1, 0, 0,\n1, 0, 0)',
      'matrix(1, 0, 0, 1, 0, 0)',
    ],
  ])(
    'clears the shift %j centers an element by, keeping %s',
    (transform, kept) => {
      const source = '<body><div class="dialog">x</div></body>'

      const stood = standInFlow(
        source,
        3,
        factsFor(source, { 3: { position: 'absolute', transform } }),
      )

      expect(stood).toMatchObject({
        ok: true,
        html: `<body><div class="dialog" style="position: relative; inset: auto; transform: ${kept}">x</div></body>`,
      })
    },
  )

  it("rewrites the shift an element's own style states", () => {
    const source =
      '<body><div style="position: absolute; left: 50%; transform: translateX(-50%) rotate(5deg)">x</div></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, {
        3: {
          position: 'absolute',
          transform: 'translateX(-50%) rotate(5deg)',
        },
      }),
    )

    expect(stood).toMatchObject({
      ok: true,
      html: '<body><div style="position: relative; transform: rotate(5deg); inset: auto">x</div></body>',
    })
  })

  it('clears a shift the translate property makes', () => {
    const source = '<body><div class="dialog">x</div></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, {
        3: { position: 'fixed', translate: '-50% -50%' },
      }),
    )

    expect(stood).toMatchObject({
      ok: true,
      html: '<body><div class="dialog" style="position: relative; inset: auto; translate: none">x</div></body>',
    })
  })

  it('writes no transform over one that shifts nothing', () => {
    const source = '<body><div class="tilted">x</div></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, {
        3: { position: 'absolute', transform: 'rotate(5deg)' },
      }),
    )

    expect(stood).toMatchObject({
      ok: true,
      html: '<body><div class="tilted" style="position: relative; inset: auto">x</div></body>',
    })
  })

  it('leaves an element in the flow as it is', () => {
    const source =
      '<body><div style="position: relative; left: 4px">x</div></body>'

    const stood = standInFlow(
      source,
      3,
      factsFor(source, { 3: { position: 'relative' } }),
    )

    expect(stood).toMatchObject({ ok: true, html: source })
  })
})
