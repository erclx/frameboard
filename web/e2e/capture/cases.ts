import type { CaptureCase, CaptureSection } from '../capture-types'

/** Where a case flagged `evidence: true` writes its committed frames. */
export const EVIDENCE_ROOT = 'e2e/evidence'

/**
 * The landing page's own beats, top to bottom. Every entry is a section a
 * reviewer reads on its own, so a diff lands on the part that moved rather
 * than on one image of the whole page.
 */
const HOME_SECTIONS: CaptureSection[] = [
  { name: 'nav', selector: '[data-bar]' },
  { name: 'hero', selector: '#hero' },
  { name: 'walkthrough', selector: '#walkthrough' },
  { name: 'themes', selector: '#themes' },
  { name: 'close', selector: '#close' },
  { name: 'footer', selector: 'footer' },
]

/** The version link moves with each release, so every frame paints over it. */
const MASK = ['[data-version]']

export const CASES: CaptureCase[] = [
  {
    section: 'home',
    theme: 'default',
    route: '/',
    evidence: true,
    sections: HOME_SECTIONS,
    mask: MASK,
  },
  {
    section: 'home',
    theme: 'dark',
    route: '/',
    sections: HOME_SECTIONS,
    mask: MASK,
    setup: (page) => page.emulateMedia({ colorScheme: 'dark' }),
  },
  {
    section: 'dark-hero',
    theme: 'dark',
    route: '/',
    evidence: true,
    excludeViewports: ['320', '768', '1536'],
    sections: HOME_SECTIONS,
    mask: MASK,
    setup: (page) => page.emulateMedia({ colorScheme: 'dark' }),
  },
  {
    section: 'film-open',
    theme: 'default',
    route: '/',
    evidence: true,
    excludeViewports: ['768', '1536'],
    sections: [{ name: 'hero', selector: '#hero' }],
    // The film plays on, so its own picture is painted over.
    mask: [...MASK, '#hero video'],
    setup: async (page) => {
      await page.addInitScript(() => {
        window.addEventListener('load', () => {
          // This case scrolls to the hero alone, and the harness waits on every image.
          for (const image of document.images) image.loading = 'eager'
          document.querySelector<HTMLElement>('[data-play]')?.click()
        })
      })
    },
  },
]
