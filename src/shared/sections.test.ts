import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { bezelBox } from './frame-device'
import { membersOf, SECTION_COLORS, wrapBox } from './sections'

const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
})

describe('membersOf', () => {
  it('gives a frame to the section holding its center', () => {
    const sections = [{ name: 'flow', box: box(0, 0, 1000, 1000), order: 0 }]
    const frames = [{ name: 'login', box: box(100, 100, 390, 844) }]

    expect(membersOf(sections, frames).get('login')).toBe('flow')
  })

  it('leaves out a frame whose center sits outside every section', () => {
    const sections = [{ name: 'flow', box: box(0, 0, 400, 400), order: 0 }]
    const frames = [{ name: 'login', box: box(300, 300, 390, 844) }]

    expect(membersOf(sections, frames).has('login')).toBe(false)
  })

  it('counts a center on the top left edge as inside', () => {
    const sections = [{ name: 'flow', box: box(200, 100, 400, 400), order: 0 }]
    const frames = [{ name: 'login', box: box(100, 0, 200, 200) }]

    expect(membersOf(sections, frames).get('login')).toBe('flow')
  })

  it('counts a center on the bottom right edge as outside', () => {
    const sections = [{ name: 'flow', box: box(0, 0, 200, 100), order: 0 }]
    const frames = [{ name: 'login', box: box(100, 0, 200, 200) }]

    expect(membersOf(sections, frames).has('login')).toBe(false)
  })

  it('gives a center two sections hold to the topmost', () => {
    const sections = [
      { name: 'upper', box: box(0, 0, 1000, 1000), order: 1 },
      { name: 'lower', box: box(0, 0, 2000, 2000), order: 0 },
    ]
    const frames = [{ name: 'login', box: box(100, 100, 200, 200) }]

    expect(membersOf(sections, frames).get('login')).toBe('upper')
  })

  it('breaks an order tie by the later name, as stacking does', () => {
    const sections = [
      { name: 'beta', box: box(0, 0, 1000, 1000), order: 0 },
      { name: 'alpha', box: box(0, 0, 1000, 1000), order: 0 },
    ]
    const frames = [{ name: 'login', box: box(100, 100, 200, 200) }]

    expect(membersOf(sections, frames).get('login')).toBe('beta')
  })

  it('keeps a hidden frame in the section it sits in', () => {
    const sections = [{ name: 'flow', box: box(0, 0, 1000, 1000), order: 0 }]
    const frames = [
      { name: 'login', box: box(100, 100, 200, 200), hidden: true },
    ]

    expect(membersOf(sections, frames).get('login')).toBe('flow')
  })
})

describe('wrapBox', () => {
  it('pads past the frames, more on top for the names', () => {
    const frames = [
      { box: box(0, 0, 400, 300) },
      { box: box(500, 100, 200, 400) },
    ]

    expect(wrapBox(frames)).toEqual(box(-40, -200, 780, 740))
  })

  it('rounds a fractional box to whole pixels', () => {
    expect(wrapBox([{ box: box(0.4, 0.6, 100.2, 99.7) }])).toEqual(
      box(-40, -199, 180, 340),
    )
  })

  it("reaches past a laptop frame's base on both sides", () => {
    const own = box(0, 0, 1280, 800)
    const body = bezelBox(own, 'laptop', 'upright')
    const wrap = wrapBox([
      { box: own, widths: [], showDevice: true, device: 'laptop' },
    ])

    expect(body.x).toBeLessThan(0)
    expect(wrap).toEqual(
      box(body.x - 40, body.y - 200, body.width + 80, body.height + 240),
    )
  })

  it('reaches past each extra width the frame draws', () => {
    const wrap = wrapBox([
      { box: box(0, 0, 400, 300), widths: [{ width: 200, height: 500 }] },
    ])

    expect(wrap?.x).toBe(-40)
    expect(wrap?.y).toBe(-200)
    expect((wrap?.width ?? 0) - 80).toBeGreaterThan(600)
    expect((wrap?.height ?? 0) - 240).toBe(500)
  })

  it('wraps nothing for no frames', () => {
    expect(wrapBox([])).toBeNull()
  })
})

describe('SECTION_COLORS', () => {
  const styles = readFileSync(
    new URL('../client/styles.css', import.meta.url),
    'utf8',
  )

  /** The color tokens the first block opening on `selector` sets, by name. */
  function tokensOf(selector: string): Record<string, string | undefined> {
    const opened = styles.indexOf(`\n${selector} {`)
    const block = styles.slice(opened, styles.indexOf('\n}', opened))
    return Object.fromEntries(
      [...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(
        ([, name, color]) => [name, color],
      ),
    )
  }

  it.each([
    { theme: 'light', selector: '.light' },
    { theme: 'dark', selector: '.dark' },
  ] as const)(
    "holds the stylesheet's colors in the $theme theme",
    ({ theme, selector }) => {
      const tokens = tokensOf(selector)

      expect(SECTION_COLORS[theme]).toEqual({
        background: tokens.background,
        foreground: tokens.foreground,
        mutedForeground: tokens['muted-foreground'],
        primaryFill: tokens['primary-fill'],
        primaryForeground: tokens['primary-foreground'],
      })
    },
  )
})
