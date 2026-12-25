import '../../styles.css'

import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { Finding } from '@/shared/records/check'
import type { SectionRecord } from '@/shared/records/list'
import { SECTION_TINT } from '@/shared/sections'

import { OVERLAY_Z } from '../geometry/overlay'
import {
  clear,
  selectionStore,
  selectSection,
  selectSections,
} from '../selection'
import { SectionBoxes } from './box'
import { publishFolds } from './folds'

const picked: SectionRecord = {
  name: 'onboarding',
  box: { x: 0, y: 200, width: 1000, height: 600 },
  order: 0,
  tone: 'picked',
  frames: ['hero'],
}

const finding = (severity: Finding['severity']): Finding => ({
  rule: 'contrast',
  severity,
  frame: 'studio/home/hero',
  path: 'studio/home/hero.html',
  message: 'Low contrast',
  location: null,
})

const hero = { ref: 'studio/home/hero', name: 'hero' }
const menu = { ref: 'studio/home/menu', name: 'menu' }

function board(
  zoom: number,
  sections: readonly SectionRecord[],
  frames: readonly { ref: string; name: string }[] = [],
  findings: Record<string, readonly Finding[]> = {},
) {
  return (
    <div
      className="relative"
      style={{ ['--zoom' as string]: zoom, transform: `scale(${zoom})` }}
    >
      <SectionBoxes
        page="studio/home"
        sections={sections}
        frames={frames}
        findings={findings}
      />
    </div>
  )
}

function renderAt(...args: Parameters<typeof board>) {
  return render(board(...args))
}

function fold(held: Record<string, string[]>) {
  act(() => publishFolds(held))
}

afterEach(() => {
  fold({})
  act(() => clear(selectionStore))
})

function parts(container: HTMLElement, name = 'onboarding') {
  const box = container.querySelector<HTMLElement>(`[data-section="${name}"]`)
  const strip = box?.querySelector<HTMLElement>('[data-section-label]')
  if (!box || !strip) throw new Error(`No strip on ${name}`)
  return { box: box.getBoundingClientRect(), strip }
}

function textWidth(node: Node): number {
  const range = document.createRange()
  range.selectNodeContents(node)
  return range.getBoundingClientRect().width
}

