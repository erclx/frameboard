import { type Page } from '@playwright/test'

import type { ServerMessage } from '@/shared/live-messages'
import type { SectionRecord } from '@/shared/records/list'

import { wholeBoards } from '../../support/whole-boards'
import type { CaptureCase } from '../types'
import {
  asWriter,
  AVATAR,
  both,
  hoverOnLoad,
  onCanvas,
  readyWhen,
  ROW_FRAMES,
  STATE_ONLY,
  themedFor,
} from './setup'

/** Draws webapp/home with one section around hero and about. */
export function sectionOnHome(page: Page): Promise<void> {
  return sectionsOn('webapp/home', [
    {
      name: 'onboarding',
      box: { x: -40, y: -200, width: 1990, height: 1140 },
      order: 0,
      tone: null,
      frames: ['hero', 'about'],
    },
  ])(page)
}

/** Draws marketing/states with a section around each of its three frames, left to right. */
function aroundEach(
  ...sections: readonly (readonly [string, SectionRecord['tone']])[]
): (page: Page) => Promise<void> {
  const frames = ['free', 'colors', 'sized'] as const
  return sectionsOn(
    'marketing/states',
    sections.map(([name, tone], order) => ({
      name,
      box: { x: order * 470 - 24, y: -200, width: 438, height: 1068 },
      order,
      tone,
      frames: frames.slice(order, order + 1),
    })),
  )
}

/** A picked, a muted, and a current section, so each tone's strip sits beside the next. */
const tonedSections = aroundEach(
  ['pick', 'picked'],
  ['set-aside', 'muted'],
  ['next-round', 'current'],
)

/** Selects a plain and a picked section of three by Shift-clicking their names. */
const twoSectionsSelected = both(
  aroundEach(['question', null], ['answer', 'picked'], ['next-round', null]),
  onCanvas({ sections: ['question', 'answer'] }),
)

/** Selects both sections of webapp/home, one around each frame, for the menu that waits on its write. */
export const homeSectionsSelected = both(
  sectionsOn('webapp/home', [
    {
      name: 'desktop',
      box: { x: -40, y: -200, width: 1510, height: 1140 },
      order: 0,
      tone: null,
      frames: ['hero'],
    },
    {
      name: 'phone',
      box: { x: 1490, y: -200, width: 450, height: 1140 },
      order: 1,
      tone: 'picked',
      frames: ['about'],
    },
  ]),
  onCanvas({ sections: ['desktop', 'phone'] }),
)

/**
 * Draws marketing/states as a column of three sections 80 px apart, the first
 * folding two frames, the middle one picked, and the last empty, beside one a
 * phone wide, so zoomed out each strip crosses the frame above it.
 */
const stackedSections = sectionsOn(
  'marketing/states',
  [
    {
      name: 'question',
      box: { x: -40, y: -200, width: 3000, height: 1320 },
      order: 0,
      tone: null,
      frames: ['free', 'colors'],
    },
    {
      name: 'answer',
      box: { x: -40, y: 1200, width: 3000, height: 1320 },
      order: 1,
      tone: 'picked',
      frames: ['sized'],
    },
    {
      name: 'next-round',
      box: { x: -40, y: 2600, width: 3000, height: 1000 },
      order: 2,
      tone: null,
      frames: [],
    },
    {
      name: 'phone-only',
      box: { x: 3040, y: -200, width: 470, height: 1084 },
      order: 3,
      tone: null,
      frames: [],
    },
  ],
  {
    free: { x: 0, y: 0, width: 1920, height: 1080 },
    colors: { x: 2000, y: 0, width: 920, height: 1080 },
    sized: { x: 0, y: 1400, width: 1920, height: 1080 },
  },
)

/**
 * Once `ready` draws, zooms the canvas out by `notches` ctrl+wheel notches at
 * its center, as a pinch out does, waiting in an init script since `setup`
 * runs before the harness navigates.
 */
