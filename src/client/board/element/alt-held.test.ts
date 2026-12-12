import { afterEach, describe, expect, it } from 'vitest'

import { altHeld, subscribeAlt } from './alt-held'

/** Dispatches a key on the window, answering whether its default was prevented. */
function key(type: 'keydown' | 'keyup', init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent(type, { cancelable: true, ...init })
  dispatchEvent(event)
  return event.defaultPrevented
}

describe('alt-held', () => {
  let stop = () => {}

  afterEach(() => {
    stop()
  })

  it('holds from an Alt press until its release', () => {
    stop = subscribeAlt(() => {})

    key('keydown', { key: 'Alt', altKey: true })
    const down = altHeld()
    key('keyup', { key: 'Alt' })

    expect([down, altHeld()]).toEqual([true, false])
  })

  it('lets go when the window loses focus', () => {
    stop = subscribeAlt(() => {})
    key('keydown', { key: 'Alt', altKey: true })

    dispatchEvent(new Event('blur'))

    expect(altHeld()).toBe(false)
  })

  it('keeps a lone Alt release from reaching the menu bar', () => {
    stop = subscribeAlt(() => {})
    key('keydown', { key: 'Alt', altKey: true })

    expect(key('keyup', { key: 'Alt' })).toBe(true)
  })

  it('leaves an Alt release after another key alone', () => {
    stop = subscribeAlt(() => {})
    key('keydown', { key: 'Alt', altKey: true })
    key('keydown', { key: 'c', altKey: true })

    expect(key('keyup', { key: 'Alt' })).toBe(false)
  })

  it('leaves a lone Alt release in a text field alone', () => {
    stop = subscribeAlt(() => {})
    const field = document.createElement('input')
    document.body.append(field)
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Alt', altKey: true, bubbles: true }),
    )
    const up = new KeyboardEvent('keyup', {
      key: 'Alt',
      bubbles: true,
      cancelable: true,
    })

    field.dispatchEvent(up)

    expect(up.defaultPrevented).toBe(false)
    field.remove()
  })
})
