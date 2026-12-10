import { html as htmlSpec } from 'parse5'
import postcss, { type Declaration, type Root, type Rule } from 'postcss'

import { isComponentName, isPartName } from '@/shared/components'

import { type Element, type FrameTree, parseFrame } from './address'
import {
  applyEdit,
  checkDeclaration,
  type EditRefused,
  refuse,
  resolve,
  type StyleDeclaration,
} from './apply'
import { appendToHead } from './insert'

/** What a hand edit asks of one part of a copy: one declaration, blank to drop it, or every one gone. */
export type PartChange =
  | ({ readonly kind: 'style' } & StyleDeclaration)
  | { readonly kind: 'clear' }

export type PartRuleWritten =
  | {
      readonly ok: true
      readonly html: string
      /** The copy's index as written, one on where a `<style>` went in ahead of it. */
      readonly index: number
      /** The index of the `<style>` the write added, or null where the frame held one. */
      readonly added: number | null
    }
  | EditRefused

/**
 * Sets or drops a declaration in a copy's own `#<id>::part(<part>)` rule in
 * the frame's `<style>`, keeping every other byte. Setting one gives a copy
 * with no id one, and dropping the last drops the rule.
 */
export function writePartRule(
  source: string,
  index: number,
  part: string,
  change: PartChange,
): PartRuleWritten {
  if (!isPartName(part)) {
    return refuse('invalid-edit', `${part} is not a part name`)
  }
  const tree = parseFrame(source)
  const copy = resolve(tree, index)
  if ('ok' in copy) return copy
  if (!isComponentName(copy.tagName)) {
    return refuse('invalid-address', `<${copy.tagName}> is no component copy`)
  }
  const id = idOf(copy)
  if (change.kind === 'clear' || change.value.trim() === '') {
    if (id === undefined) return { ok: true, html: source, index, added: null }
    const property =
      change.kind === 'clear' ? null : change.property.toLowerCase()
    return dropped(source, index, { id, part }, property)
  }
  const property = change.property.toLowerCase()
  const declaration = declarationOf({ property, value: change.value.trim() })
  if (!declaration) {
    return refuse('invalid-edit', `${property} takes one value`)
  }

  const key = { id: id ?? freeId(source, tree, copy.tagName), part }
  let html = source
  if (id === undefined) {
    const named = applyEdit(
      html,
      { index },
      { kind: 'attribute', name: 'id', value: key.id },
    )
    if (!named.ok) return named
    html = named.html
  }
  let added: number | null = null
  if (ownSheets(html).length === 0) {
    const appended = appendToHead(html, '<style></style>', 'a <style>')
    if (!appended.ok) return appended
    html = appended.html
    added = appended.index
  }
  const sheets = ownSheets(html)
  const roots = sheets.map(({ css }) => parseSheet(css))
  if (roots.includes(null)) return unparsed()
  const held = roots.findLastIndex(
    (root) => root !== null && rulesFor(root, key).length > 0,
  )
  // Where no sheet holds the rule, `held` is -1, which reads the last sheet.
  const sheet = sheets.at(held)
  const root = roots.at(held)
  if (!sheet || !root) return unparsed()
  setIn(root, key, declaration, spacingAt(html, sheet))
  return {
    ok: true,
    html: withSheet(html, sheet, root.toString()),
    index: added !== null && index >= added ? index + 1 : index,
    added,
  }
}

/** What a copy's own part rules set, each part's declarations by property, the last of each winning. */
export function partStyles(
  source: string,
  index: number,
): Map<string, Record<string, string>> {
  const copy = parseFrame(source).elements[index]
  const id = copy && idOf(copy)
  const styles = new Map<string, Record<string, string>>()
  if (id === undefined) return styles
  const opening = `#${cssIdentifier(id)}::part(`
  for (const { css } of ownSheets(source)) {
    for (const rule of topRules(parseSheet(css))) {
      const selector = rule.selector.replace(/\s*([()])\s*/g, '$1')
      if (!selector.startsWith(opening) || !selector.endsWith(')')) continue
      const part = selector.slice(opening.length, -1)
      if (!isPartName(part)) continue
      const held = styles.get(part) ?? {}
      styles.set(part, held)
      for (const { prop, value, important } of declarationsIn(rule)) {
        held[prop.toLowerCase()] = important ? `${value} !important` : value
      }
    }
  }
  return styles
}

interface PartKey {
  readonly id: string
  readonly part: string
}

/** The frame with the part's declaration of `property`, or every one on null, out of every rule of it. */
function dropped(
  source: string,
  index: number,
  key: PartKey,
  property: string | null,
): PartRuleWritten {
  let html = source
  // From the last sheet back, so each write leaves the offsets before it as parsed.
  for (const sheet of ownSheets(source).toReversed()) {
    const root = parseSheet(sheet.css)
    if (!root) return unparsed()
    for (const rule of rulesFor(root, key)) {
      for (const declaration of declarationsIn(rule)) {
        if (property === null || declaration.prop.toLowerCase() === property) {
          declaration.remove()
        }
      }
      if (property === null || rule.nodes.length === 0) rule.remove()
    }
    html = withSheet(html, sheet, root.toString())
  }
  return { ok: true, html, index, added: null }
}

/**
 * Sets the declaration last in the copy's last rule of the part, where nothing
 * in the rule overrides it, adding the rule where there is none.
 */