function zoomedOutOnLoad(
  ready: string,
  notches: number,
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ ready, notches, frames }) => {
        if (window !== window.top) return
        let left = frames
        const zoom = () => {
          const viewport = document.querySelector(ready)
            ? document.querySelector('[data-layer]')?.parentElement
            : null
          if (!viewport) {
            if (--left > 0) requestAnimationFrame(zoom)
            else console.error(`${ready} never drew to zoom out from`)
            return
          }
          const {
            left: x,
            top: y,
            width,
            height,
          } = viewport.getBoundingClientRect()
          for (let notch = 0; notch < notches; notch++) {
            viewport.dispatchEvent(
              new WheelEvent('wheel', {
                deltaY: 300,
                ctrlKey: true,
                clientX: x + width / 2,
                clientY: y + height / 2,
                bubbles: true,
                cancelable: true,
              }),
            )
          }
        }
        document.addEventListener('DOMContentLoaded', zoom)
      },
      { ready, notches, frames: ROW_FRAMES },
    )
  }
}

/**
 * Adds `sections` to the page `ref` on every board the server sends, moving
 * each frame `boxes` names, so the tracked fixture holds no section.
 */
function sectionsOn(
  ref: string,
  sections: readonly SectionRecord[],
  boxes: Readonly<Record<string, SectionRecord['box']>> = {},
): (page: Page) => Promise<void> {
  return (page) =>
    page.routeWebSocket('**/api/live', (socket) => {
      const server = socket.connectToServer()
      server.onMessage((message) => {
        const parsed = JSON.parse(String(message)) as ServerMessage
        if (parsed.type !== 'board') {
          socket.send(message)
          return
        }
        const projects = parsed.data.projects.map((project) => ({
          ...project,
          pages: project.pages.map((shown) =>
            shown.ref === ref
              ? {
                  ...shown,
                  sections: [...sections],
                  frames: shown.frames.map((frame) => ({
                    ...frame,
                    box: boxes[frame.name] ?? frame.box,
                  })),
                }
              : shown,
          ),
        }))
        socket.send(
          JSON.stringify({ ...parsed, data: { ...parsed.data, projects } }),
        )
      })
      socket.onMessage((message) => server.send(wholeBoards(message)))
    })
}

/** The board's sections, whole and zoomed out until their strips take in the frame names. */
export function sectionsCases(theme: 'light' | 'dark'): CaptureCase[] {
  const themed = themedFor(theme)
  return [
    {
      // A section around both frames, its box on the canvas and its row in Layers.
      section: 'sections',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(sectionOnHome, readyWhen('[data-section="onboarding"]')),
      ),
    },
    {
      // A section dragged by its name, then put back with the button down.
      section: 'section-move-cancelled',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          sectionOnHome,
          onCanvas({
            select: ['webapp/home/hero'],
            awaitWrite: true,
            // The strip sits above the section's edge.
            hold: { from: [-30, -210], to: [90, -130] },
            cancel: true,
          }),
          readyWhen('[data-section="onboarding"]'),
        ),
      ),
    },
    {
      // Two of three sections selected, a dotted line around both with corners and their count.
      section: 'sections-selected',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(twoSectionsSelected, readyWhen('[data-section-group]')),
      ),
    },
    {
      // A picked, a muted, and a current section, each strip carrying its tone and name.
      section: 'section-tones',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(tonedSections, readyWhen('[data-section-tone="current"]')),
      ),
    },
    {
      // Zoomed out past the 200 px pad, each frame label folds into its strip.
      section: 'section-ribbon-fold',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          tonedSections,
          zoomedOutOnLoad('[data-section-tone="current"]', 10),
          readyWhen('[data-frame][data-label-folded]'),
        ),
      ),
    },
    ...(
      [
        // Near 6% each strip crosses the frame above it, one counting two frames and their finding.
        ['section-strip-low-zoom', 7],
        // Near 11% the frame names keep their place under the strips.
        ['section-strip-mid-zoom', 4],
      ] as const
    ).map(([section, notches]) => ({
      section,
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          stackedSections,
          zoomedOutOnLoad('[data-section="phone-only"]', notches),
          readyWhen('[data-section="phone-only"]'),
        ),
      ),
    })),
    {
      // A frame folded beside another shows its own label under the strip while hovered.
      section: 'section-strip-hover',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          stackedSections,
          zoomedOutOnLoad('[data-section="phone-only"]', 7),
          hoverOnLoad(
            '[data-frame="marketing/states/free"][data-label-folded]',
          ),
          readyWhen('[data-label-hover][data-label-folded="shared"]'),
        ),
      ),
    },
  ]
}
