import { afterEach, describe, expect, it } from 'vitest'

import { drawnRect, drawsBox } from './drawn-box'
import { readLayout } from './live-element'
import { readResize } from './measure'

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

let defined = 0

/** A copy at `style`, its main's markup in a shadow root, in a 300 by 200 box at 30 by 40. */
function placedCopy(main: string, style: string): HTMLElement {
  const name = `fb-drawn-${++defined}`
  customElements.define(
    name,
    class extends HTMLElement {
      constructor() {
        super()
        this.attachShadow({ mode: 'open' }).innerHTML = main
      }
    },
  )
  host = document.createElement('div')
  host.style.cssText =
    'position:absolute;left:30px;top:40px;width:300px;height:200px'
  const element = document.createElement(name)
  element.style.cssText = style
  host.append(element)
  document.body.append(host)
  return element
}

const CONTENTS = '<style>:host { display: contents; }</style>'
const AT = 'position:absolute;left:10px;top:20px;display:block'

describe('drawnRect of a placed copy', () => {
  it('measures one whose main holds a place of its own where that main draws', () => {
    const element = placedCopy(
      `${CONTENTS}<div style="position:absolute;left:40px;top:60px;width:80px;height:24px"></div>`,
      AT,
    )

    const { left, top, width, height } = drawnRect(element)

    expect(element.getBoundingClientRect()).toMatchObject({
      width: 0,
      height: 0,
    })
    expect([left, top, width, height]).toEqual([80, 120, 80, 24])
  })

  it('leaves out the margin its main keeps inside the box', () => {
    const element = placedCopy(
      `${CONTENTS}<div style="margin:12px;width:80px;height:24px"></div>`,
      AT,
    )

    const { left, top, width } = drawnRect(element)

    expect([left, top, width]).toEqual([52, 72, 80])
  })

  it('keeps the box a main gives its own tag, padding and all', () => {
    const element = placedCopy(
      '<style>:host { display: flex; padding: 10px; }</style><div style="width:80px;height:24px"></div>',
      'position:absolute;left:10px;top:20px',
    )

    const { width, height } = drawnRect(element)

    expect([width, height]).toEqual([100, 44])
  })
})

describe('readResize of a placed copy', () => {
  it('answers no corners, since its size is its main’s', () => {
    const element = placedCopy(
      `${CONTENTS}<button><slot>Go</slot></button>`,
      AT,
    )
    element.textContent = 'Save'

    expect(readResize(element)).toBeNull()
  })
})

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
