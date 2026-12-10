import '../../styles.css'

import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { liveStore } from '@/client/live/store'
import type { CopyFacts, CopyPart } from '@/shared/records/components'
import { ringFocused } from '@/test/focus-ring'
import { contrastHovered } from '@/test/hover-contrast'

import type { ElementKey } from '../selection'
import { PropertiesSection } from './properties'

const HASH = 'c'.repeat(64)
const SAVE: ElementKey = { frame: 'site/home/settings', index: 5, hash: HASH }

const ICON: CopyPart = { name: 'icon', style: {} }
const LABEL: CopyPart = {
  name: 'label',
  style: { color: 'var(--primary)', 'font-size': '14px' },
}

/** Properties of a copy whose main exposes `parts`, as the inspector draws it. */
function renderParts(parts: CopyPart[]) {
  const writePart = vi.fn(async () => true)
  const facts: CopyFacts = {
    ref: SAVE.frame,
    hash: HASH,
    index: SAVE.index,
    name: 'fb-button',
    main: true,
    variants: [],
    values: {},
    slots: [{ name: '', index: SAVE.index, text: 'Save changes' }],
    parts,
  }
  render(
    <PropertiesSection
      page="site/home"
      element={SAVE}
      load={async () => facts}
      writePart={writePart}
    />,
  )
  return { writePart }
}

beforeEach(() => {
  act(() => liveStore.setState({ canWrite: true }))
})

afterEach(() => {
  act(() => liveStore.setState({ canWrite: false }))
})

describe('the Parts group', () => {
  it('draws nothing for a main exposing no part', async () => {
    renderParts([])

    await screen.findByLabelText('Text')
    expect(screen.queryByRole('group', { name: 'Parts' })).toBeNull()
  })

  it('folds each part but one the copy overrides, whose values show', async () => {
    renderParts([ICON, LABEL])

    expect(await screen.findByRole('button', { name: 'icon' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.getByRole('button', { name: 'label' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByLabelText('Text color')).toHaveValue('var(--primary)')
    expect(screen.getByLabelText('Fill')).toHaveValue('')
  })

  it('opens a part from its name', async () => {
    const user = userEvent.setup()
    renderParts([ICON])

    await user.click(await screen.findByRole('button', { name: 'icon' }))

    expect(screen.getByRole('group', { name: 'icon' })).toBeVisible()
    expect(screen.getByLabelText('Radius')).toBeVisible()
  })

  it("writes a field as the part's declaration on Enter", async () => {
    const user = userEvent.setup()
    const { writePart } = renderParts([LABEL])

    await user.type(await screen.findByLabelText('Radius'), '8px{Enter}')

    expect(writePart).toHaveBeenCalledExactlyOnceWith(SAVE, 'label', {
      kind: 'style',
      property: 'border-radius',
      value: '8px',
    })
  })

  it('clears one declaration with a blanked field', async () => {
    const user = userEvent.setup()
    const { writePart } = renderParts([LABEL])

    await user.clear(await screen.findByLabelText('Size'))
    await user.keyboard('{Enter}')

    expect(writePart).toHaveBeenCalledExactlyOnceWith(SAVE, 'label', {
      kind: 'style',
      property: 'font-size',
      value: '',
    })
  })

  it('drops everything a part sets on Clear, keeping focus on its name', async () => {
    const user = userEvent.setup()
    const { writePart } = renderParts([ICON, LABEL])

    await user.click(await screen.findByRole('button', { name: 'Clear label' }))

    expect(writePart).toHaveBeenCalledExactlyOnceWith(SAVE, 'label', {
      kind: 'clear',
    })
    expect(screen.getByRole('button', { name: 'label' })).toHaveFocus()
  })

  it('offers Clear only on a part the copy overrides', async () => {
    renderParts([ICON, LABEL])

    await screen.findByRole('button', { name: 'Clear label' })
    expect(screen.queryByRole('button', { name: 'Clear icon' })).toBeNull()
  })

  it('sets nothing from a read-only tab', async () => {
    act(() => liveStore.setState({ canWrite: false }))
    renderParts([LABEL])

    expect(await screen.findByLabelText('Radius')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Clear label' })).toBeDisabled()
  })

  it('keeps a long part name inside a narrow inspector', async () => {
    const name = 'a-very-long-part-name-no-inspector-could-ever-hold'
    const { container } = render(
      <div style={{ width: 240 }}>
        <PropertiesSection
          page="site/home"
          element={SAVE}
          load={async () => ({
            ref: SAVE.frame,
            hash: HASH,
            index: SAVE.index,
            name: 'fb-button',
            main: true,
            variants: [],
            values: {},
            slots: [],
            parts: [{ name, style: { color: 'red' } }],
          })}
          writePart={async () => true}
        />
      </div>,
    )

    const clear = await screen.findByRole('button', { name: `Clear ${name}` })

    expect(clear.getBoundingClientRect().right).toBeLessThanOrEqual(
      container.getBoundingClientRect().left + 240,
    )
  })

  describe.each(['light', 'dark'])('in the %s theme', (theme) => {
    beforeEach(() => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    })

    afterEach(() => {
      document.documentElement.classList.remove('dark')
    })

    it('reads a hovered part name and Clear at 4.5:1 or better', async () => {
      renderParts([LABEL])
      const name = await screen.findByRole('button', { name: 'label' })
      const clear = screen.getByRole('button', { name: 'Clear label' })

      expect(await contrastHovered(name)).toBeGreaterThanOrEqual(4.5)
      expect(await contrastHovered(clear)).toBeGreaterThanOrEqual(4.5)
    })

    it('rings a focused part name at 3:1 or better', async () => {
      renderParts([ICON])

      expect(
        await ringFocused(await screen.findByRole('button', { name: 'icon' })),
      ).toBeGreaterThanOrEqual(3)
    })
  })
})
