import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

import fc from 'fast-check'
import {
  defaultTreeAdapter,
  type DefaultTreeAdapterTypes,
  parse,
  serialize,
} from 'parse5'
import { afterAll, describe, expect, it } from 'vitest'

import { applyEdit, type SingleChange } from './apply'
import { swapSpan } from './element-span'
import { changeArbitrary, frameArbitrary } from './frame-arbitrary'

// The oracle below derives what an edit should produce from parse5 and the
// change alone. It never calls the writer's own reparse check, or the run
// would prove the check agrees with itself.

type Element = DefaultTreeAdapterTypes.Element

const SEED = 2026
const RUNS = 2000
// The generated-frames case takes about 0.3 s alone and took 5269 ms once the
// machine ran several test processes, past vitest's 5 s default. 15 s matches
// `SHELL_TEST_TIMEOUT_MS`, the one other loaded budget.
const PROPERTY_TEST_TIMEOUT_MS = 15_000
const FIXTURES = new URL('../../../test/fixtures/frames/', import.meta.url)
const BOM = '\uFEFF'
const SHORTHAND_LONGHANDS: Readonly<Record<string, readonly string[]>> = {
  'border-radius': [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
  ],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
}

const digest = createHash('sha256')
const made = { style: 0, attribute: 0, class: 0, text: 0 }

afterAll(() => {
  const path = process.env.FRAMEBOARD_EDIT_DIGEST
  if (path) writeFileSync(path, `${digest.digest('hex')}\n`)
})

/** Every element in `querySelectorAll('*')` order, template content skipped. */
function elementsOf(node: DefaultTreeAdapterTypes.ParentNode): Element[] {
  return node.childNodes.flatMap((child) =>
    'tagName' in child ? [child, ...elementsOf(child)] : [],
  )
}

/** Parses the way a browser does, its decoder having dropped a leading BOM. */
function browserParse(source: string): DefaultTreeAdapterTypes.Document {
  return parse(source.startsWith(BOM) ? source.slice(1) : source, {
    sourceCodeLocationInfo: true,
  })
}

type Attribute = Element['attrs'][number]

/** Matches the name the file states, which parse5 adjusts in SVG and MathML. */
function isStated(attribute: Attribute, name: string): boolean {
  const full = attribute.prefix
    ? `${attribute.prefix}:${attribute.name}`
    : attribute.name
  return full.toLowerCase() === name.toLowerCase()
}

function attributeIn(element: Element, name: string): Attribute | undefined {
  return element.attrs.find((attribute) => isStated(attribute, name))
}

function attributeOf(element: Element, name: string): string | undefined {
  return attributeIn(element, name)?.value
}

/** The classes an element states, as the browser splits them. */
function classesIn(element: Element): string[] {
  return (attributeOf(element, 'class') ?? '')
    .split(/[\t\n\f\r ]+/)
    .filter((stated) => stated !== '')
}

/** Gives the expected element the attribute as the output parsed it, or removes it. */
function setAttributeOf(
  element: Element,
  name: string,
  written: Attribute | undefined,
): void {
  const existing = attributeIn(element, name)
  if (written === undefined) {
    element.attrs = element.attrs.filter((attribute) => attribute !== existing)
  } else if (existing) existing.value = written.value
  else element.attrs.push({ ...written })
}

function textOf(element: Element): string {
  return element.childNodes
    .map((child) =>
      child.nodeName === '#text' && 'value' in child ? child.value : '',
    )
    .join('')
}

/**
 * A decoded style read as property to value, the later declaration winning.
 * Comments read as nothing, and a backslash escapes the character after it.
 */
