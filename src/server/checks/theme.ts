import postcss, { type AtRule, type Node, type Rule } from 'postcss'

import type { Finding, FindingLocation } from '@/shared/records/check'
import { TOKENLESS_COLOR } from '@/shared/theme'

import {
  attributeLocation,
  boardPath,
  type FrameSource,
  locate,
} from './frame-source'
import { findingFor, type RuleDoc } from './rule'

export const THEME_RULES: RuleDoc[] = [
  {
    id: 'theme',
    tier: 'selector',
    severity: 'error',
    description:
      'A frame setting literal colors defines the other theme too, through a [data-theme] selector, a .dark or .light class selector, a prefers-color-scheme query, or light-dark(). The grey #808080 reads on either theme and needs no second one',
  },
]

const finding = findingFor(THEME_RULES)

const COLOR_PROPERTIES =
  /^(color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration(-color)?|column-rule(-color)?)$/i

const COLOR_FUNCTION = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i
const HEX_COLOR = /#[0-9a-f]{3,8}\b/i
// The CSS named colors, kept to the ones a frame plausibly writes, since a
// longer list matches words such as `tan` in an unrelated value.
const NAMED_COLOR =
  /\b(white|black|red|green|blue|gray|grey|silver|maroon|purple|fuchsia|lime|olive|yellow|navy|teal|aqua|orange|pink|brown|gold|indigo|violet|crimson|coral|salmon|khaki|beige|ivory|lavender|tomato|turquoise|slategray|slategrey|darkgray|darkgrey|lightgray|lightgrey|whitesmoke|ghostwhite|snow|gainsboro|dimgray|dimgrey)\b/i

/** `theme`, over the frame's own sheets and style attributes, never the token sheets. */
export function checkTheme(source: FrameSource): Finding[] {
  const { firstColor, bothThemes } = readThemeColors(source)
  if (!firstColor || bothThemes) return []
  const { path, location } = firstColor
  return [
    finding('theme', {
      frame: source.ref,
      path,
      message:
        'The frame sets its own colors for one theme alone. Define the other through [data-theme], a .dark or .light class, or prefers-color-scheme, or take the colors from token variables.',
      location,
    }),
  ]
}

export interface ThemeColors {
  /** The first literal color the frame sets, null when it takes every color from tokens. */
  firstColor: { path: string; location: FindingLocation | null } | null
  /** Whether any of its sheets defines a second theme. */
  bothThemes: boolean
}

