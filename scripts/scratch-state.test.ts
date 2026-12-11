import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'

import { afterEach, describe, expect, it } from 'vitest'

import { scratchState } from './scratch-state'

const made: Array<() => void> = []

afterEach(() => {
  for (const dispose of made.splice(0)) dispose()
})

describe('scratchState', () => {
  it('points both state variables at one new folder under the OS temp folder', () => {
    const state = scratchState()
    made.push(state.dispose)

    expect(state.env.XDG_STATE_HOME).toBe(state.env.LOCALAPPDATA)
    expect(state.env.XDG_STATE_HOME?.startsWith(tmpdir())).toBe(true)
    expect(existsSync(state.env.XDG_STATE_HOME ?? '')).toBe(true)
  })

  it('removes its folder on dispose', () => {
    const state = scratchState()

    state.dispose()

    expect(existsSync(state.env.XDG_STATE_HOME ?? '')).toBe(false)
  })
})