function setIn(
  root: Root,
  key: PartKey,
  declaration: Declaration,
  { eol, indent }: Spacing,
): void {
  let rule = rulesFor(root, key).at(-1)
  if (!rule) {
    const inner = /\n([ \t]*)$/.exec(root.last?.raws.before ?? '')?.[1]
    const at = `${eol}${inner ?? indent}`
    rule = postcss.rule({
      selector: selectorOf(key),
      raws: { before: at, between: ' ', after: at, semicolon: true },
    })
    declaration.raws.before = `${at}  `
    root.append(rule)
    // Read back off the rule, since an append rewrites the spacing it was given.
    rule.raws.before = at
    if (!root.raws.after?.includes('\n')) root.raws.after = `${eol}${indent}`
  }
  const last = declarationsIn(rule).at(-1)
  if (last && last === rule.last && last.prop === declaration.prop) {
    if (
      last.value === declaration.value &&
      Boolean(last.important) === Boolean(declaration.important)
    ) {
      return
    }
    declaration.raws.before = last.raws.before
    last.replaceWith(declaration)
    return
  }
  if (last) declaration.raws.before = last.raws.before
  for (const held of declarationsIn(rule)) {
    if (held.prop.toLowerCase() === declaration.prop) held.remove()
  }
  const { before } = declaration.raws
  rule.append(declaration)
  declaration.raws.before = before
}

/**
 * The declaration as CSS reads it, or undefined for a value that would run
 * past its own end, which parsing it alone shows before the sheet is touched.
 */
function declarationOf(styled: StyleDeclaration): Declaration | undefined {
  if (checkDeclaration(styled)) return undefined
  const text = `${styled.property}: ${styled.value}`
  const rule = parseSheet(`x{${text};}`)?.first
  if (rule?.type !== 'rule' || rule.nodes.length !== 1) return undefined
  const [declaration] = declarationsIn(rule)
  return declaration?.toString() === text ? declaration : undefined
}

/** A `<style>` of the frame's own that always applies, with where its text sits in the file. */
interface OwnSheet {
  readonly css: string
  readonly start: number
  readonly end: number
  /** Where its start tag opens, whose line sets the indent. */
  readonly open: number
}

function ownSheets(source: string): OwnSheet[] {
  return parseFrame(source).elements.flatMap((element) => {
    const at = element.sourceCodeLocation
    if (!isOwnSheet(element) || !at?.startTag || !at.endTag) return []
    const start = at.startTag.endOffset
    const end = at.endTag.startOffset
    return [{ css: source.slice(start, end), start, end, open: at.startOffset }]
  })
}

function isOwnSheet(element: Element): boolean {
  if (
    element.tagName !== 'style' ||
    element.namespaceURI !== htmlSpec.NS.HTML
  ) {
    return false
  }
  const stated = (name: string) =>
    element.attrs
      .find((attr) => attr.name === name)
      ?.value.trim()
      .toLowerCase()
  const type = stated('type') ?? ''
  const media = stated('media') ?? ''
  return (
    (type === '' || type === 'text/css') && (media === '' || media === 'all')
  )
}

function withSheet(source: string, sheet: OwnSheet, css: string): string {
  return source.slice(0, sheet.start) + css + source.slice(sheet.end)
}

interface Spacing {
  readonly eol: string
  /** The indent of the line the sheet's `<style>` opens. */
  readonly indent: string
}

function spacingAt(source: string, sheet: OwnSheet): Spacing {
  return {
    eol: source.includes('\r\n') ? '\r\n' : '\n',
    indent: /(?:^|\n)([ \t]*)$/.exec(source.slice(0, sheet.open))?.[1] ?? '',
  }
}

function parseSheet(css: string): Root | null {
  try {
    return postcss.parse(css)
  } catch {
    return null
  }
}

function unparsed(): EditRefused {
  return refuse(
    'verify-failed',
    "the frame's <style> does not parse, so nothing was written",
  )
}

function topRules(root: Root | null): Rule[] {
  return (root?.nodes ?? []).filter((node) => node.type === 'rule')
}

function rulesFor(root: Root, key: PartKey): Rule[] {
  const selector = selectorOf(key)
  return topRules(root).filter(
    (rule) => rule.selector.replace(/\s*([()])\s*/g, '$1') === selector,
  )
}

function declarationsIn(rule: Rule): Declaration[] {
  return rule.nodes.filter((node) => node.type === 'decl')
}

function selectorOf({ id, part }: PartKey): string {
  return `#${cssIdentifier(id)}::part(${part})`
}

function idOf(element: Element): string | undefined {
  return element.attrs.find((attr) => attr.name === 'id')?.value || undefined
}

/** The first `<tag>-<n>` no element holds as its id and no rule or link in the file still names. */
function freeId(source: string, tree: FrameTree, tag: string): string {
  const taken = new Set(tree.elements.map(idOf))
  const named = new Set(source.match(/#[\w-]+/g))
  let n = 1
  while (taken.has(`${tag}-${n}`) || named.has(`#${tag}-${n}`)) n += 1
  return `${tag}-${n}`
}

/** `text` as a CSS identifier, escaped as `CSS.escape` does in a page. */
function cssIdentifier(text: string): string {
  const codePoint = (char: string) => `\\${char.codePointAt(0)?.toString(16)} `
  return [...text]
    .map((char, at) => {
      if (char < ' ' || char === '\x7f') return codePoint(char)
      const leads = at === 0 || (at === 1 && text.startsWith('-'))
      if (leads && /\d/.test(char)) return codePoint(char)
      if (text === '-') return '\\-'
      return /[\w-]/.test(char) || char >= '\u0080' ? char : `\\${char}`
    })
    .join('')
}
