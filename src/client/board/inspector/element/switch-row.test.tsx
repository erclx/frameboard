import '../../../styles.css'

import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { fillContrastOnPage } from '@/test/contrast'

import { SwitchRow } from './switch-row'

afterEach(() => {
  document.documentElement.classList.remove('dark')
})

describe('SwitchRow', () => {
  it.each(['light', 'dark'])(
    'draws an off switch’s track at 3:1 or better on the %s panel',
    (theme) => {
      if (theme === 'dark') document.documentElement.classList.add('dark')
      render(
        <div className="bg-sidebar">
          <SwitchRow
            label="Show device"
            on={false}
            disabled={false}
            onTurn={() => {}}
          />
        </div>,
      )

      expect(
        fillContrastOnPage(screen.getByRole('switch', { name: 'Show device' })),
      ).toBeGreaterThanOrEqual(3)
    },
  )
})
