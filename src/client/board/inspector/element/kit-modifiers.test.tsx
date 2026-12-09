import '../../../styles.css'

import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createLiveStore, liveStore, receiveBoard } from '@/client/live/store'
import type { KitModifier } from '@/shared/kits'
import { boardOf, frameOf, pageOf } from '@/test/board'

import { recorder } from './fixtures'
import { KitModifiers } from './kit-modifiers'

const PRIMARY: KitModifier = {
  class: 'kit-primary',
  on: 'kit-button',
  label: 'Primary',
}

const QUIET: KitModifier = {
  class: 'kit-quiet',
  on: 'kit-card',
  label: 'Quiet',
}

/** Puts a hero naming `kit` on the live board, in a project holding the sketch kit alone. */
function heroNaming(kit: string | undefined) {
  const board = boardOf(
    pageOf([frameOf('hero', kit === undefined ? {} : { kit })]),
  )
  const sketch = {
    name: 'sketch',
    title: 'Sketch',
    frameCount: 1,
    modifiers: [PRIMARY, QUIET],
  }
  receiveBoard(liveStore, {
    ...board,
    projects: board.projects.map((project) => ({ ...project, kits: [sketch] })),
  })
}

/** Renders the row over an element carrying `classes`, recording what it writes. */
function renderRow(
  classes: readonly string[] | undefined,
  { disabled = false, answer = true } = {},
) {
  const { changes, write } = recorder(answer)
  const row = (next: readonly string[] | undefined) => (
    <KitModifiers
      frame="studio/home/hero"
      classes={next}
      disabled={disabled}
      write={write}
    />
  )
  const { rerender } = render(row(classes))
  return {
    changes,
    /** Draws the row over the element's next reading. */
    reread: (next: readonly string[]) => rerender(row(next)),
  }
}

const chip = () => screen.getByRole('button', { name: 'Primary' })

beforeEach(() => heroNaming('sketch'))

afterEach(() => act(() => liveStore.setState(createLiveStore().getState())))

describe('KitModifiers', () => {
  it('shows a chip for each modifier whose base class the element carries', () => {
    renderRow(['kit-button'])

    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['Primary'])
    expect(screen.getByRole('group', { name: 'Kit' })).toBeVisible()
  })

  it.each([
    ['no base class', ['card', 'kit-buttons']],
    ['a modifier class without its base', ['kit-primary']],
    ['no class', []],
    ['classes its page is too old to read', undefined],
  ])('shows nothing for an element carrying %s', (_case, classes) => {
    renderRow(classes)

    expect(screen.queryByRole('group', { name: 'Kit' })).toBeNull()
  })

  it.each([
    ['on', ['kit-button', 'kit-primary'], 'true'],
    ['off', ['kit-button'], 'false'],
  ])('reads %s from the element’s classes', (_case, classes, pressed) => {
    renderRow(classes)

    expect(chip()).toHaveAttribute('aria-pressed', pressed)
  })

  it.each([
    ['on', ['kit-button'], true],
    ['off', ['kit-button', 'kit-primary'], false],
  ])('turns its one class %s', async (_case, classes, on) => {
    const { changes } = renderRow(classes)

    await userEvent.click(chip())

    expect(changes).toEqual([{ kind: 'class', name: 'kit-primary', on }])
  })

  it('turns from the keyboard', async () => {
    const { changes } = renderRow(['kit-button'])

    await userEvent.tab()
    await userEvent.keyboard(' ')

    expect(changes).toEqual([{ kind: 'class', name: 'kit-primary', on: true }])
  })

  it('shows a press at once and turns it back on a second, ahead of the next reading', async () => {
    const { changes } = renderRow(['kit-button'])

    await userEvent.click(chip())
    expect(chip()).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(chip())

    expect(chip()).toHaveAttribute('aria-pressed', 'false')
    expect(changes.map((change) => 'on' in change && change.on)).toEqual([
      true,
      false,
    ])
  })

  it('reads off again once an undo takes the class back out', async () => {
    const { reread } = renderRow(['kit-button'])
    await userEvent.click(chip())
    reread(['kit-button', 'kit-primary'])

    reread(['kit-button'])

    expect(chip()).toHaveAttribute('aria-pressed', 'false')
  })

  it('reads as it was once the write is refused', async () => {
    renderRow(['kit-button'], { answer: false })

    await userEvent.click(chip())

    expect(chip()).toHaveAttribute('aria-pressed', 'false')
  })

  it('takes no press while the tab may not write', async () => {
    const { changes } = renderRow(['kit-button'], { disabled: true })

    await userEvent.click(chip(), { pointerEventsCheck: 0 })

    expect(chip()).toBeDisabled()
    expect(changes).toEqual([])
  })

  it.each([
    ['no kit', undefined],
    ['a kit its project does not hold', 'brand'],
  ])('shows nothing in a frame naming %s', (_case, kit) => {
    heroNaming(kit)

    renderRow(['kit-button'])

    expect(screen.queryByRole('group', { name: 'Kit' })).toBeNull()
  })
})
