import '../../styles.css'

import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { Finding } from '@/shared/records/check'
import type { SectionRecord } from '@/shared/records/list'
import { SECTION_TINT } from '@/shared/sections'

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

afterEach(() => fold({}))

function parts(container: HTMLElement, name = 'onboarding') {
  const box = container.querySelector<HTMLElement>(`[data-section="${name}"]`)
  const ribbon = box?.querySelector<HTMLElement>('[data-section-tone]')
  if (!box || !ribbon) throw new Error(`No ribbon on ${name}`)
  return { box: box.getBoundingClientRect(), ribbon }
}

describe('SectionBoxes', () => {
  it.each([1, 0.32, 0.09])(
    "draws a toned section's ribbon on top of its edge at %s",
    (zoom) => {
      const { container } = renderAt(zoom, [picked])
      const { box, ribbon } = parts(container)
      const strip = ribbon.getBoundingClientRect()

      expect(strip.bottom).toBeCloseTo(box.top, 0)
      expect(strip.height).toBeCloseTo(26, 0)
      expect(strip.left).toBeCloseTo(box.left, 0)
    },
  )

  it.each([
    { part: 'plate', tone: null, selector: '[data-section]' },
    { part: 'current', tone: 'current', selector: '[data-section-tone]' },
    { part: 'muted', tone: 'muted', selector: '[data-section-tone]' },
  ] as const)(
    'tints its $part as the copied image does',
    ({ part, tone, selector }) => {
      const { container } = renderAt(1, [{ ...picked, tone }])

      const drawn = container.querySelector(selector)
      const color = drawn ? getComputedStyle(drawn).backgroundColor : ''

      expect(Number(/ \/ ([\d.]+)\)$/.exec(color)?.[1])).toBeCloseTo(
        SECTION_TINT[part] / 100,
      )
    },
  )

  it('keeps a ribbon inside its section width, so side by side ones never meet', () => {
    const { container } = renderAt(0.04, [picked])

    expect(parts(container).ribbon.getBoundingClientRect().width).toBeCloseTo(
      40,
      0,
    )
  })

  it('keeps the findings badge in view on a narrow ribbon', () => {
    const { container } = renderAt(0.07, [picked], [hero], {
      [hero.ref]: [finding('error'), finding('error')],
    })
    fold({ onboarding: [hero.ref] })
    const { ribbon } = parts(container)
    const strip = ribbon.getBoundingClientRect()
    const badge = ribbon
      .querySelector('[data-findings-badge]')
      ?.getBoundingClientRect()

    expect(badge?.width).toBeGreaterThan(0)
    expect(badge?.right).toBeLessThanOrEqual(strip.right)
  })

  it('carries a folded frame name and its findings badge at the ribbon end', () => {
    const { container } = renderAt(0.09, [picked], [hero], {
      [hero.ref]: [finding('error'), finding('warning')],
    })
    fold({ onboarding: [hero.ref] })
    const { ribbon } = parts(container)
    const badge = ribbon.querySelector<HTMLElement>('[data-findings-badge]')

    expect([
      ribbon.querySelector('[data-ribbon-fold]')?.textContent,
      badge?.textContent,
      badge?.dataset.findingsBadge,
      badge?.dataset.severity,
    ]).toEqual(['hero', '2', hero.ref, 'error'])
    expect(badge?.getBoundingClientRect().right).toBeCloseTo(
      ribbon.getBoundingClientRect().right - 12,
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
        parts(container).ribbon.querySelector(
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
    const { ribbon } = parts(container)

    expect([
      ribbon.querySelector('[data-ribbon-fold]'),
      ribbon.querySelector('[data-ribbon-count]')?.textContent,
      ribbon.querySelector<HTMLElement>('[data-ribbon-findings]')?.dataset
        .severity,
      ribbon.querySelector('[data-ribbon-findings]')?.textContent,
    ]).toEqual([null, '2 frames', 'error', '2'])
  })

  it('shows a folded frame by its new name after a rename', () => {
    const { container, rerender } = renderAt(0.09, [picked], [hero])
    fold({ onboarding: [hero.ref] })

    rerender(board(0.09, [picked], [{ ...hero, name: 'landing' }]))

    expect(
      parts(container).ribbon.querySelector('[data-ribbon-fold]')?.textContent,
    ).toBe('landing')
  })

  it('folds nothing into a section with no tone', () => {
    const { container } = renderAt(0.09, [{ ...picked, tone: null }], [hero])
    fold({ onboarding: [hero.ref] })

    expect(container.querySelector('[data-section-label]')?.textContent).toBe(
      'onboarding',
    )
  })
})
