import '../../styles.css'

import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { SectionRecord } from '@/shared/records/list'

import { SectionBoxes } from './box'

const picked: SectionRecord = {
  name: 'onboarding',
  box: { x: 0, y: 200, width: 1000, height: 600 },
  order: 0,
  tone: 'picked',
  frames: ['hero'],
}

function renderAt(zoom: number, sections: readonly SectionRecord[]) {
  return render(
    <div
      className="relative"
      style={{ ['--zoom' as string]: zoom, transform: `scale(${zoom})` }}
    >
      <SectionBoxes page="studio/home" sections={sections} />
    </div>,
  )
}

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

  it('keeps a narrow section ribbon wide enough for its tone word', () => {
    const { container } = renderAt(0.09, [picked])

    expect(parts(container).ribbon.getBoundingClientRect().width).toBe(150)
  })
})
