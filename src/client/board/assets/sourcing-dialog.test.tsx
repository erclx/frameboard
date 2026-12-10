import '../../styles.css'

import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { resizeWindow } from '@/test/viewport'

import { openSourcing, sourcingDialogStore } from './open-dialog'
import { SourcingDialog } from './sourcing-dialog'

async function openDialog(): Promise<HTMLElement> {
  render(<SourcingDialog project="studio" buttonOf={() => null} />)
  act(() => openSourcing('studio', 'find'))
  return screen.findByRole('dialog')
}

describe('SourcingDialog', () => {
  afterEach(async () => {
    act(() => sourcingDialogStore.setState({ open: false }))
    await resizeWindow(1280, 800)
  })

  // The toolbar floats at the window's foot, so the dialog stops 72px short.
  it.each([
    { window: 720, height: 540 },
    { window: 1000, height: 620 },
  ])(
    'stands $height px tall at a $window window',
    async ({ window: windowHeight, height }) => {
      await resizeWindow(1280, windowHeight)

      const dialog = await openDialog()

      await expect.poll(() => dialog.offsetHeight).toBe(height)
    },
  )
})
