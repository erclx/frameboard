import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { type Page } from '@playwright/test'

import type { CaptureCase } from '../types'
import {
  asWriter,
  AVATAR,
  both,
  elementInFrame,
  headlineOnHero,
  menuOn,
  noAgentChanges,
  pressOnLoad,
  readyWhen,
  SERVED_BOARD,
  STATE_ONLY,
  TAB_FRAMES,
  themedFor,
} from './setup'

const FIXTURES = join(import.meta.dirname, '../../../test/fixtures/frames')

/** `fb-button` in two variants, the main every case but the parts draws from. */
const BUTTON = join(FIXTURES, 'component-button.html')

/** `fb-button` in two variants, exposing an `icon` and a `label` part. */
const PARTS = join(FIXTURES, 'component-parts.html')

const HERO = 'webapp/home/hero'

/** Two copies of `fb-button`, nothing on them overridden. */
function copiesOnHero(page: Page): Promise<void> {
  return serveCopies(page, BUTTON)
}

/** Two copies of an `fb-button` exposing its parts, the first copy's label overridden. */
function partsOnHero(page: Page): Promise<void> {
  return serveCopies(
    page,
    PARTS,
    '<style>\n#save::part(label) {\n  color: var(--accent);\n  font-size: 18px;\n}\n</style>',
  )
}

/**
 * Serves `fb-button` beside hero with two copies under its headline, hero's
 * head also holding `style`, and puts hero back and the main away once the
 * capture page closes.
 */
async function serveCopies(
  page: Page,
  source: string,
  style = '',
): Promise<void> {
  const hero = join(SERVED_BOARD, `${HERO}.html`)
  const folder = join(SERVED_BOARD, 'webapp/assets/components')
  const main = join(folder, 'fb-button.html')
  const original = readFileSync(hero, 'utf8')
  const made = !existsSync(folder)
  mkdirSync(folder, { recursive: true })
  // A box of its own, so a capture can press the copy as a person does.
  writeFileSync(
    main,
    readFileSync(source, 'utf8').replace(
      'display: contents',
      'display: inline-block',
    ),
  )
  writeFileSync(
    hero,
    original
      .replace('</head>', `${style}</head>`)
      .replace(
        '<p data-name="Caption">',
        '<fb-button id="save" variant="primary">Save changes</fb-button> <fb-button variant="ghost">Cancel</fb-button><p data-name="Caption">',
      ),
  )
  page.once('close', () => {
    writeFileSync(hero, original)
    rmSync(made ? folder : main, { recursive: true, force: true })
  })
}

/** Opens the left panel's Assets tab once the board has drawn it. */
async function assetsTab(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    let left = frames
    const open = () => {
      // A tab is disabled until the board loads, and a press then is lost.
      const tab = [...document.querySelectorAll('[role="tab"]')].find(
        (candidate) =>
          candidate.textContent?.trim() === 'Assets' &&
          !candidate.hasAttribute('data-disabled'),
      )
      if (tab instanceof HTMLElement) tab.click()
      else if (--left > 0) requestAnimationFrame(open)
      else console.error('No Assets tab to open')
    }
    document.addEventListener('DOMContentLoaded', open)
  }, TAB_FRAMES)
}

/** The Components section, a copy's Properties, Create component's dialog, and the main view, in `theme`. */
export function componentsCases(theme: 'light' | 'dark'): CaptureCase[] {
  const themed = themedFor(theme)
  const shared = {
    writes: 'board' as const,
    theme,
    route: '/p/webapp/home',
    evidence: true,
    excludeViewports: STATE_ONLY,
    mask: [AVATAR],
  }
  const onCopy = both(
    copiesOnHero,
    noAgentChanges,
    asWriter,
    elementInFrame(HERO, 'fb-button'),
  )
  return [
    {
      ...shared,
      section: 'components-section',
      // The section leading Assets, its fb-button tile previewing the variants.
      setup: themed(
        both(
          copiesOnHero,
          noAgentChanges,
          asWriter,
          assetsTab,
          readyWhen('section[aria-label="Components"] li iframe'),
        ),
      ),
    },
    {
      ...shared,
      section: 'copy-properties',
      // Save changes selected, Properties leading the inspector with primary checked.
      setup: themed(
        both(
          onCopy,
          readyWhen(
            '[aria-labelledby="inspector-properties"] [role="radio"][aria-checked="true"]',
          ),
        ),
      ),
    },
    {
      ...shared,
      section: 'copy-parts',
      // Save changes selected, its label part overridden and open under Parts.
      setup: themed(
        both(
          partsOnHero,
          noAgentChanges,
          asWriter,
          elementInFrame(HERO, 'fb-button'),
          readyWhen(
            '[aria-labelledby="inspector-properties"] [aria-expanded="true"]',
          ),
        ),
      ),
    },
    {
      ...shared,
      section: 'create-component',
      // The headline's Create component dialog, its name grown from the text.
      setup: themed(
        both(
          copiesOnHero,
          noAgentChanges,
          asWriter,
          headlineOnHero,
          menuOn({ element: true }),
          chooseCreate,
          readyWhen('[role="dialog"] input[aria-describedby]'),
        ),
      ),
    },
    {
      ...shared,
      section: 'main-view',
      // fb-button's main open over the canvas, a copy per variant beside its editor.
      setup: themed(
        both(
          onCopy,
          pressOnLoad('^Edit main$'),
          readyWhen('nav[aria-label="Breadcrumb"]'),
        ),
      ),
    },
  ]
}

/** Chooses Create component once the element menu shows it. */
async function chooseCreate(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    let left = frames
    const choose = () => {
      const item = [
        ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ].find((candidate) =>
        candidate.textContent?.trim().startsWith('Create component'),
      )
      if (item) item.click()
      else if (--left > 0) requestAnimationFrame(choose)
      else console.error('No Create component row to choose')
    }
    document.addEventListener('DOMContentLoaded', choose)
  }, TAB_FRAMES)
}
