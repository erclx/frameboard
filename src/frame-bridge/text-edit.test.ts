import { afterEach, describe, expect, it } from 'vitest'

import { type OpenTextEdit, openTextEdit } from './text-edit'

let host: HTMLDivElement | undefined
let edit: OpenTextEdit | null = null

afterEach(() => {
  edit?.cancel()
  edit = null
  host?.remove()
  host = undefined
})

/**
 * A component copy whose main is written indented, as a person writes one,
 * so its shadow root holds runs of white space around and inside the button.
 */
function indentedCopy(parentStyle: string, mainStyle = ''): HTMLElement {
  host = document.createElement('div')
  host.style.cssText = parentStyle
  const element = document.createElement('span')
  element.attachShadow({ mode: 'open' }).innerHTML = `
    <style>:host { display: contents; } button { font: 14px/1 sans-serif; padding: 10px 16px; } ${mainStyle}</style>
    <button>
      <i style="display: inline-block; width: 10px; height: 10px"></i
      ><span><slot>Button</slot></span>
    </button>
  `
  element.textContent = 'Save changes'
  host.append(element)
  document.body.append(host)
  return element
}

function drawn(element: HTMLElement): DOMRect {
  const button = element.shadowRoot?.querySelector('button')
  if (!button) throw new Error('The copy draws no button')
  return button.getBoundingClientRect()
}

describe('openTextEdit on a component copy', () => {
  it('keeps the button its shadow root draws at its size', () => {
    const element = indentedCopy('display: flex')
    const before = drawn(element)

    edit = openTextEdit(element, () => {})

    expect(edit).not.toBeNull()
    expect(drawn(element).width).toBe(before.width)
    expect(drawn(element).height).toBe(before.height)
  })

  it('keeps the copy in place in a parent that lays it out as a line', () => {
    const element = indentedCopy('display: block')
    const before = drawn(element)

    edit = openTextEdit(element, () => {})

    expect(drawn(element).top).toBe(before.top)
    expect(drawn(element).left).toBe(before.left)
  })

  it('leaves white space the main sets on its own elements as written', () => {
    const element = indentedCopy(
      'display: flex',
      'button { white-space: nowrap; }',
    )
    const button = element.shadowRoot?.querySelector('button')
    if (!button) throw new Error('The copy draws no button')

    edit = openTextEdit(element, () => {})

    expect(getComputedStyle(button).whiteSpace).toBe('nowrap')
  })

  it('puts its shadow root back as it was once the edit ends', () => {
    const element = indentedCopy('display: flex')
    const before = element.shadowRoot?.innerHTML
    edit = openTextEdit(element, () => {})

    edit?.cancel()

    expect(element.shadowRoot?.innerHTML).toBe(before)
    expect(element.shadowRoot?.adoptedStyleSheets).toHaveLength(0)
  })
})

