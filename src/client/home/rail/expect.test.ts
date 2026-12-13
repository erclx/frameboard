import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createLiveStore, receiveAccess } from '@/client/live/store'

import { expectsRail, noteArrival, watchAccess } from './expect'

beforeEach(() => {
  localStorage.clear()
  noteArrival('')
})

afterEach(() => localStorage.clear())

describe('expectsRail', () => {
  it('expects no rail on a first visit that came by no switch', () => {
    expect(expectsRail()).toBe(false)
  })

  it('expects the rail on a switch landing', () => {
    noteArrival('?landing=home&theme=dark')

    expect(expectsRail()).toBe(true)
  })

  it('expects the rail where the last access answer on this origin wrote', () => {
    const store = createLiveStore()
    const stop = watchAccess(store)

    receiveAccess(store, true)
    stop()

    expect(expectsRail()).toBe(true)
  })

  it('stops expecting the rail once an answer reads', () => {
    const store = createLiveStore()
    const stop = watchAccess(store)
    receiveAccess(store, true)

    receiveAccess(store, false)
    stop()

    expect(expectsRail()).toBe(false)
  })
})
