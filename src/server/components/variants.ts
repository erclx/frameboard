import { type DefaultTreeAdapterMap, parse } from 'parse5'

import { escapeAttribute } from '@/server/edit/attribute'
import { isPartName } from '@/shared/components'
import type { VariantProperty } from '@/shared/records/components'

type Node = DefaultTreeAdapterMap['node']
type Element = DefaultTreeAdapterMap['element']

/**
 * A `:host([name="value"])` selector, its value quoted either way or bare,
 * with an optional case flag, the one form a copy's attribute switches.
 */
const HOST_VARIANT =
  /:host\(\s*\[\s*([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s"']+))\s*(?:[iIsS]\s*)?\]\s*\)/g

/** The most copies the main surface lays out, so a main with many values stays one row. */
export const VARIANT_COPIES_MAX = 12

/**
 * Each variant property a main's head styles reach, by name, with its values
 * in the order the sheets first name them. An attribute named with no value
 * styles a state rather than a variant, so it is left out.
 */
export function mainVariants(html: string): VariantProperty[] {
  const found = new Map<string, string[]>()
  for (const css of styleTexts(html)) {
    for (const match of css.matchAll(HOST_VARIANT)) {
      const [, name = '', double, single, bare] = match
      const value = double ?? single ?? bare ?? ''
      const values = found.get(name) ?? []
      if (!values.includes(value)) values.push(value)
      found.set(name, values)
    }
  }
  return [...found]
    .map(([name, values]) => ({ name, values }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The slots a main's body holds, the default slot as `''` first where it has
 * one, then each named slot once in document order.
 */
export function mainSlots(html: string): string[] {
  const named: string[] = []
  let unnamed = false
  walk(parse(html), (element) => {
    if (element.tagName !== 'slot') return
    const name = element.attrs.find((attr) => attr.name === 'name')?.value
    if (name === undefined || name === '') unnamed = true
    else if (!named.includes(name)) named.push(name)
  })
  return unnamed ? ['', ...named] : named
}

/** Each part a main exposes to a `::part()` rule, once in document order. */
export function mainParts(html: string): string[] {
  const parts = new Set<string>()
  walk(parse(html), (element) => {
    const stated = element.attrs.find((attr) => attr.name === 'part')?.value
    for (const name of stated?.split(/\s+/) ?? []) {
      if (isPartName(name)) parts.add(name)
    }
  })
  return [...parts]
}

/** One copy the main surface lays out, with the values it was given. */
export interface VariantCopy {
  label: string
  markup: string
}

/**
 * A copy of `name` for each combination of its variant values, first
 * property outermost, up to `VARIANT_COPIES_MAX`, each empty so it draws
 * its slots' own text. A main with no variants lays out one bare copy.
 */
export function variantCopies(
  name: string,
  variants: readonly VariantProperty[],
): VariantCopy[] {
  let combinations: { name: string; value: string }[][] = [[]]
  for (const property of variants) {
    combinations = combinations.flatMap((held) =>
      property.values.map((value) => [...held, { name: property.name, value }]),
    )
    if (combinations.length >= VARIANT_COPIES_MAX) break
  }
  return combinations.slice(0, VARIANT_COPIES_MAX).map((set) => ({
    label: set.length === 0 ? name : set.map(({ value }) => value).join(' · '),
    markup: `<${name}${set
      .map((attr) => ` ${attr.name}="${escapeAttribute(attr.value)}"`)
      .join('')}></${name}>`,
  }))
}

/** The query that serves a main as its surface rather than as its raw file. */
export const MAIN_SURFACE_QUERY = 'main'

/**
 * A page laying out a live copy of `name` for each combination of the
 * variants its main file `html` reads, each under its values, which the
 * frame route serves with a frame's head so every copy draws from the main.
 */
export function mainSurface(name: string, html: string): string {
  const figures = variantCopies(name, mainVariants(html)).map(
    ({ label, markup }) =>
      `<figure><figcaption>${escapeText(label)}</figcaption>${markup}</figure>`,
  )
  // canon-allow-embedded: the surface is built around a main's copies, never read as a fixed page
  return [
    '<!doctype html>',
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${escapeText(name)}</title><style>`,
    'body { margin: 0; padding: 32px; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 40px 48px; font: 11px/1.4 system-ui, sans-serif; }',
    'figure { margin: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }',
    'figcaption { opacity: 0.6; white-space: nowrap; }',
    '</style></head>',
    `<body>\n${figures.join('\n')}\n</body>`,
    '</html>',
    '',
  ].join('\n')
}

function escapeText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function styleTexts(html: string): string[] {
  const texts: string[] = []
  walk(parse(html), (element) => {
    if (element.tagName !== 'style') return
    texts.push(
      element.childNodes
        .map((node) => ('value' in node ? node.value : ''))
        .join(''),
    )
  })
  return texts
}

function walk(node: Node, visit: (element: Element) => void): void {
  if ('tagName' in node) visit(node)
  if ('childNodes' in node) {
    for (const child of node.childNodes) walk(child, visit)
  }
}