function decodeStyle(style: string | undefined): Record<string, string> {
  const declared: Record<string, string> = {}
  const segments: string[] = []
  let quote: string | undefined
  let depth = 0
  let text = ''
  let start = 0
  const source = style ?? ''
  for (let at = 0; at < source.length; at += 1) {
    if (!quote && source.startsWith('/*', at)) {
      const close = source.indexOf('*/', at + 2)
      at = close === -1 ? source.length : close + 1
      continue
    }
    const char = source[at] ?? ''
    if (char === '\\') {
      text += source.slice(at, at + 2)
      at += 1
      continue
    }
    text += char
    if (quote) {
      if (char === quote) quote = undefined
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    else if (char === ';' && depth === 0) {
      segments.push(text.slice(start, -1))
      start = text.length
    }
  }
  segments.push(text.slice(start))
  for (const segment of segments) {
    const colon = segment.indexOf(':')
    if (colon > 0) {
      declared[segment.slice(0, colon).trim().toLowerCase()] = segment
        .slice(colon + 1)
        .trim()
    }
  }
  return declared
}

function sorted(declared: Record<string, string>): string {
  return JSON.stringify(Object.entries(declared).sort())
}

const PADDING_SIDES = ['top', 'right', 'bottom', 'left'] as const

/** The four sides a style's padding sets, read in declaration order. */
function paddingOf(declared: Record<string, string>): string[] {
  const sides = ['', '', '', '']
  for (const [property, value] of Object.entries(declared)) {
    if (property === 'padding') {
      const [top = '', right = top, bottom = top, left = right] =
        value.split(/\s+/)
      sides.splice(0, 4, top, right, bottom, left)
    }
    const side = PADDING_SIDES.findIndex(
      (each) => property === `padding-${each}`,
    )
    if (side >= 0) sides[side] = value
  }
  return sides
}

/**
 * Whether `written` is `wanted` with its padding folded into one shorthand
 * setting the same four sides, which a padding side edit may write.
 */
function foldsPadding(
  wanted: Record<string, string>,
  written: Record<string, string>,
): boolean {
  const isPadding = (property: string) =>
    property === 'padding' ||
    PADDING_SIDES.some((side) => property === `padding-${side}`)
  const others = (declared: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(declared).filter(([property]) => !isPadding(property)),
    )
  return (
    Object.keys(written).filter(isPadding).join() === 'padding' &&
    sorted(others(written)) === sorted(others(wanted)) &&
    paddingOf(written).join() === paddingOf(wanted).join()
  )
}

/**
 * The UTF-16 span an edit may touch: the text between the tags, the edited
 * attribute with the whitespace ahead of it, or the gap after the last
 * attribute where an absent one goes in.
 */
function windowOf(
  source: string,
  element: Element,
  change: SingleChange,
): [number, number] {
  const location = element.sourceCodeLocation
  if (!location?.startTag) throw new Error(`<${element.tagName}> is not stated`)
  if (change.kind === 'text') {
    if (!location.endTag) throw new Error(`<${element.tagName}> has no end tag`)
    return [location.startTag.endOffset, location.endTag.startOffset]
  }
  const name =
    change.kind === 'attribute' ? change.name.toLowerCase() : change.kind
  const span = location.attrs?.[name]
  if (span) {
    // Widened over whitespace, since a byte diff cannot tell which side was removed.
    let start = span.startOffset
    while (/\s/.test(source[start - 1] ?? '')) start -= 1
    let end = span.endOffset
    while (/\s/.test(source[end] ?? '')) end += 1
    return [start, end]
  }
  const ends = Object.values(location.attrs ?? {}).map((attr) => attr.endOffset)
  const afterName = location.startTag.startOffset + 1 + element.tagName.length
  return [Math.max(afterName, ...ends), location.startTag.endOffset]
}

/**
 * Whether `after` is `before` with only the bytes from `from` to `to`
 * replaced. A minimal diff cannot stand in for this, since removing
 * `\thidden` before `\thref` reads as a change starting at the `h` they share.
 */
function keepsOutside(
  before: Buffer,
  after: Buffer,
  from: number,
  to: number,
): boolean {
  const tail = before.length - to
  return (
    after.length >= from + tail &&
    after.subarray(0, from).equals(before.subarray(0, from)) &&
    after.subarray(after.length - tail).equals(before.subarray(to))
  )
}

/**
 * Applies one edit and checks the four properties unless the writer refused:
 * window, undo, tree, and kept declarations.
 */
function checkEdit(source: string, index: number, change: SingleChange): void {
  const result = applyEdit(source, { index }, change)
  digest.update(`${JSON.stringify(result)}\n`)
  if (!result.ok) return
  made[change.kind] += 1
  const output = result.html
  const holds = (condition: boolean, what: string): void => {
    if (!condition) {
      throw new Error(
        `${what}: ${JSON.stringify(change)} at ${index} in ${JSON.stringify(source)}`,
      )
    }
  }

  const bom = source.startsWith(BOM) ? 1 : 0
  const original = browserParse(source)
  const target = elementsOf(original)[index]
  if (!target) throw new Error(`no element at ${index}`)
  const [from = 0, to = 0] = windowOf(source.slice(bom), target, change).map(
    (offset) => Buffer.byteLength(source.slice(0, offset + bom)),
  )
  const sourceBytes = Buffer.from(source)
  const outputBytes = Buffer.from(output)
  holds(
    keepsOutside(sourceBytes, outputBytes, from, to),
    `bytes changed outside ${from}-${to}`,
  )

  holds(
    swapSpan(output, result.span, 'after')?.html === source,
    'swapping the span back did not reproduce the source',
  )

  const reparsed = browserParse(output)
  const elements = elementsOf(reparsed)
  holds(
    elements.length === elementsOf(original).length,
    'the element count moved',
  )
  const written = elements[index]
  if (!written || written.tagName !== target.tagName) {
    return holds(false, 'the target moved')
  }

  if (change.kind === 'text') {
    holds(textOf(written) === change.value, 'the text is not the value')
    target.childNodes = []
    if (change.value !== '') defaultTreeAdapter.insertText(target, change.value)
  } else if (change.kind === 'attribute') {
    if ('remove' in change) {
      holds(
        attributeIn(written, change.name) === undefined,
        'the dropped attribute is still stated',
      )
    } else {
      holds(
        attributeOf(written, change.name) === change.value,
        'the attribute is not the value',
      )
    }
    setAttributeOf(target, change.name, attributeIn(written, change.name))
  } else if (change.kind === 'class') {
    const others = (element: Element) =>
      classesIn(element).filter((stated) => stated !== change.name)
    holds(
      classesIn(written).includes(change.name) === change.on,
      'the class is not turned',
    )
    holds(
      others(written).join(' ') === others(target).join(' '),
      'another class changed',
    )
    setAttributeOf(target, 'class', attributeIn(written, 'class'))
  } else {
    const wanted = decodeStyle(attributeOf(target, 'style'))
    for (const longhand of SHORTHAND_LONGHANDS[change.property] ?? []) {
      delete wanted[longhand]
    }
    if (change.value.trim() === '') delete wanted[change.property]
    else wanted[change.property] = change.value.trim()
    const declared = decodeStyle(attributeOf(written, 'style'))
    holds(
      sorted(declared) === sorted(wanted) || foldsPadding(wanted, declared),
      'the declarations are not the original with the one change',
    )
    setAttributeOf(target, 'style', attributeIn(written, 'style'))
  }
  holds(
    serialize(reparsed) === serialize(original),
    'the tree changed outside the target',
  )
}

const fixtures = readdirSync(FIXTURES)
  .filter((file) => file.endsWith('.html'))
  .sort()

const FIXTURE_CHANGES: readonly SingleChange[] = [
  { kind: 'style', property: 'color', value: 'blue' },
  { kind: 'style', property: 'color', value: '' },
  { kind: 'style', property: 'font-family', value: "'Geist', serif" },
  { kind: 'style', property: 'padding-top', value: '48px' },
  { kind: 'attribute', name: 'title', value: 'a "q" & b' },
  { kind: 'class', name: 'kit-primary', on: true },
  { kind: 'class', name: 'kit-primary', on: false },
  { kind: 'text', value: 'Ship <it> & go' },
]

describe('applyEdit', () => {
  it.each(fixtures)(
    'should change only the edited span on every element of %s',
    (file) => {
      const source = readFileSync(new URL(file, FIXTURES), 'utf8')
      const count = elementsOf(browserParse(source)).length

      for (let index = 0; index < count; index += 1) {
        for (const change of FIXTURE_CHANGES) checkEdit(source, index, change)
      }

      expect(count).toBeGreaterThan(0)
    },
  )

  it(
    `should change only the edited span across ${RUNS} generated frames`,
    () => {
      const before = { ...made }

      fc.assert(
        fc.property(
          frameArbitrary,
          fc.nat(),
          changeArbitrary,
          (source, pick, change) => {
            const count = elementsOf(browserParse(source)).length
            checkEdit(source, pick % count, change)
          },
        ),
        { numRuns: RUNS, seed: SEED, endOnFailure: true },
      )

      // A writer refusing everything would pass the checks above vacuously.
      expect(made.style - before.style).toBeGreaterThan(RUNS / 10)
      expect(made.attribute - before.attribute).toBeGreaterThan(RUNS / 10)
      expect(made.class - before.class).toBeGreaterThan(RUNS / 10)
      expect(made.text - before.text).toBeGreaterThan(RUNS / 40)
    },
    PROPERTY_TEST_TIMEOUT_MS,
  )
})
