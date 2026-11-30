import type { Page } from 'playwright-core'

import { FrameboardError } from '@/shared/errors'

/**
 * Families the browser maps to a face itself, so no frame has to supply one.
 * The two system aliases are here because system font stacks open with them.
 */
const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
  '-apple-system',
  'blinkmacsystemfont',
])

/** The families of a computed `font-family` list, unquoted, in order. */
export function parseFontFamilies(fontFamily: string): string[] {
  const families: string[] = []
  let current = ''
  let quote: string | null = null
  for (const char of fontFamily) {
    if (quote) {
      if (char === quote) quote = null
      else current += char
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === ',') {
      families.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  families.push(current.trim())
  return families.filter((family) => family !== '')
}

/**
 * The first family in a stack, null when generic or the browser's default,
 * which a frame naming it on purpose also hits, since a computed style cannot
 * tell the two apart.
 */
export function requestedFamily(
  fontFamily: string,
  defaultFamily: string,
): string | null {
  const [first] = parseFontFamilies(fontFamily)
  if (first === undefined || GENERIC_FAMILIES.has(first.toLowerCase())) {
    return null
  }
  const [browserDefault] = parseFontFamilies(defaultFamily)
  if (first.toLowerCase() === browserDefault?.toLowerCase()) return null
  return first
}

/**
 * The OpenType weight and width names, the abbreviations Noto's script faces
 * use, and the two slopes, as Chromium names `Noto Sans SemiBold` at 600.
 */
const FACE_DESCRIPTORS = new Set(
  [
    'Thin',
    'Hairline',
    'ExtraLight',
    'UltraLight',
    'Light',
    'Regular',
    'Book',
    'Medium',
    'SemiBold',
    'DemiBold',
    'Bold',
    'ExtraBold',
    'UltraBold',
    'Black',
    'Heavy',
    'UltraCondensed',
    'ExtraCondensed',
    'Condensed',
    'SemiCondensed',
    'SemiExpanded',
    'Expanded',
    'ExtraExpanded',
    'UltraExpanded',
    'ExtLt',
    'Med',
    'SemBd',
    'ExtBd',
    'Blk',
    'Cond',
    'Italic',
    'Oblique',
  ].map((word) => word.toLowerCase()),
)

/**
 * Whether a rendered family is the requested one or one of its faces named
 * for a weight, width, or slope, so Noto Sans Mono still fails Noto Sans.
 */
export function matchesRequestedFamily(
  requested: string,
  platform: string,
): boolean {
  const want = requested.toLowerCase()
  const got = platform.toLowerCase()
  if (got === want) return true
  if (!got.startsWith(`${want} `)) return false
  return got
    .slice(want.length)
    .trim()
    .split(/\s+/)
    .every((word) => FACE_DESCRIPTORS.has(word))
}

interface TextRead {
  elements: TextElement[]
  /** The computed `font-family` of an unstyled document in this browser. */
  defaultFamily: string
}

interface TextElement {
  /** The element's address index, skipping Frameboard's own injected elements. */
  index: number
  /** Its position in `querySelectorAll('*')`, which the protocol's node list shares. */
  domIndex: number
  fontFamily: string
}

/**
 * Refuses `font-missing` when a text element's requested family neither
 * loaded as a web face nor rendered from an installed font of that name, so
 * a capture never shows the browser's fallback as the frame's design.
 */
export async function assertFontsPresent(
  page: Page,
  ref: string,
): Promise<void> {
  const { elements, defaultFamily } = await page.evaluate(readTextElements)
  const firstUse = new Map<string, TextElement>()
  for (const element of elements) {
    const family = requestedFamily(element.fontFamily, defaultFamily)
    if (family === null) continue
    const key = family.toLowerCase()
    if (!firstUse.has(key)) firstUse.set(key, element)
  }
  if (firstUse.size === 0) return

  const loaded = new Set(
    (await page.evaluate(loadedFamilies)).map((family) => family.toLowerCase()),
  )
  const unloaded = [...firstUse].filter(([key]) => !loaded.has(key))
  if (unloaded.length === 0) return

  const platform = await platformFamilies(
    page,
    unloaded.map(([, element]) => element.domIndex),
  )
  for (const [key, element] of unloaded) {
    const rendered = platform.get(element.domIndex) ?? new Set<string>()
    if ([...rendered].some((name) => matchesRequestedFamily(key, name))) {
      continue
    }
    const family = requestedFamily(element.fontFamily, defaultFamily) ?? key
    throw new FrameboardError(
      'font-missing',
      `${ref} asks for the font ${family}, first at element ${element.index}, and it neither loads nor is on this machine. Install it with frameboard font find, load it from the project's assets/, or name a family this machine has.`,
      { ref, family, element: element.index },
    )
  }
}

// Runs in the page, so it carries everything it reads.
function readTextElements(): TextRead {
  const notText = new Set([
    'HTML',
    'HEAD',
    'TITLE',
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
  ])
  // An unstyled probe reads the default, removed before the elements are counted.
  const probe = document.createElement('iframe')
  document.documentElement.append(probe)
  const defaultFamily = probe.contentDocument
    ? getComputedStyle(probe.contentDocument.documentElement).fontFamily
    : ''
  probe.remove()

  const found: TextElement[] = []
  let index = 0
  const all = document.querySelectorAll('*')
  for (let domIndex = 0; domIndex < all.length; domIndex += 1) {
    const element = all[domIndex]
    if (!element) continue
    if (element.closest('[data-frameboard]')) continue
    const own = index
    index += 1
    if (notText.has(element.tagName.toUpperCase())) continue
    const hasText = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    )
    if (!hasText) continue
    found.push({
      index: own,
      domIndex,
      fontFamily: getComputedStyle(element).fontFamily,
    })
  }
  return { elements: found, defaultFamily }
}

function loadedFamilies(): string[] {
  return [...document.fonts]
    .filter((face) => face.status === 'loaded')
    .map((face) => face.family.replace(/^["']|["']$/g, ''))
}

/**
 * The platform families the browser rendered each node's text in, by its
 * position in `querySelectorAll('*')`, read through the DevTools protocol.
 */
async function platformFamilies(
  page: Page,
  domIndexes: number[],
): Promise<Map<number, Set<string>>> {
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('DOM.enable')
    await session.send('CSS.enable')
    const { root } = await session.send('DOM.getDocument', { depth: 0 })
    const { nodeIds } = await session.send('DOM.querySelectorAll', {
      nodeId: root.nodeId,
      selector: '*',
    })
    const families = new Map<number, Set<string>>()
    for (const domIndex of domIndexes) {
      const nodeId = nodeIds[domIndex]
      if (nodeId === undefined) continue
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', {
        nodeId,
      })
      families.set(
        domIndex,
        new Set(fonts.map((font) => font.familyName.toLowerCase())),
      )
    }
    return families
  } finally {
    await session.detach()
  }
}
