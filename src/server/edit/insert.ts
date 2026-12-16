import {
  type DefaultTreeAdapterTypes,
  html,
  parseFragment,
  serialize,
  serializeOuter,
} from 'parse5'

import type { PlaceableKind } from '@/shared/asset-kinds'
import { isComponentName } from '@/shared/components'
import { LOCKED_ATTRIBUTE } from '@/shared/element-marks'
import { VIEWER_FILE, VIEWER_TAG } from '@/shared/model-viewer'
import type { Centered } from '@/shared/records/edit'
import type { TokenRow } from '@/shared/records/tokens'
import type { ShapePaint } from '@/shared/shape-paint'
import { STARTER_FONTS } from '@/shared/starter-tokens'

import { type Element, type FrameTree, hasTag, parseFrame } from './address'
import { applyEdit, type EditRefused, refuse } from './apply'
import { rawAttribute } from './attribute'
import { type ElementSpan, spanText } from './element-span'
import { statedName } from './elements'
import type { Placed } from './place'
import { declaredValues } from './style'

/** What a placement tool writes, as `POST /api/frames/insert` names it. */
export type InsertKind =
  /** `size` is the `font-size` it states, one `TEXT_SIZE` matches, left out to take its frame's own. */
  | { readonly kind: 'text'; readonly size?: string }
  | ({ readonly kind: 'rectangle' } & ShapeSize)
  | ({ readonly kind: 'ellipse' } & ShapeSize)
  /** `vertical` draws the line down the left, as a divider in a row does. */
  | { readonly kind: 'divider'; readonly vertical: boolean }
  | ({ readonly kind: 'asset' } & PlacedAsset)
  /** A copy of the project's main of `name`, empty so it draws its slots' own text. */
  | { readonly kind: 'component'; readonly name: string }

/**
 * A file under the project's `assets/`, shown under the tag its kind takes,
 * at a size in CSS pixels. An `<audio>` takes the width alone, so the
 * browser's player sets its own height.
 */
export interface PlacedAsset {
  /** Relative to the project's `assets/`, with `/` between segments. */
  readonly path: string
  readonly tag: 'img' | 'video' | 'audio' | typeof VIEWER_TAG
  readonly width: number
  readonly height: number
}

/** The tag a frame shows an asset of `kind` through. */
export function assetTag(kind: PlaceableKind): PlacedAsset['tag'] {
  if (kind === 'video' || kind === 'audio') return kind
  return kind === 'model' ? VIEWER_TAG : 'img'
}

/** A shape's size in CSS pixels as a drag drew it, each side 100 when left out. */
export interface ShapeSize {
  readonly width?: number
  readonly height?: number
}

/** The gap a new element goes into, as `querySelectorAll('*')` indices. */
export interface Placement {
  readonly parent: number
  /** The child element it goes before, or null for the parent's end. */
  readonly before: number | null
}

/** A stated element as an anchor reads it, by tag name and start tag bytes. */
export interface Anchor {
  readonly tagName: string
  /** The start tag's bytes, empty for an implied element. */
  readonly tag: string
}

/**
 * The element an insert wrote, which an undo takes out by its bytes and a
 * redo puts back under its parent, before the sibling it went before.
 */
export interface InsertedSpan {
  /** The whole element's bytes. */
  readonly markup: string
  /** Its index while it stands. */
  readonly index: number
  /** How many elements the frame holds while it stands, which keeps `index` trusted while unchanged. */
  readonly count: number
  /** The gap it goes into, in the frame without it. */
  readonly placement: Placement
  readonly parent: Anchor
  /** The start tag of the sibling it goes before, or null at the parent's end. */
  readonly next: string | null
  /** The bytes between its end and that gap, empty for a placed element. */
  readonly lead: string
}

export type Inserted =
  | {
      readonly ok: true
      readonly html: string
      readonly index: number
      readonly span: InsertedSpan
    }
  | EditRefused

const SHAPE_SIZE = 100
const TEXT_FONT_TOKEN = '--font-text'

/** A font size a new Text may state, a length or a token. */
export const TEXT_SIZE =
  /^(?:\d+(?:\.\d+)?(?:px|pt|rem|em|vw|vh|cqw)|var\(--[\w-]+\))$/