describe('the hint in a new Text', () => {
  const HINT = '"Type something"'

  /** Lays `markup` out and opens the empty paragraph it holds for typing. */
  function openIn(
    markup: string,
    end: Parameters<typeof openTextEdit>[1] = () => {},
  ) {
    host = document.createElement('div')
    host.style.cssText =
      'position: absolute; left: 0; top: 0; width: 600px; font: 24px/30px sans-serif; color: #111; background: #fff'
    host.innerHTML = markup
    document.body.append(host)
    const element = host.querySelector('p')
    if (!element) throw new Error('No Text drawn')
    edit = openTextEdit(element, end, undefined, true)
    return element
  }
  const hintOf = (element: Element) =>
    getComputedStyle(element, '::before').content
  /** Types as the browser does, by writing the text and saying so. */
  function type(element: HTMLElement, html: string) {
    element.innerHTML = html
    element.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }
  const TEXT = '<p style="margin: 0; width: fit-content"></p>'

  it('draws while the Text holds no letter, as wide as its words', () => {
    const element = openIn(TEXT)

    expect(hintOf(element)).toBe(HINT)
    expect(element.getBoundingClientRect().width).toBeGreaterThan(100)
    expect(element.getBoundingClientRect().height).toBe(30)
  })

  it('goes on the first letter and comes back once every one is deleted', () => {
    const element = openIn(TEXT)

    type(element, 'H')
    expect(hintOf(element)).toBe('none')

    // The browser leaves a break where the last letter went.
    type(element, '<br>')
    expect(hintOf(element)).toBe(HINT)
  })

  it('holds the caret at its start again once emptied, with no break to push it past', () => {
    const element = openIn(TEXT)
    type(element, 'H')

    type(element, '<br>')

    expect(element.childNodes).toHaveLength(0)
    const selection = getSelection()
    expect([selection?.anchorNode, selection?.anchorOffset]).toEqual([
      element,
      0,
    ])
  })

  it('is never in what the edit answers, nor left on the page', () => {
    const ends: unknown[] = []
    const element = openIn(TEXT, (end) => ends.push(end))
    const sheets = document.adoptedStyleSheets.length

    type(element, 'Hello')
    element.dispatchEvent(new FocusEvent('blur'))

    expect(ends).toEqual([{ kind: 'commit', text: 'Hello', breaks: false }])
    expect(element.outerHTML).toBe(
      '<p style="margin: 0px; width: fit-content;">Hello</p>',
    )
    expect(document.adoptedStyleSheets).toHaveLength(sheets - 1)
  })

  it('answers a Text left blank as closed', () => {
    const ends: unknown[] = []
    const element = openIn(TEXT, (end) => ends.push(end))

    element.dispatchEvent(new FocusEvent('blur'))

    expect(ends).toEqual([{ kind: 'closed' }])
  })

  it('never draws in a text being edited, even once it is emptied', () => {
    host = document.createElement('div')
    host.innerHTML = '<p>Old</p>'
    document.body.append(host)
    const element = host.querySelector('p')
    if (!element) throw new Error('No text drawn')
    edit = openTextEdit(element, () => {})

    type(element, '')

    expect(hintOf(element)).toBe('none')
  })

  describe('in a container', () => {
    const box = (selector: string) => {
      const rect = host?.querySelector(selector)?.getBoundingClientRect()
      return rect && [rect.x, rect.y, rect.width, rect.height].map(Math.round)
    }

    it('centers with the Text in a shape narrower than it, which keeps its size', () => {
      const element = openIn(
        `<div id="shape" style="margin: 0 200px; width: 100px; height: 100px; display: flex; align-items: center; justify-content: center">${TEXT}</div>`,
      )

      const { left, right } = element.getBoundingClientRect()

      expect((left + right) / 2).toBeCloseTo(250, 0)
      expect(box('#shape')).toEqual([200, 0, 100, 100])
    })

    it('still pushes nothing once a face landing late draws it at another width', () => {
      const element = openIn(
        `<div style="display: flex">${TEXT}<i id="b" style="width: 40px; height: 40px"></i></div>`,
      )
      const before = box('#b')
      element.style.fontFamily = 'monospace'
      expect(box('#b')).not.toEqual(before)

      document.fonts.dispatchEvent(new Event('loadingdone'))

      expect(box('#b')).toEqual(before)
    })

    it.each([
      ['a row', 'display: flex'],
      ['a centered row', 'display: flex; justify-content: center'],
      ['a hugging row', 'display: inline-flex; gap: 8px'],
      ['a hugging column', 'display: inline-flex; flex-direction: column'],
    ])(
      'pushes nothing beside it in %s, where a first letter does',
      (_n, style) => {
        const element = openIn(
          `<div id="row" style="${style}"><i id="a" style="width: 40px; height: 40px"></i>${TEXT}<i id="b" style="width: 40px; height: 40px"></i></div>`,
        )
        const hinted = [box('#row'), box('#a'), box('#b')]
        type(element, 'i')
        element.textContent = ''
        const bare = [box('#row'), box('#a'), box('#b')]

        expect(hinted).toEqual(bare)
      },
    )
  })

  describe('its color', () => {
    const opacityOn = (background: string, color = '#111') =>
      getComputedStyle(
        openIn(
          `<div style="background: ${background}; color: ${color}">${TEXT}</div>`,
        ),
        '::before',
      ).opacity

    it.each([
      ['#111 on white', '#fff', '#111'],
      ['white on black', 'oklch(0 0 0)', '#fff'],
      ['#111 on a sheer fill over white', 'rgb(0 0 0 / 0.05)', '#111'],
    ])('is softer than the text for %s', (_name, background, color) => {
      expect(opacityOn(background, color)).toBe('0.6')
    })

    it('is only as soft as a grey fill lets it read', () => {
      expect(opacityOn('#ddd')).toBe('0.7')
    })

    it.each([
      ['a fill close to it', '#999', '#333'],
      ['a picture', 'linear-gradient(#fff, #fff)', '#111'],
    ])('is the text’s own over %s', (_name, background, color) => {
      expect(opacityOn(background, color)).toBe('1')
    })
  })
})
