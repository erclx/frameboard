import type { Locator, Page } from '@playwright/test'

/**
 * The canvas on screen. A page switch keeps the page it left mounted and
 * hidden, so an unscoped read can resolve to two canvases.
 */
export function liveCanvas(page: Page): Locator {
  return page.locator('[data-canvas]:visible')
}

/**
 * The pan and zoom layer inside the canvas on screen. It is scoped through the
 * canvas rather than `:visible`, since the layer holds only absolute children
 * and draws no box of its own.
 */
export function liveLayer(page: Page): Locator {
  return liveCanvas(page).locator('[data-layer]')
}

/**
 * A point on a frame's label strip, just above its top left corner, where a
 * press selects and carries the frame rather than picking an element in it.
 */
export async function frameLabel(
  frame: Locator,
): Promise<{ x: number; y: number }> {
  const box = await frame.boundingBox()
  if (!box) throw new Error('The frame has no box on screen')
  return { x: box.x + 12, y: box.y - 8 }
}
