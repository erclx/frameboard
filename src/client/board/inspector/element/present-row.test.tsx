import '../../../styles.css'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { StepAttributes } from '@/shared/present-steps'

import { inspectorTabStore } from '../tab-store'
import { InspectorTabs } from '../tabs'
import { PresentRow } from './present-row'

const NO_STEP: StepAttributes = { step: null, effect: null, start: null }

beforeEach(() => {
  inspectorTabStore.setState({ tab: 'design' })
})

/** The Design tab holding the row, beside a Slides tab standing for the element's steps. */
function mount(step: StepAttributes) {
  render(
    <InspectorTabs
      design={<PresentRow step={step} />}
      slides={
        <>
          <p>The element’s step</p>
          <label htmlFor="inspector-step-field">Appears on step</label>
          <input id="inspector-step-field" />
        </>
      }
      export={null}
    />,
  )
}

describe('the Present row', () => {
  it('names the step an element holds', () => {
    mount({ step: '2', effect: 'fly', start: 'with' })

    expect(
      screen.getByRole('button', { name: /^Step 2, Fly/ }),
    ).toBeInTheDocument()
  })

  it.each([
    ['no step', NO_STEP],
    ['a bad number', { step: '0', effect: 'fly', start: null }],
  ])('shows an element with %s as the header and a + alone', (_name, step) => {
    mount(step)

    expect(screen.getByRole('heading', { name: 'Present' })).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Add a step, in Slides' }),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Step/ })).toBeNull()
  })

  it('opens the Slides tab from an element holding a step', async () => {
    mount({ step: '2', effect: null, start: null })

    await userEvent.click(screen.getByRole('button', { name: /^Step 2/ }))

    expect(screen.getByText('The element’s step')).toBeVisible()
  })

  it('moves focus to the tab it opened, since it leaves with its own', async () => {
    mount({ step: '2', effect: null, start: null })
    screen.getByRole('button', { name: /^Step 2/ }).focus()

    await userEvent.keyboard('{Enter}')

    expect(screen.getByRole('tab', { name: 'Slides' })).toHaveFocus()
  })

  it('opens the Slides tab on its step field from the +', async () => {
    mount(NO_STEP)

    await userEvent.click(
      screen.getByRole('button', { name: 'Add a step, in Slides' }),
    )

    expect(
      screen.getByRole('textbox', { name: 'Appears on step' }),
    ).toHaveFocus()
  })
})
