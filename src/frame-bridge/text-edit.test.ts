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
