import '../styles.css'

import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Finding } from '@/shared/records/check'
import type { FrameRecord } from '@/shared/records/list'

import { Frame } from './frame'

function frame(name: string): FrameRecord {
  return {
    ref: `studio/home/${name}`,
    project: 'studio',
    page: 'home',
    name,
    path: `/board/studio/home/${name}.html`,
    box: { x: 0, y: 0, width: 390, height: 844 },
    order: 0,
    hidden: false,
    locked: false,
    hugWidth: false,
    hugHeight: false,
    scroll: false,
    widths: [],
    placed: true,
    modifiedAt: '2026-10-15T00:00:00.000Z',
  }
}

function finding(message: string): Finding {
  return {
    rule: 'theme',
    severity: 'error',
    frame: 'studio/home/checkout',
    path: 'studio/home/checkout.html',
    message,
    location: null,
  }
}

describe('Frame label folded into a ribbon', () => {
  function renderFolded(
    mark: 'alone' | 'shared',
    findings?: readonly Finding[],
  ) {
    const view = render(
      <Frame
        frame={frame('checkout')}
        live={false}
        version={0}
        findings={findings}
      />,
    )
    const root = view.container.querySelector<HTMLElement>('[data-frame]')
    if (!root) throw new Error('no frame root')
    root.dataset.labelFolded = mark
    return { ...view, root }
  }

  it('hides the label its ribbon carries alone, hovered or selected', () => {
    const { getByTitle, root } = renderFolded('alone')

    root.setAttribute('data-label-hover', '')
    root.setAttribute('data-selected', '')

    expect(getByTitle('checkout')).not.toBeVisible()
  })

  it('shows a label folded beside others under the pointer', () => {
    const { getByTitle, root } = renderFolded('shared')
    const hidden = getByTitle('checkout').checkVisibility()

    root.setAttribute('data-label-hover', '')

    expect([hidden, getByTitle('checkout').checkVisibility()]).toEqual([
      false,
      true,
    ])
  })

  it('shows the label while its findings are open, for the list to hang from', () => {
    const { getByTitle, root } = renderFolded('alone')

    root.setAttribute('data-findings-open', '')

    expect(getByTitle('checkout')).toBeVisible()
  })

  it('leaves the corner dot to the ribbon while crowded too', () => {
    const { container, root } = renderFolded('alone', [finding('One theme.')])

    root.setAttribute('data-label-crowded', '')

    expect(container.querySelector('[data-findings-dot]')).not.toBeVisible()
  })
})
