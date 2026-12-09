import { describe, expect, it } from 'vitest'

import { createModeStore, followWidth, showPanel, togglePanels } from './mode'

/** The real window, its width read off a value a test sets. */
function windowOf(width: number) {
  let innerWidth = width
  const events = new EventTarget()
  const target = new Proxy(window, {
    get: (real, key) => {
      if (key === 'innerWidth') return innerWidth
      if (key === 'addEventListener')
        return events.addEventListener.bind(events)
      if (key === 'removeEventListener') {
        return events.removeEventListener.bind(events)
      }
      return Reflect.get(real, key)
    },
  })
  return {
    target,
    resize: (next: number) => {
      innerWidth = next
      events.dispatchEvent(new Event('resize'))
    },
  }
}

describe('createModeStore', () => {
  it('opens with the UI hidden below 1024px', () => {
    expect(createModeStore(1023).getState().hideUi).toBe(true)
  })

  it('opens with the UI shown from 1024px', () => {
    expect(createModeStore(1024).getState().hideUi).toBe(false)
  })

  it('opens on the canvas in Edit, with no main view', () => {
    expect(createModeStore(1280).getState()).toMatchObject({
      mode: 'edit',
      main: null,
    })
  })
})

describe('followWidth', () => {
  it('closes an open sheet as the window turns wide, leaving Hide UI', () => {
    const store = createModeStore(1023)
    const { target, resize } = windowOf(1023)
    const stop = followWidth(target, store)
    showPanel('right', store)

    resize(1024)
    stop()

    expect(store.getState()).toMatchObject({
      narrow: false,
      sheet: null,
      hideUi: true,
    })
  })

  it('keeps the sheet through a resize that stays narrow', () => {
    const store = createModeStore(1023)
    const { target, resize } = windowOf(1023)
    const stop = followWidth(target, store)
    showPanel('right', store)

    resize(360)
    stop()

    expect(store.getState().sheet).toBe('right')
  })

  it('reads a width that changed before it started', () => {
    const store = createModeStore(1280)

    followWidth(windowOf(800).target, store)()

    expect(store.getState().narrow).toBe(true)
  })
})

describe('showPanel', () => {
  it('opens one sheet in place of another in a narrow window', () => {
    const store = createModeStore(800)
    showPanel('left', store)

    showPanel('right', store)

    expect(store.getState()).toMatchObject({ sheet: 'right', hideUi: true })
  })

  it('brings the columns back in a wide window, opening no sheet', () => {
    const store = createModeStore(1280)
    store.setState({ hideUi: true })

    showPanel('left', store)

    expect(store.getState()).toMatchObject({ sheet: null, hideUi: false })
  })
})

describe('togglePanels', () => {
  it('closes an open sheet in a narrow window', () => {
    const store = createModeStore(800)
    showPanel('right', store)

    togglePanels(store)

    expect(store.getState().sheet).toBeNull()
  })

  it('opens the left sheet in a narrow window with none open', () => {
    const store = createModeStore(800)

    togglePanels(store)

    expect(store.getState().sheet).toBe('left')
  })
})
