import '../../styles.css'

import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { registerActions } from '@/client/actions/registry'
import { TooltipProvider } from '@/client/components/ui/tooltip'

import { ArrangeSection } from './arrange-section'

const ALIGN = [
  'arrange.alignLeft',
  'arrange.alignCenter',
  'arrange.alignRight',
  'arrange.alignTop',
  'arrange.alignMiddle',
  'arrange.alignBottom',
]
const DISTRIBUTE = [
  'arrange.distributeHorizontal',
  'arrange.distributeVertical',
]

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

/** Registers the frame Arrange actions, each enabled as `enabled` answers for its id. */
function register(enabled: (id: string) => boolean) {
  cleanups.push(
    registerActions(
      [...ALIGN, ...DISTRIBUTE].map((id) => ({
        id,
        label: id,
        group: 'arrange',
        palette: false as const,
        enabled: () => enabled(id),
        run: () => {},
      })),
    ),
  )
}

function renderSection(note?: string) {
  render(
    <TooltipProvider>
      <ArrangeSection note={note} />
    </TooltipProvider>,
  )
}

describe('ArrangeSection', () => {
  it('hides Distribute while two are selected and it cannot act', () => {
    register((id) => !DISTRIBUTE.includes(id))
    renderSection()

    expect(screen.getAllByRole('group')).toHaveLength(2)
    expect(
      screen.queryByRole('button', { name: 'arrange.distributeHorizontal' }),
    ).toBeNull()
  })

  it('shows Distribute once it can act, from three selected', () => {
    register(() => true)
    renderSection()

    expect(screen.getAllByRole('group')).toHaveLength(3)
    expect(
      screen.getByRole('button', { name: 'arrange.distributeVertical' }),
    ).toBeEnabled()
  })

  it('hides the whole section while no button can act and no caption says why, as on a read-only tab', () => {
    register(() => false)
    renderSection()

    expect(screen.queryByRole('heading', { name: 'Arrange' })).toBeNull()
  })

  it('keeps the caption alone while no button can act', () => {
    register(() => false)
    renderSection('Arrange moves elements placed freely.')

    expect(screen.queryAllByRole('group')).toHaveLength(0)
    expect(
      screen.getByText('Arrange moves elements placed freely.'),
    ).toBeVisible()
  })
})
