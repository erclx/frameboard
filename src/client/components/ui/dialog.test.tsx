import '../../styles.css'

import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { resizeWindow } from '@/test/viewport'

import { Dialog, DialogContent, DialogTitle } from './dialog'

async function openFixedDialog(): Promise<HTMLElement> {
  render(
    <Dialog open>
      <DialogContent className="h-[400px]">
        <DialogTitle>New folder</DialogTitle>
      </DialogContent>
    </Dialog>,
  )
  return screen.findByRole('dialog')
}

describe('DialogContent', () => {
  afterEach(async () => {
    await resizeWindow(1280, 800)
  })

  // Read at once, so a `top` still sliding from the middle would show.
  it('opens on its pinned line, with no slide from the middle', async () => {
    await resizeWindow(1280, 720)

    const dialog = await openFixedDialog()

    expect(dialog.offsetTop).toBe(144)
  })

  // `offsetTop` reads layout, so the opening zoom does not move the number.
  it.each([
    { height: 720, top: 144 },
    { height: 1000, top: 270 },
  ])(
    'rests with 45% of the free space above it at a $height window',
    async ({ height, top }) => {
      await resizeWindow(1280, height)

      const dialog = await openFixedDialog()

      expect(dialog.offsetTop).toBe(top)
    },
  )

  it('pins again at 45% when the window resizes', async () => {
    await resizeWindow(1280, 720)
    const dialog = await openFixedDialog()
    expect(dialog.offsetTop).toBe(144)

    await resizeWindow(1280, 1000)

    await expect.poll(() => dialog.offsetTop).toBe(270)
  })

  it('stays 16px under the top of a window shorter than itself', async () => {
    await resizeWindow(1280, 300)

    const dialog = await openFixedDialog()

    expect(dialog.offsetTop).toBe(16)
  })
})
