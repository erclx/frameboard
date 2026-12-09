import { afterEach, describe, expect, it } from 'vitest'

import { drawnRect, drawsBox } from './drawn-box'
import { readLayout } from './live-element'

let host: HTMLDivElement | undefined

afterEach(() => {
  host?.remove()
  host = undefined
})

/**
 * A component copy as a main draws it: a host taking `display: contents`,
 * its shadow root holding an 80 by 24 button around a slot.
 */
function copy(): HTMLElement {
  host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:30px;top:40px'
  const element = document.createElement('span')
  const shadow = element.attachShadow({ mode: 'open' })
  shadow.innerHTML =
    '<style>:host { display: contents; }</style><button style="display:block;width:80px;height:24px;margin:0;padding:0;border:0"><slot>Go</slot></button>'
  element.textContent = 'Save'
  host.append(element)
  document.body.append(host)
  return element
}

describe('drawnRect', () => {
  it('measures a display: contents copy by the button its shadow root draws', () => {
    const element = copy()

    const rect = drawnRect(element)

    expect(element.getBoundingClientRect().width).toBe(0)
    expect(rect.width).toBe(80)
    expect(rect.height).toBe(24)
    expect(rect.left).toBe(30)
    expect(rect.top).toBe(40)
  })

  it('takes an element with a box of its own as the page reads it', () => {
    host = document.createElement('div')
    host.style.cssText = 'width:120px;height:30px'
    document.body.append(host)

    expect(drawnRect(host).width).toBe(120)
  })

  it('leaves the copy laid out as it was', () => {
    const element = copy()

    drawnRect(element)

    expect(getComputedStyle(element).display).toBe('contents')
  })
})

describe('drawsBox', () => {
  it('counts a copy whose shadow root draws a button as boxed', () => {
    const element = copy()

    expect(element.getClientRects()).toHaveLength(0)
    expect(drawsBox(element)).toBe(true)
  })

  it('counts a display: contents element rendering nothing as unboxed', () => {
    host = document.createElement('div')
    const empty = document.createElement('span')
    empty.style.display = 'contents'
    host.append(empty)
    document.body.append(host)

    expect(drawsBox(empty)).toBe(false)
  })
})

describe('readLayout', () => {
  it("reads a copy's size from what it draws, as the inspector's Layout shows it", () => {
    const element = copy()

    const layout = readLayout(element, getComputedStyle(element))

    expect(layout).toMatchObject({ width: 80, height: 24 })
  })
})