describe('SectionBoxes', () => {
  it.each([
    { zoom: 1, tone: 'picked' },
    { zoom: 0.32, tone: 'picked' },
    { zoom: 0.09, tone: 'picked' },
    { zoom: 1, tone: null },
    { zoom: 0.11, tone: null },
    { zoom: 0.06, tone: null },
  ] as const)(
    "draws the name's strip on top of the edge at $zoom with tone $tone",
    ({ zoom, tone }) => {
      const { container } = renderAt(zoom, [{ ...picked, tone }])
      const { box, strip } = parts(container)
      const drawn = strip.getBoundingClientRect()

      expect(drawn.bottom).toBeCloseTo(box.top, 0)
      expect(drawn.height).toBeCloseTo(26, 0)
      expect(drawn.left).toBeCloseTo(box.left, 0)
    },
  )

  it('tints its plate as the copied image does', () => {
    const { container } = renderAt(1, [{ ...picked, tone: null }])

    const plate = container.querySelector('[data-section]')
    const color = plate ? getComputedStyle(plate).backgroundColor : ''

    expect(Number(/ \/ ([\d.]+)\)$/.exec(color)?.[1])).toBeCloseTo(
      SECTION_TINT.plate / 100,
    )
  })

  it.each([
    { tone: null, tint: SECTION_TINT.plate },
    { tone: 'current', tint: SECTION_TINT.current },
    { tone: 'muted', tint: SECTION_TINT.muted },
  ] as const)(
    'fills a strip with tone $tone opaquely, tinted as the copied image does',
    ({ tone, tint }) => {
      const { container } = renderAt(1, [{ ...picked, tone }])
      const probe = document.createElement('div')
      probe.style.background = `color-mix(in srgb, var(--foreground) ${tint}%, var(--background))`
      container.append(probe)

      expect(getComputedStyle(parts(container).strip).backgroundColor).toBe(
        getComputedStyle(probe).backgroundColor,
      )
    },
  )

  it('outlines a plain strip as the copied image does', () => {
    const { container } = renderAt(1, [{ ...picked, tone: null }])
    const probe = document.createElement('div')
    probe.style.boxShadow = `inset 0 0 0 1px color-mix(in srgb, var(--foreground) ${SECTION_TINT.outline}%, transparent)`
    container.append(probe)

    // The strip's shadow opens with the empty layers its ring utilities leave.
    expect(getComputedStyle(parts(container).strip).boxShadow).toContain(
      getComputedStyle(probe).boxShadow,
    )
  })

  it('draws its strip over a frame it crosses, and a selection over both', () => {
    selectSection(selectionStore, 'studio/home', 'onboarding')
    const { container } = renderAt(1, [{ ...picked, tone: null }])
    const { strip } = parts(container)
    const marks = container.querySelector('[data-section-marks]') as Element
    const frameOrder = 100

    expect(Number(getComputedStyle(strip).zIndex)).toBeGreaterThan(frameOrder)
    expect(Number(getComputedStyle(marks).zIndex)).toBeGreaterThan(
      Number(getComputedStyle(strip).zIndex),
    )
    expect(Number(getComputedStyle(marks).zIndex)).toBeLessThan(OVERLAY_Z)
  })

  it('shortens the name with an ellipsis on a strip one phone wide', () => {
    const { container } = renderAt(0.06, [
      {
        ...picked,
        tone: null,
        box: { ...picked.box, width: 470 },
      },
    ])
    const name = [...parts(container).strip.querySelectorAll('span')].find(
      (span) => span.childElementCount === 0,
    ) as HTMLElement

    expect(name.textContent).toBe('onboarding')
    expect(getComputedStyle(name).textOverflow).toBe('ellipsis')
    // Room for a letter and the ellipsis, where the full padding left none.
    expect(name.clientWidth).toBeGreaterThan(16)
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
  })

  it.each(['error', 'warning'] as const)(
    'keeps the %s mark whole beside the name on a strip one phone wide',
    (severity) => {
      const { container } = renderAt(
        0.06,
        [{ ...picked, tone: null, box: { ...picked.box, width: 520 } }],
        [hero],
        { [hero.ref]: [finding(severity), finding(severity)] },
      )
      fold({ onboarding: [hero.ref] })
      const { strip } = parts(container)
      const badge = strip.querySelector('[data-findings-badge]') as Element
      const mark = badge.firstElementChild as Element

      expect(mark.getBoundingClientRect().width).toBeGreaterThan(4)
      expect(badge.getBoundingClientRect().right).toBeLessThanOrEqual(
        strip.getBoundingClientRect().right,
      )
      expect(badge.getAttribute('aria-label')).toBe('2 check findings')
    },
  )

  it('keeps a strip inside its section width, so side by side ones never meet', () => {
    const { container } = renderAt(0.04, [picked])

    expect(parts(container).strip.getBoundingClientRect().width).toBeCloseTo(
      40,
      0,
    )
  })

  it('keeps the findings badge in view on a narrow strip', () => {
    const { container } = renderAt(0.07, [picked], [hero], {
      [hero.ref]: [finding('error'), finding('error')],
    })
    fold({ onboarding: [hero.ref] })
    const { strip } = parts(container)
    const badge = strip
      .querySelector('[data-findings-badge]')
      ?.getBoundingClientRect()

    expect(badge?.width).toBeGreaterThan(0)
    expect(badge?.right).toBeLessThanOrEqual(
      strip.getBoundingClientRect().right,
    )
  })

  it('carries a folded frame name and its findings badge at the strip end', () => {
    const { container } = renderAt(0.09, [picked], [hero], {
      [hero.ref]: [finding('error'), finding('warning')],
    })
    fold({ onboarding: [hero.ref] })
    const { strip } = parts(container)
    const badge = strip.querySelector<HTMLElement>('[data-findings-badge]')

    expect([
      strip.querySelector('[data-ribbon-fold]')?.textContent,
      badge?.textContent,
      badge?.dataset.findingsBadge,
      badge?.dataset.severity,
    ]).toEqual(['hero', '2', hero.ref, 'error'])
    expect(badge?.getBoundingClientRect().right).toBeCloseTo(
      strip.getBoundingClientRect().right - 12,
      0,
    )
  })

  it('paints an error badge in the destructive color on the picked ribbon', () => {
    const { container } = renderAt(0.09, [picked], [hero], {
      [hero.ref]: [finding('error')],
    })
    fold({ onboarding: [hero.ref] })
    const probe = document.createElement('div')
    probe.style.background = 'var(--destructive)'
    container.append(probe)

    expect(
      getComputedStyle(
        parts(container).strip.querySelector(
          '[data-findings-badge]',
        ) as Element,
      ).backgroundColor,
    ).toBe(getComputedStyle(probe).backgroundColor)
  })

  it('counts several folded frames and sums their findings', () => {
    const { container } = renderAt(
      0.05,
      [{ ...picked, frames: ['hero', 'menu'] }],
      [hero, menu],
      { [hero.ref]: [finding('warning')], [menu.ref]: [finding('error')] },
    )
    fold({ onboarding: [hero.ref, menu.ref] })
    const { strip } = parts(container)

    expect([
      strip.querySelector('[data-ribbon-fold]'),
      strip.querySelector('[data-ribbon-count]')?.textContent,
      strip.querySelector<HTMLElement>('[data-ribbon-findings]')?.dataset
        .severity,
      strip.querySelector('[data-ribbon-findings]')?.textContent,
    ]).toEqual([null, '2 frames', 'error', '2'])
  })

  it('shortens the name before the tone word', () => {
    const { container } = renderAt(0.12, [
      { ...picked, name: 'onboarding-second-round' },
    ])
    const { strip } = parts(container, 'onboarding-second-round')
    const [word, name] = [...strip.querySelectorAll('span > span')] as [
      HTMLElement,
      HTMLElement,
    ]

    expect([word.textContent, name.textContent]).toEqual([
      'Picked',
      'onboarding-second-round',
    ])
    expect(word.getBoundingClientRect().width).toBeCloseTo(textWidth(word), 1)
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
  })

  it('ends the tone word on an ellipsis once it fills the strip', () => {
    const { container } = renderAt(0.035, [picked])
    const { strip } = parts(container)
    const word = strip.querySelector('span > span') as HTMLElement

    expect(word.scrollWidth).toBeGreaterThan(word.clientWidth)
    expect(word.getBoundingClientRect().right).toBeLessThanOrEqual(
      strip.getBoundingClientRect().right,
    )
  })

  it('drops the count before it shortens the section name', () => {
    const { container } = renderAt(
      0.12,
      [{ ...picked, tone: null, frames: ['hero', 'menu'] }],
      [hero, menu],
    )
    fold({ onboarding: [hero.ref, menu.ref] })
    const { strip } = parts(container)
    const [name] = strip.querySelectorAll<HTMLElement>('span > span')

    expect(name?.textContent).toBe('onboarding')
    expect(name?.scrollWidth).toBe(name?.clientWidth)
  })

  it('shows a folded frame by its new name after a rename', () => {
    const { container, rerender } = renderAt(0.09, [picked], [hero])
    fold({ onboarding: [hero.ref] })

    rerender(board(0.09, [picked], [{ ...hero, name: 'landing' }]))

    expect(
      parts(container).strip.querySelector('[data-ribbon-fold]')?.textContent,
    ).toBe('landing')
  })

  it('carries a folded frame name and its findings on a strip with no tone', () => {
    const { container } = renderAt(0.09, [{ ...picked, tone: null }], [hero], {
      [hero.ref]: [finding('error')],
    })
    fold({ onboarding: [hero.ref] })
    const { strip } = parts(container)
    const probe = document.createElement('div')
    probe.style.background = 'var(--destructive)'
    container.append(probe)
    const badge = strip.querySelector('[data-findings-badge]') as Element

    expect([
      strip.textContent,
      strip.querySelector('[data-ribbon-fold]')?.textContent,
      getComputedStyle(badge).backgroundColor,
    ]).toEqual([
      'onboardinghero1',
      'hero',
      getComputedStyle(probe).backgroundColor,
    ])
  })

  describe('with several selected', () => {
    const next = {
      ...picked,
      name: 'signup',
      box: { x: 1200, y: 300, width: 800, height: 700 },
    }

    function renderSeveral() {
      selectSections(selectionStore, 'studio/home', ['onboarding', 'signup'])
      return renderAt(0.5, [picked, next]).container
    }

    it('counts them on one line around them all', () => {
      const group = renderSeveral().querySelector('[data-section-group]')

      expect(group).toHaveTextContent('2 sections')
      expect(group).toHaveStyle({
        left: '0px',
        top: '200px',
        width: '2000px',
        height: '800px',
        outlineStyle: 'dotted',
      })
    })

    it('outlines each and leaves the corners to that line', () => {
      const container = renderSeveral()

      expect([
        container.querySelectorAll('[data-section-marks]').length,
        container.querySelectorAll('[data-section-corner]').length,
        container.querySelectorAll('[data-section-group] [data-section-corner]')
          .length,
      ]).toEqual([2, 4, 4])
    })

    it('draws no line around one', () => {
      selectSection(selectionStore, 'studio/home', 'onboarding')
      const { container } = renderAt(0.5, [picked, next])

      expect(container.querySelector('[data-section-group]')).toBeNull()
    })
  })
})
