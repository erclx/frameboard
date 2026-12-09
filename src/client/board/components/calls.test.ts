import { describe, expect, it, vi } from 'vitest'

import { frameOf } from '@/test/board'

import { createSelectionStore, select } from '../selection'
import { mainSurfaceUrl, placeCopy } from './calls'

const HERO = frameOf('hero', {
  box: { x: 100, y: 50, width: 400, height: 300 },
})

describe('placeCopy', () => {
  it('places a copy at the center of the selected frame’s part in view', async () => {
    const selection = createSelectionStore()
    select(selection, 'studio/home', [HERO.ref])
    const place = vi.fn(async () => null)

    await placeCopy('fb-button', {
      selection,
      place,
      inView: () => ({
        frame: HERO,
        part: { x: 100, y: 50, width: 200, height: 100 },
      }),
      notify: () => {},
    })

    expect(place).toHaveBeenCalledWith(
      document,
      'studio/home',
      [HERO],
      { x: 200, y: 100 },
      'component',
      { component: 'fb-button' },
    )
  })

  it('places nothing and says why while no frame is selected', async () => {
    const place = vi.fn(async () => null)
    const notify = vi.fn()

    await placeCopy('fb-button', {
      selection: createSelectionStore(),
      place,
      inView: () => null,
      notify,
    })

    expect(place).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledOnce()
  })

  it('places nothing while the selected frame is out of view', async () => {
    const selection = createSelectionStore()
    select(selection, 'studio/home', [HERO.ref])
    const place = vi.fn(async () => null)

    await placeCopy('fb-button', {
      selection,
      place,
      inView: () => null,
      notify: () => {},
    })

    expect(place).not.toHaveBeenCalled()
  })
})

describe('mainSurfaceUrl', () => {
  it('asks the frame port for the main as its surface, encoding the project', () => {
    expect(
      mainSurfaceUrl('http://localhost:4000', 'my site', 'fb-chip', 'dark', 3),
    ).toBe(
      'http://localhost:4000/frames/my%20site/assets/components/fb-chip.html?main=1&theme=dark&v=3',
    )
  })

  it('answers null until the frame origin settles', () => {
    expect(mainSurfaceUrl(null, 'site', 'fb-chip', 'light')).toBeNull()
  })
})
