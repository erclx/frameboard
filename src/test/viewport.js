// Plain JavaScript with a hand-written `viewport.d.ts`, for the reason
// `motion.js` gives about letting tsc see `vitest/browser`.
import { page } from 'vitest/browser'

/** Resizes the test browser's window, which every later test in the file keeps. */
export async function resizeWindow(width, height) {
  await page.viewport(width, height)
}