const PAINT_VALUE = /^(?:var\(--[\w-]+\)|#[0-9a-f]{6})$/i

/** Elements no new element can sit inside, by what the parser does with one there. */
const CLOSED = new Set([
  // No children at all.
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
  // Raw text, or a document of its own.
  'script',
  'style',
  'template',
  'textarea',
  'title',
  'noscript',
  'iframe',
  // A viewer draws its model over anything placed inside it.
  VIEWER_TAG,
  // Outside the page's flow.
  'html',
  'head',
])

/**
 * The family placed text sets, being the project's text font token, else
 * Geist, so a frame with no font of its own still passes `default-font`.
 */
export function textFont(tokens: readonly TokenRow[]): string {
  return tokens.some((row) => row.name === TEXT_FONT_TOKEN)
    ? `var(${TEXT_FONT_TOKEN})`
    : STARTER_FONTS.geist.stack
}

/** The wrappers a copy is never made of, since the document needs one each. */
const DOCUMENT_ROOTS = new Set(['html', 'head', 'body'])

/**
 * An element's own bytes with everything it holds, which an Alt drag lands a
 * copy of, refused for a part of a component copy, which stays closed to hand
 * edits, while a whole copy may be copied.
 */
export function copyMarkup(
  source: string,
  index: number,
): { readonly ok: true; readonly markup: string } | EditRefused {
  const element = Number.isInteger(index)
    ? parseFrame(source).elements[index]
    : undefined
  if (
    !element?.sourceCodeLocation?.startTag ||
    DOCUMENT_ROOTS.has(element.tagName)
  ) {
    return refuse(
      'invalid-address',
      `the frame holds no element ${index} a copy can be made of`,
    )
  }
  for (
    let parent = element.parentNode;
    parent && hasTag(parent);
    parent = parent.parentNode
  ) {
    if (isComponentName(parent.tagName)) {
      return refuse(
        'invalid-container',
        'a component copy stays closed to hand edits, so nothing was written',
      )
    }
  }
  return { ok: true, markup: spanText(source, element, 'element') }
}

/**
 * An element's own bytes as `copyMarkup` reads them, refused for a locked
 * element too, which no drag carries or copies.
 */
export function unlockedMarkup(
  source: string,
  index: number,
): ReturnType<typeof copyMarkup> {
  const element = parseFrame(source).elements[index]
  return element?.attrs.some(({ name }) => name === LOCKED_ATTRIBUTE)
    ? refuse(
        'invalid-container',
        'the element is locked, so nothing was written',
      )
    : copyMarkup(source, index)
}

/**
 * The named elements no other named one holds, in document order, since an
 * inner one goes wherever its outer one does.
 */
export function outermost(
  source: string,
  indexes: readonly number[],
): number[] {
  const { elements } = parseFrame(source)
  const named = new Set<unknown>(indexes.map((index) => elements[index]))
  return [...new Set(indexes)]
    .filter((index) => {
      let node: unknown = elements[index]?.parentNode
      while (node && typeof node === 'object') {
        if (named.has(node)) return false
        node = 'parentNode' in node ? node.parentNode : null
      }
      return true
    })
    .toSorted((a, b) => a - b)
}

/** Every byte an insert of `element` writes, with its `data-name` and size. */
export function elementMarkup(
  element: InsertKind,
  paint: ShapePaint,
  font: string,
): string {
  const { fill, line } = paint
  if (!PAINT_VALUE.test(fill) || !PAINT_VALUE.test(line)) {
    throw new Error(`Unexpected shape paint ${fill} ${line}`)
  }
  const size = ({ width = SHAPE_SIZE, height = SHAPE_SIZE }: ShapeSize) => {
    if (!Number.isInteger(width) || !Number.isInteger(height)) {
      throw new Error(`Unexpected shape size ${width} ${height}`)
    }
    return `width: ${width}px; height: ${height}px`
  }
  const box = (shape: ShapeSize) => `${size(shape)}; background: ${fill}`
  switch (element.kind) {
    case 'text': {
      const { size: type } = element
      if (type !== undefined && !TEXT_SIZE.test(type)) {
        throw new Error(`Unexpected text size ${type}`)
      }
      const sized = type === undefined ? '' : `font-size: ${type}; `
      return `<p data-name="Text" style="font-family: ${font}; ${sized}width: fit-content"></p>`
    }
    case 'rectangle':
      return `<div data-name="Rectangle" style="${box(element)}"></div>`
    case 'ellipse':
      return `<div data-name="Ellipse" style="${box(element)}; border-radius: 50%"></div>`
    case 'divider': {
      const side = element.vertical ? 'border-left' : 'border-top'
      return `<hr data-name="Divider" style="align-self: stretch; margin: 0; border: 0; ${side}: 1px solid ${line}">`
    }
    case 'asset': {
      const name = attribute(element.path.split('/').at(-1) ?? element.path)
      const src = assetLink(element.path)
      if (element.tag === 'audio') {
        if (!Number.isInteger(element.width)) {
          throw new Error(`Unexpected audio width ${element.width}`)
        }
        return `<audio data-name="${name}" src="${src}" controls style="width: ${element.width}px"></audio>`
      }
      // Every staging control is an attribute a hand edit adds, so none is written here.
      if (element.tag === VIEWER_TAG) {
        return `<model-viewer data-name="${name}" src="${src}" alt="" style="${size(element)}"></model-viewer>`
      }
      // A crop rather than a squash once a corner drag changes the ratio.
      const style = `${size(element)}; object-fit: cover`
      return element.tag === 'video'
        ? `<video data-name="${name}" src="${src}" controls autoplay muted loop playsinline style="${style}"></video>`
        : `<img data-name="${name}" src="${src}" alt="" style="${style}">`
    }
    case 'component':
      if (!isComponentName(element.name)) {
        throw new Error(`Unexpected component name ${element.name}`)
      }
      return `<${element.name}></${element.name}>`
  }
}

/**
 * The path a frame at `<project>/<page>/<frame>.html` links a project asset
 * by, each segment encoded, as the Assets tab's `linkPath` copies it.
 */
function assetLink(path: string): string {
  return `../assets/${path.split('/').map(encodeURIComponent).join('/')}`
}

/** `text` as a double-quoted attribute value holds it. */
function attribute(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
}

/** The tag a frame loads the viewer by, from its project's `assets/`. */
export const VIEWER_SCRIPT = `<script type="module" src="${assetLink(VIEWER_FILE)}"></script>`

export type ViewerScript =
  | {
      readonly ok: true
      readonly html: string
      /** The script's index as written, or null for a frame that already loads a viewer. */
      readonly index: number | null
    }
  | EditRefused

/**
 * Writes the viewer's script at the end of the frame's head unless a script
 * there already loads one, an agent's own copy included.
 */
export function ensureViewerScript(source: string): ViewerScript {
  const before = parseFrame(source)
  if (before.elements.some(loadsViewer)) {
    return { ok: true, html: source, index: null }
  }
  return appendToHead(source, VIEWER_SCRIPT, "the viewer's script")
}

export type HeadAppended =
  | { readonly ok: true; readonly html: string; readonly index: number }
  | EditRefused

/**
 * Writes one element at the end of the frame's head, answering its index as
 * written. A frame stating no head takes it ahead of its content, where the
 * browser builds the head. `what` names the element in a refusal.
 */
export function appendToHead(
  source: string,
  markup: string,
  what: string,
): HeadAppended {
  const before = parseFrame(source)
  const { offset, lead } = headEnd(source, before)
  const written = source.slice(0, offset) + lead + markup + source.slice(offset)

  const after = parseFrame(written)
  const index = after.elements.findIndex(
    (element) =>
      element.sourceCodeLocation?.startOffset === offset + lead.length,
  )
  const added = after.elements[index]
  const parent = added?.parentNode
  if (
    !added ||
    !parent ||
    !hasTag(parent) ||
    parent.tagName !== 'head' ||
    after.elements.length !== before.elements.length + 1 ||
    !addsOnly(before, after, added, lead)
  ) {
    return refuse(
      'verify-failed',
      `${what} would change more than the frame's head, so nothing was written`,
    )
  }
  return { ok: true, html: written, index }
}

/** Whether an element is a script loading a model viewer build, by its file name. */
function loadsViewer(element: Element): boolean {
  if (element.tagName !== 'script') return false
  const src = element.attrs.find((attr) => attr.name === 'src')?.value ?? ''
  const file = src.split(/[?#]/)[0]?.split('/').at(-1) ?? ''
  return file.includes(VIEWER_TAG)
}

/**
 * Where a head's last child ends, with the line break and indent that child
 * sits on, so the element lands on a line of its own. An unstated head takes
 * the offset its content would start at.
 */
function headEnd(
  source: string,
  tree: FrameTree,
): { offset: number; lead: string } {
  const head = tree.elements.find((element) => element.tagName === 'head')
  const at = head?.sourceCodeLocation
  const last = head?.childNodes.findLast(hasTag)?.sourceCodeLocation
  if (last) {
    const indent = /\n[ \t]*$/.exec(source.slice(0, last.startOffset))
    return { offset: last.endOffset, lead: indent?.[0] ?? '' }
  }
  const stated = at?.startTag?.endOffset
  if (stated !== undefined) return { offset: stated, lead: '' }
  const html = tree.elements.find((element) => element.tagName === 'html')
  const doctype = tree.document.childNodes.find(
    (node) => node.nodeName === '#documentType',
  )
  return {
    offset:
      html?.sourceCodeLocation?.startTag?.endOffset ??
      doctype?.sourceCodeLocation?.endOffset ??
      0,
    lead: '',
  }
}

function startTag(source: string, element: Element): string {
  return spanText(source, element, 'start-tag')
}

function children(element: Element): Element[] {
  return element.childNodes.filter(hasTag)
}

/** The source offset the gap sits at, or a refusal when the file states none. */
function gapOffset(
  tree: FrameTree,
  placement: Placement,
): { parent: Element; offset: number } | EditRefused {
  if (tree.unstated) {
    return refuse(
      'address-mismatch',
      `the browser builds a <${tree.unstated.tagName}> the file does not state, so indices after it disagree`,
    )
  }
  const { elements } = tree
  const parent = Number.isInteger(placement.parent)
    ? elements[placement.parent]
    : undefined
  if (!parent) {
    return refuse(
      'invalid-address',
      `the frame holds elements 0 to ${elements.length - 1}, so ${placement.parent} names none`,
    )
  }
  if (parent.namespaceURI !== html.NS.HTML || CLOSED.has(parent.tagName)) {
    return refuse(
      'invalid-container',
      `<${parent.tagName}> cannot hold a placed element`,
    )
  }
  if (placement.before !== null) {
    const child = elements[placement.before]
    const at = child?.sourceCodeLocation
    if (!child || child.parentNode !== parent || !at?.startTag) {
      return refuse(
        'invalid-address',
        `${placement.before} names no stated child of the <${parent.tagName}> at ${placement.parent}`,
      )
    }
    return { parent, offset: at.startOffset }
  }
  const at = parent.sourceCodeLocation
  if (at?.endTag) return { parent, offset: at.endTag.startOffset }
  // With no end tag stated, the gap closes the last child, never one inside it.
  const last = parent.childNodes.findLast((node) => node.sourceCodeLocation)
  const offset = last?.sourceCodeLocation?.endOffset ?? at?.startTag?.endOffset
  if (offset === undefined) {
    return refuse(
      'address-mismatch',
      `the <${parent.tagName}> at ${placement.parent} states no place to put an element`,
    )
  }
  return { parent, offset }
}

/**
 * Writes `markup` into the gap, refusing `verify-failed` for a tag the parser
 * would move. A `lead` lands a restored element where it stood, ahead of the
 * whitespace that followed it.
 */
export function insertElement(
  source: string,
  placement: Placement,
  markup: string,
  lead = '',
): Inserted {
  const before = parseFrame(source)
  const gap = gapOffset(before, placement)
  if ('ok' in gap) return gap
  const { parent } = gap
  const offset = gap.offset - lead.length
  if (offset < 0 || source.slice(offset, gap.offset) !== lead) {
    return refuse(
      'address-mismatch',
      `the bytes ahead of the gap in the <${parent.tagName}> at ${placement.parent} changed`,
    )
  }
  const written = source.slice(0, offset) + markup + source.slice(offset)

  const after = parseFrame(written)
  const index = after.elements.findIndex(
    (element) => element.sourceCodeLocation?.startOffset === offset,
  )
  const added = after.elements[index]
  if (
    !added ||
    after.elements.length !== before.elements.length + 1 + descendants(added) ||
    added.parentNode !== after.elements[placement.parent] ||
    spanText(written, added, 'element') !== markup ||
    !addsOnly(before, after, added)
  ) {
    return refuse(
      'verify-failed',
      `a <${added?.tagName ?? 'new element'}> there would change more than the <${parent.tagName}> it goes in, so nothing was written`,
    )
  }
  const next = children(parent).find(
    (child) => child.sourceCodeLocation?.startOffset === gap.offset,
  )
  return {
    ok: true,
    html: written,
    index,
    span: {
      markup,
      index,
      count: after.elements.length,
      placement,
      parent: { tagName: parent.tagName, tag: startTag(source, parent) },
      next: next ? startTag(source, next) : null,
      lead,
    },
  }
}

/** One element a batch writes in, its gap read on the frame as the batch found it. */
export interface Landing {
  readonly markup: string
  readonly placement: Placement
  /** Writes start tags alone on the source the element was just written into, such as where it is placed. */
  readonly finish?: (html: string, index: number) => Placed
  /** Where it lands instead when `finish` would move another element anchored above its parent. */
  readonly otherwise?: Landing
}

export type InsertedAll =
  | {
      readonly ok: true
      readonly html: string
      /** Each new element's index in `html`, in the order given. */
      readonly indexes: readonly number[]
      /** The new elements in the order taken out again, last in first. */
      readonly spans: readonly InsertedSpan[]
      /** The start tags a `finish` wrote on elements the batch did not add. */
      readonly tags: readonly ElementSpan[]
      /** Where an element the batch found now sits. */
      readonly remap: (index: number) => number
    }
  | EditRefused

/** Writes several elements in as one change, refused whole, each gap following the ones written ahead of it. */
export function insertAll(
  source: string,
  landings: readonly Landing[],
): InsertedAll {
  let html = source
  const added: { at: number; size: number }[] = []
  const spans: InsertedSpan[] = []
  const tags: { span: ElementSpan; turn: number }[] = []
  const shifted = (index: number, turn = 0) =>
    added
      .slice(turn)
      .reduce((at, each) => (at < each.at ? at : at + each.size), index)
  const land = (landing: Landing): EditRefused | null => {
    const { parent, before } = landing.placement
    const inserted = insertElement(
      html,
      {
        parent: shifted(parent),
        before: before === null ? null : shifted(before),
      },
      landing.markup,
    )
    if (!inserted.ok) return inserted
    const { index } = inserted
    const done = landing.finish?.(inserted.html, index)
    if (done && !done.ok) {
      return done.reason === 'reanchors-descendant' && landing.otherwise
        ? land(landing.otherwise)
        : done
    }
    html = done?.html ?? inserted.html
    const { elements } = parseFrame(html)
    const element = elements[index]
    if (!element) {
      return refuse('verify-failed', 'the element written in was not found')
    }
    const size = 1 + descendants(element)
    added.push({ at: index, size })
    spans.unshift({
      ...inserted.span,
      markup: spanText(html, element, 'element'),
    })
    for (const span of done?.spans ?? []) {
      const own = span.index >= index && span.index < index + size
      if (!own) tags.push({ span, turn: added.length })
    }
    return null
  }
  for (const landing of landings) {
    const refused = land(landing)
    if (refused) return refused
  }
  const { length: count } = parseFrame(html).elements
  return {
    ok: true,
    html,
    indexes: added.map(({ at }, turn) => shifted(at, turn + 1)),
    spans,
    // Read where the whole batch left them, which an undo checks each against.
    tags: tags.map(({ span, turn }) => ({
      ...span,
      index: shifted(span.index, turn),
      count,
    })),
    remap: (index) => shifted(index),
  }
}

/** An element to copy, and where the copy sits when the original is placed out of the flow. */
export interface CopyItem {
  readonly index: number
  readonly at?: { readonly left: number; readonly top: number }
}

/**
 * Copies several elements, each into its original's parent: a placed one last,
 * so it stacks above, and one in the flow right after its original. Refused
 * whole for a locked element or a part of a component copy.
 */
export function copyElements(
  source: string,
  items: readonly CopyItem[],
  place: (
    html: string,
    index: number,
    at: NonNullable<CopyItem['at']>,
  ) => Placed,
): InsertedAll {
  const { elements } = parseFrame(source)
  const named = new Map(items.map((item) => [item.index, item]))
  const landings: Landing[] = []
  for (const index of outermost(source, [...named.keys()])) {
    const read = unlockedMarkup(source, index)
    if (!read.ok) return read
    const element = elements[index]
    const parent = element?.parentNode
    if (!element || !parent || !hasTag(parent)) {
      return refuse('invalid-address', `${index} names no element in a parent`)
    }
    const siblings = children(parent)
    const next = siblings[siblings.indexOf(element) + 1]
    const at = named.get(index)?.at
    landings.push({
      markup: read.markup,
      placement: {
        parent: elements.indexOf(parent),
        before: at || !next ? null : elements.indexOf(next),
      },
      ...(at
        ? { finish: (html: string, copy: number) => place(html, copy, at) }
        : {}),
    })
  }
  return insertAll(source, landings)
}

/** How many elements `element` holds, at any depth. */
function descendants(element: Element): number {
  return children(element).reduce(
    (count, child) => count + 1 + descendants(child),
    0,
  )
}

/**
 * Whether `after` is `before` with `added` alone added, compared once it is
 * taken out with the `lead` white space written ahead of it.
 */
function addsOnly(
  before: FrameTree,
  after: FrameTree,
  added: Element,
  lead = '',
): boolean {
  const parent = added.parentNode as DefaultTreeAdapterTypes.ParentNode
  const previous = parent.childNodes[parent.childNodes.indexOf(added) - 1]
  if (lead !== '') {
    if (!previous || !('value' in previous) || !previous.value.endsWith(lead)) {
      return false
    }
    previous.value = previous.value.slice(0, -lead.length)
  }
  parent.childNodes = parent.childNodes.filter(
    (node) => node !== added && !('value' in node && node.value === ''),
  )
  return serialize(before.document) === serialize(after.document)
}

/**
 * The inserted element as it stands: the one at the recorded index while the
 * element count is unchanged, else the one element whose bytes match, else
 * none, since taking out one of two would guess.
 */
function locateInserted(
  source: string,
  tree: FrameTree,
  span: InsertedSpan,
): number | undefined {
  const reads = (element: Element | undefined) =>
    element !== undefined &&
    spanText(source, element, 'element') === span.markup
  if (tree.elements.length === span.count) {
    return reads(tree.elements[span.index]) ? span.index : undefined
  }
  const found = tree.elements.flatMap((element, index) =>
    reads(element) ? [index] : [],
  )
  return found.length === 1 ? found[0] : undefined
}

/** The gap the span goes back into, read off its anchors where the frame now stands. */
function locateGap(
  source: string,
  tree: FrameTree,
  span: InsertedSpan,
): Placement | undefined {
  const reads = (element: Element | undefined) =>
    element !== undefined &&
    element.tagName === span.parent.tagName &&
    startTag(source, element) === span.parent.tag
  // While every other element holds, the recorded indices still name the parent and the sibling.
  const held = tree.elements.length === span.count - markupSize(span.markup)
  const candidates =
    held && reads(tree.elements[span.placement.parent])
      ? [span.placement.parent]
      : tree.elements.flatMap((element, index) =>
          reads(element) ? [index] : [],
        )
  const parentIndex = candidates.length === 1 ? candidates[0] : undefined
  const parent =
    parentIndex === undefined ? undefined : tree.elements[parentIndex]
  if (parentIndex === undefined || !parent) return undefined
  if (span.next === null) return { parent: parentIndex, before: null }
  const recorded =
    span.placement.before === null
      ? undefined
      : tree.elements[span.placement.before]
  if (
    held &&
    recorded &&
    recorded.parentNode === parent &&
    startTag(source, recorded) === span.next
  ) {
    return { parent: parentIndex, before: span.placement.before }
  }
  const next = children(parent).filter(
    (child) => startTag(source, child) === span.next,
  )
  const [sibling] = next
  return next.length === 1 && sibling
    ? { parent: parentIndex, before: tree.elements.indexOf(sibling) }
    : undefined
}

/** How many elements `markup` holds, itself and everything inside it. */
function markupSize(markup: string): number {
  const count = (node: DefaultTreeAdapterTypes.ParentNode): number =>
    node.childNodes.reduce(
      (total, child) => total + (hasTag(child) ? 1 + count(child) : 0),
      0,
    )
  return count(parseFragment(markup))
}

/** Whether the frame stands as `side` of the insert left it, with the element or with its gap. */
export function holdsInserted(
  source: string,
  span: InsertedSpan,
  side: 'before' | 'after',
): boolean {
  const tree = parseFrame(source)
  return side === 'after'
    ? locateInserted(source, tree, span) !== undefined
    : locateGap(source, tree, span) !== undefined
}

/**
 * The inserted element as hand edits since left it, undefined once one of them
 * was on another element or did not start from the bytes the one before left.
 */
export function editedInsert(
  span: InsertedSpan,
  edits: readonly ElementSpan[],
): InsertedSpan | undefined {
  let { markup, count } = span
  for (const { scope, index, before, after, count: held } of edits) {
    const starts =
      scope === 'element' ? markup === before : markup.startsWith(before)
    if (index !== span.index || !starts) return undefined
    markup = after + markup.slice(before.length)
    count = held
  }
  return { ...span, markup, count }
}

/** Whether the inserted element holds no text past whitespace, and nothing else. */
export function isBlankInsert({ markup }: InsertedSpan): boolean {
  return parseFragment(markup).childNodes.every(
    (node) =>
      !hasTag(node) ||
      node.childNodes.every(
        (child) => 'value' in child && child.value.trim() === '',
      ),
  )
}

/**
 * Takes the inserted element out by its bytes and answers the span as the
 * frame then stands, so a redo finds its gap. Answers undefined when the
 * element is not found, or when taking it out would change more than it.
 */
export function removeInserted(
  source: string,
  span: InsertedSpan,
): { html: string; span: InsertedSpan } | undefined {
  const tree = parseFrame(source)
  const index = locateInserted(source, tree, span)
  return index === undefined ? undefined : takeOut(source, tree, index)
}

/**
 * Takes an element out and answers the span that puts it back, undefined when
 * putting it back would not give `source` again.
 */
function takeOut(
  source: string,
  tree: FrameTree,
  index: number,
): { html: string; span: InsertedSpan } | undefined {
  const element = tree.elements[index]
  const at = element?.sourceCodeLocation
  const parent = element?.parentNode
  if (!element || !at?.startTag || !parent || !hasTag(parent)) return undefined
  const removed = source.slice(0, at.startOffset) + source.slice(at.endOffset)
  const next = children(parent)[children(parent).indexOf(element) + 1]
  const placement = {
    parent: tree.elements.indexOf(parent),
    before: next ? index : null,
  }
  const gap = gapOffset(parseFrame(removed), placement)
  if ('ok' in gap || gap.offset < at.startOffset) return undefined
  const lead = removed.slice(at.startOffset, gap.offset)
  const markup = source.slice(at.startOffset, at.endOffset)
  const back = insertElement(removed, placement, markup, lead)
  if (!back.ok || back.html !== source) return undefined
  return { html: removed, span: back.span }
}

export type Removed =
  | { readonly ok: true; readonly html: string; readonly span: InsertedSpan }
  | EditRefused

/**
 * Takes an element out, answering the span `restoreInserted` uses, so a delete
 * is an insert run backwards, refused `verify-failed` unless only it went.
 */
export function removeElement(source: string, index: number): Removed {
  const tree = parseFrame(source)
  if (tree.unstated) {
    return refuse(
      'address-mismatch',
      `the browser builds a <${tree.unstated.tagName}> the file does not state, so indices after it disagree`,
    )
  }
  const element = tree.elements[index]
  if (!element || !underBody(element)) {
    return refuse(
      'invalid-address',
      `${index} names no element under the frame's body`,
    )
  }
  const at = element.sourceCodeLocation
  const parent = element.parentNode
  if (!at || !parent || !hasTag(parent)) {
    return refuse(
      'address-mismatch',
      `the <${element.tagName}> at ${index} is not stated in the file`,
    )
  }
  const removed = source.slice(0, at.startOffset) + source.slice(at.endOffset)
  const next = children(parent)[children(parent).indexOf(element) + 1]
  const placement = {
    parent: tree.elements.indexOf(parent),
    before: next ? index : null,
  }
  const back = insertElement(
    removed,
    placement,
    source.slice(at.startOffset, at.endOffset),
  )
  parent.childNodes = parent.childNodes.filter((node) => node !== element)
  const removesOnly =
    serialize(tree.document) === serialize(parseFrame(removed).document)
  if (!back.ok || !removesOnly) {
    return refuse(
      'verify-failed',
      `taking out the <${element.tagName}> at ${index} would change more than it, so nothing was written`,
    )
  }
  // A delete whose undo could not find the gap again would read as an agent's write.
  if (!holdsInserted(removed, back.span, 'before')) {
    return refuse(
      'verify-failed',
      `the <${element.tagName}> at ${index} could not be put back once taken out, so nothing was written`,
    )
  }
  return { ok: true, html: removed, span: back.span }
}

/**
 * Takes an element out as `removeElement` does, holding the whitespace a
 * delete's span drops, so an undo is byte for byte.
 */
export function takeElement(source: string, index: number): Removed {
  const removed = removeElement(source, index)
  if (!removed.ok) return removed
  const taken = takeOut(source, parseFrame(source), index)
  if (!taken || restoreInserted(taken.html, taken.span)?.html !== source) {
    return refuse(
      'verify-failed',
      `the element at ${index} could not be put back once taken out, so nothing was written`,
    )
  }
  return { ok: true, html: taken.html, span: taken.span }
}

/** An element taken out of its frame, with a file of its own to stand in. */
export interface ExtractedElement {
  readonly ok: true
  /** The source with the element taken out. */
  readonly html: string
  /** The element as `restoreInserted` puts it back, its bytes in `markup`. */
  readonly span: InsertedSpan
  /** A file holding the element alone. */
  readonly frame: string
  /** The element's index in `frame`. */
  readonly index: number
  readonly tagName: string
  /** Its `data-name`, null when it states none. */
  readonly name: string | null
}

export type Extracted = ExtractedElement | EditRefused

/**
 * Takes an element out as `removeElement` does, and stands its bytes alone in
 * a file under the source's head and `body` tag, refusing one the parser would
 * rebuild there, such as a table row.
 */
export function extractElement(source: string, index: number): Extracted {
  const taken = takeElement(source, index)
  if (!taken.ok) return taken
  const tree = parseFrame(source)
  const element = tree.elements[index]
  const { markup } = taken.span
  const frame = element ? frameHolding(source, tree, element, markup) : ''
  const stood = parseFrame(frame).elements
  const at = stood.findIndex(({ tagName }) => tagName === 'body') + 1
  const alone = stood[at]
  if (
    !element ||
    !alone ||
    alone.namespaceURI !== element.namespaceURI ||
    spanText(frame, alone, 'element') !== markup ||
    serializeOuter(alone) !== serializeOuter(element)
  ) {
    return refuse(
      'invalid-container',
      `a <${element?.tagName ?? 'missing element'}> cannot stand alone in a frame, so nothing was written`,
    )
  }
  return {
    ok: true,
    html: taken.html,
    span: taken.span,
    frame,
    index: at,
    tagName: element.tagName,
    name: statedName(element),
  }
}

/**
 * The source's doctype, `html` tag, head, and `body` tag around `markup`. The
 * head's scripts stay behind, since they expect the page they were written
 * for, except a viewer's where the element holds a model.
 */
function frameHolding(
  source: string,
  tree: FrameTree,
  element: Element,
  markup: string,
): string {
  const tagOf = (tagName: string) => {
    const wrapper = tree.elements.find((each) => each.tagName === tagName)
    return (wrapper && startTag(source, wrapper)) || `<${tagName}>`
  }
  const head = tree.elements.find(({ tagName }) => tagName === 'head')
  const viewers = holdsModel(element) ? tree.elements.filter(loadsViewer) : []
  let inner = ''
  for (const node of head?.childNodes ?? []) {
    const at = node.sourceCodeLocation
    if (!at) continue
    const left =
      hasTag(node) && node.tagName === 'script' && !viewers.includes(node)
    // The line a script sat on goes with it.
    inner = left
      ? inner.trimEnd()
      : inner + source.slice(at.startOffset, at.endOffset)
  }
  for (const viewer of viewers) {
    if (viewer.parentNode !== head) inner += spanText(source, viewer, 'element')
  }
  const doctype = tree.document.childNodes.find(
    (node) => node.nodeName === '#documentType',
  )?.sourceCodeLocation
  const opening = doctype
    ? `${source.slice(doctype.startOffset, doctype.endOffset)}\n`
    : ''
  // canon-allow-embedded: interpolates the source's own tags, and the bundled CLI has no substitution step for a file on disk
  return `${opening}${tagOf('html')}
  ${tagOf('head')}${inner}</head>
  ${tagOf('body')}${markup}</body>
</html>
`
}

/** Whether `element` is a model viewer or holds one at any depth. */
export function holdsModel(element: Element): boolean {
  return element.tagName === VIEWER_TAG || children(element).some(holdsModel)
}

function underBody(element: Element): boolean {
  for (
    let node = element.parentNode;
    node && hasTag(node);
    node = node.parentNode
  ) {
    if (node.tagName === 'body') return true
  }
  return false
}

/**
 * Writes the element back into its gap, found by the parent's and the next
 * sibling's start tags, and answers the span as it now stands. Answers
 * undefined when the gap is not found or the write is refused.
 */
export function restoreInserted(
  source: string,
  span: InsertedSpan,
): { html: string; span: InsertedSpan } | undefined {
  const placement = locateGap(source, parseFrame(source), span)
  if (!placement) return undefined
  const inserted = insertElement(source, placement, span.markup, span.lead)
  return inserted.ok ? { html: inserted.html, span: inserted.span } : undefined
}

/**
 * An element a move took out of one gap and wrote into another, held as two
 * inserted spans: `from` as it stood in its old gap, and `to` in its new one,
 * each read in the frame without it.
 */
export interface MovedSpan {
  readonly from: InsertedSpan
  readonly to: InsertedSpan
}

export type Moved =
  | {
      readonly ok: true
      readonly html: string
      /** The element's index in its new gap. */
      readonly index: number
      readonly span: MovedSpan
    }
  | EditRefused

/**
 * Moves an element's bytes into another gap, refusing a gap inside itself, and
 * checking each half as `insertElement` does, so a rebuilt move is refused whole.
 */
export function moveElement(
  source: string,
  index: number,
  placement: Placement,
): Moved {
  const tree = parseFrame(source)
  const element = Number.isInteger(index) ? tree.elements[index] : undefined
  if (!element?.sourceCodeLocation?.startTag) {
    return refuse(
      'invalid-address',
      `${index} names no element the file states`,
    )
  }
  // The element and its descendants run on from `index` in document order.
  const end = index + 1 + descendants(element)
  const shift = (at: number) => (at < end ? at : at - (end - index))
  if (placement.parent >= index && placement.parent < end) {
    return refuse(
      'invalid-container',
      `the <${element.tagName}> at ${index} cannot go inside itself`,
    )
  }

  const taken = takeOut(source, tree, index)
  if (!taken) {
    return refuse(
      'verify-failed',
      `taking the <${element.tagName}> at ${index} out would change more than it, so nothing was written`,
    )
  }
  const target = {
    parent: shift(placement.parent),
    before: placement.before === null ? null : shift(placement.before),
  }
  // Read on the gaps, since trailing whitespace would otherwise read as a change.
  if (
    target.parent === taken.span.placement.parent &&
    target.before === taken.span.placement.before
  ) {
    return refuse(
      'invalid-address',
      `the <${element.tagName}> at ${index} already sits in that gap`,
    )
  }
  const moved = insertElement(taken.html, target, taken.span.markup)
  if (!moved.ok) return moved
  return {
    ok: true,
    html: moved.html,
    index: moved.index,
    span: { from: taken.span, to: moved.span },
  }
}

/**
 * Writes the moved element back to `side`, undefined when either half is not
 * found, so a step the frame no longer allows is refused rather than guessed.
 */
export function relocateMoved(
  source: string,
  span: MovedSpan,
  side: 'before' | 'after',
): { html: string; span: MovedSpan } | undefined {
  const [leave, land] =
    side === 'before' ? [span.to, span.from] : [span.from, span.to]
  const removed = removeInserted(source, leave)
  const written = removed && restoreInserted(removed.html, land)
  if (!removed || !written) return undefined
  return {
    html: written.html,
    span:
      side === 'before'
        ? { from: written.span, to: removed.span }
        : { from: removed.span, to: written.span },
  }
}

/** What centers a text both ways in the shape holding it. */
const CENTERING = [
  { property: 'display', value: 'flex' },
  { property: 'align-items', value: 'center' },
  { property: 'justify-content', value: 'center' },
] as const

/**
 * Centers a text just placed into an empty `div`, as a drawn shape is, both
 * ways in the shape's flow, with no margin on the text, leaving a parent that
 * holds anything else as it was. Answers what it added to the shape.
 */
export function centerInShape(source: string, index: number): Placed {
  const unchanged: Placed = {
    ok: true,
    html: source,
    spans: [],
    sized: [],
  }
  const tree = parseFrame(source)
  const element = tree.elements[index]
  const parent = element?.parentNode
  if (!element || !parent || !hasTag(parent) || parent.tagName !== 'div') {
    return unchanged
  }
  const alone = parent.childNodes.every(
    (node) =>
      node === element ||
      (node.nodeName === '#text' &&
        'value' in node &&
        node.value.trim() === ''),
  )
  if (!alone) return unchanged
  const shape = tree.elements.indexOf(parent)
  const style = rawAttribute(source, parent, 'style') ?? ''
  const declarations = CENTERING.flatMap((each) => {
    const was = declaredValues(style, each.property).at(-1)
    return was === each.value
      ? []
      : [{ ...each, ...(was === undefined ? {} : { was }) }]
  })
  const shaped = applyEdit(
    source,
    { index: shape },
    { kind: 'styles', declarations: CENTERING },
  )
  if (!shaped.ok) return shaped
  const bare = applyEdit(
    shaped.html,
    { index },
    { kind: 'style', property: 'margin', value: '0' },
  )
  if (!bare.ok) return bare
  return {
    ok: true,
    html: bare.html,
    spans: [shaped.span, bare.span],
    sized: [],
    ...(declarations.length > 0
      ? { centered: { index: shape, declarations } }
      : {}),
  }
}

/**
 * Takes back what an unused Text wrote on what held it, dropping only a
 * declaration still stated as written, null where none is. An anchor another
 * placed element took up since stays.
 */
export function uncenterShape(
  source: string,
  { index, declarations }: Centered,
): Placed | null {
  const { elements } = parseFrame(source)
  const shape = elements[index]
  const styleOf = (element: Element) =>
    rawAttribute(source, element, 'style') ?? ''
  const style = shape ? styleOf(shape) : ''
  const inside = shape
    ? elements.slice(index + 1, index + 1 + descendants(shape))
    : []
  const anchors = inside.some((element) =>
    declaredValues(styleOf(element), 'position').includes('absolute'),
  )
  const left = declarations.flatMap(({ property, value, was = '' }) =>
    declaredValues(style, property).at(-1) === value &&
    !(property === 'position' && anchors)
      ? [{ property, value: was }]
      : [],
  )
  if (left.length === 0) return null
  const written = applyEdit(
    source,
    { index },
    { kind: 'styles', declarations: left },
  )
  return written.ok
    ? { ok: true, html: written.html, spans: [written.span], sized: [] }
    : written
}