export function readThemeColors(source: FrameSource): ThemeColors {
  let firstColor: ThemeColors['firstColor'] = null
  let bothThemes = false

  for (const sheet of source.sheets) {
    let root
    try {
      root = postcss.parse(sheet.css)
    } catch {
      continue
    }
    const text = sheet.origin === 'style' ? source.html : sheet.css
    root.walk((node) => {
      if (definesTheme(node)) bothThemes = true
      if (node.type !== 'decl') return
      if (/light-dark\(/i.test(node.value)) bothThemes = true
      if (!firstColor && setsLiteralColor(node.prop, node.value)) {
        const start = sheet.offset + (node.source?.start?.offset ?? 0)
        const end = sheet.offset + (node.source?.end?.offset ?? 0)
        firstColor = {
          path: boardPath(source.root, sheet.path),
          location: locate(text, start, end),
        }
      }
    })
  }

  for (const element of source.elements) {
    const style = element.attribs.style
    if (!style) continue
    let root
    try {
      root = postcss.parse(`x{${style}}`)
    } catch {
      continue
    }
    root.walkDecls((node) => {
      if (/light-dark\(/i.test(node.value)) bothThemes = true
      if (!firstColor && setsLiteralColor(node.prop, node.value)) {
        firstColor = {
          path: boardPath(source.root, source.path),
          location: attributeLocation(element, 'style'),
        }
      }
    })
  }

  return { firstColor, bothThemes }
}

const THEME_SELECTOR = /\[\s*data-theme\b|\.(dark|light)(?![\w-])/i

function definesTheme(node: Node): boolean {
  if (node.type === 'rule') return THEME_SELECTOR.test((node as Rule).selector)
  if (node.type === 'atrule') {
    return /prefers-color-scheme/i.test((node as AtRule).params)
  }
  return false
}

/**
 * Whether a declaration sets a color the frame chose itself. A `var()` with
 * its fallback and a `url()` file name do not count, and neither does the
 * tokenless grey at any alpha, which reads on either theme.
 */
export function setsLiteralColor(property: string, value: string): boolean {
  if (!COLOR_PROPERTIES.test(property)) return false
  if (SHADOW_PROPERTIES.test(property) && isFaintShadow(value)) return false
  return isLiteralColor(value.replace(TOKENLESS_HEX, ' '))
}

const TOKENLESS_HEX = new RegExp(`${TOKENLESS_COLOR}([0-9a-f]{2})?\\b`, 'gi')
const SHADOW_PROPERTIES = /^(box|text)-shadow$/i
const FAINT_ALPHA = 0.2
const RGB_COLOR = /\brgba?\(([^)]*)\)/gi
const HEX_TOKEN = /#([0-9a-f]{4}|[0-9a-f]{8})\b/gi

/**
 * Whether every color a shadow names is black or white at or under 0.2
 * alpha, which reads the same on either theme, so a frame writing one for a
 * single theme is no finding.
 */
function isFaintShadow(value: string): boolean {
  const own = stripFunctions(value, ['var', 'url'])
  const colors: boolean[] = []
  const rest = own
    .replace(RGB_COLOR, (_match, args: string) => {
      colors.push(isFaintRgb(args))
      return ' '
    })
    .replace(HEX_TOKEN, (_match, digits: string) => {
      colors.push(isFaintHex(digits))
      return ' '
    })
  return colors.length > 0 && colors.every(Boolean) && !isLiteralColor(rest)
}

function isFaintRgb(args: string): boolean {
  const parts = args
    .split(/[\s,/]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const [r, g, b, a] = parts
  if (parts.length !== 4 || a === undefined) return false
  const alpha = a.endsWith('%')
    ? Number.parseFloat(a) / 100
    : Number.parseFloat(a)
  return (
    isBlackOrWhite(readChannel(r), readChannel(g), readChannel(b)) &&
    alpha <= FAINT_ALPHA + 1e-9
  )
}

function readChannel(part: string | undefined): number | undefined {
  if (part === undefined) return undefined
  if (part.endsWith('%')) return (Number.parseFloat(part) / 100) * 255
  return Number.parseFloat(part)
}

function isFaintHex(digits: string): boolean {
  const full =
    digits.length === 4
      ? [...digits].map((digit) => digit + digit).join('')
      : digits
  const [r, g, b, a] = [0, 2, 4, 6].map((at) =>
    Number.parseInt(full.slice(at, at + 2), 16),
  )
  return isBlackOrWhite(r, g, b) && (a ?? 255) / 255 <= FAINT_ALPHA + 1e-9
}

function isBlackOrWhite(
  r: number | undefined,
  g: number | undefined,
  b: number | undefined,
): boolean {
  return (
    (r === 0 && g === 0 && b === 0) || (r === 255 && g === 255 && b === 255)
  )
}

/** Whether a value holds a color of its own, outside any `var()` or `url()`. */
export function isLiteralColor(value: string): boolean {
  const own = stripFunctions(value, ['var', 'url'])
  return (
    HEX_COLOR.test(own) || COLOR_FUNCTION.test(own) || NAMED_COLOR.test(own)
  )
}

function stripFunctions(value: string, names: string[]): string {
  let result = value
  for (const name of names) {
    const open = new RegExp(`\\b${name}\\(`, 'i')
    for (let match = open.exec(result); match; match = open.exec(result)) {
      let depth = 0
      let end = match.index + name.length
      for (; end < result.length; end++) {
        if (result[end] === '(') depth += 1
        else if (result[end] === ')' && --depth === 0) break
      }
      result = result.slice(0, match.index) + result.slice(end + 1)
    }
  }
  return result
}
