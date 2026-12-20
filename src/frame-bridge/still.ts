import { VIEWER_TAG } from '@/shared/model-viewer'

/** A clip the page plays, its `pause` absent on a viewer no script drew yet. */
interface Clip extends Element {
  pause?: () => void
}

/**
 * Stops everything the page plays where it stands, so a page drawn over its
 * own next load never sounds twice, and pauses a clip its script starts later.
 */
export function holdStill(doc: Document): void {
  for (const animation of doc.getAnimations()) animation.pause()
  const clips = doc.querySelectorAll<Clip>(`video, audio, ${VIEWER_TAG}`)
  for (const clip of clips) clip.pause?.()
  // Captured, since `play` does not bubble.
  doc.addEventListener(
    'play',
    ({ target }) => {
      if (target instanceof Element) (target as Clip).pause?.()
    },
    true,
  )
}
