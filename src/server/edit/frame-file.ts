import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import { renameOverSync } from '@/server/board/json-record'
import type { Centered } from '@/shared/records/edit'

import { contentHash, type Element, hasTag, parseFrame } from './address'
import {
  applyEdit,
  type EditChange,
  type EditRefused,
  type ElementAddress,
  type HiddenChange,
  refuse,
  scopeOf,
  type StyleDeclaration,
} from './apply'
import { type ElementSpan, relocate, spanText, swapSpan } from './element-span'
import { hideElement, type MayShow } from './hide'
import {
  ensureViewerScript,
  type ExtractedElement,
  extractElement,
  type InsertedAll,
  type InsertedSpan,
  insertElement,
  type MovedSpan,
  moveElement,
  outermost,
  type Placement,
  removeElement,
  uncenterShape,
} from './insert'
import type { Crossed } from './move'
import { type PartChange, writePartRule } from './part-rule'
import {
  type Placed,
  type PlacedSize,
  placeElement,
  type PlaceFacts,
  type Release,
  type Spot,
} from './place'
import { type Recolor, recolorElements } from './recolor'
import { type Placing, unwrapElement } from './unwrap'
import { wrapElements, type WrapFlow } from './wrap'

export type FrameFileEdit =
  | {
      readonly ok: true
      /** The file's hash after the edit, which the next edit is made from. */
      readonly hash: string
      /** The hash the edit was written over, which differs from the address's once relocated. */
      readonly from: string
      /** The element's index in the file as written. */
      readonly index: number
      readonly span: ElementSpan
      /** Every element keeps its index, since an edit writes inside one. */
      readonly remap: Remap
    }
  | EditRefused
  | Collided

/**
 * A stale edit whose element the agent changed. `moved` says the frame's
 * element count changed too, so the sent index may now name another element.
 */
export interface Collided extends EditRefused {
  readonly moved: boolean
}

/**
 * Where a write carried each element of the frame, from its index in the
 * bytes written over to its index in the bytes written, or null for an element
 * the write took out.
 */
export type Remap = (index: number) => number | null

const identity: Remap = (index) => index

/** The source a frame held under a hash it no longer has, or null when none is kept. */
export type SourceAt = (hash: string) => string | null

function stale(path: string): EditRefused {
  return refuse(
    'stale-address',
    `${basename(path)} changed after this edit was made, so nothing was written`,
  )
}

function collided(
  path: string,
  was: string,
  index: number,
  source: string,
): EditRefused | Collided {
  const old = parseFrame(was).elements
  const element = old[index]
  if (!element) return stale(path)
  return {
    ...refuse(
      'stale-address',
      `the agent changed this <${element.tagName}> in ${basename(path)} while your edit waited, so nothing was written`,
    ),
    moved: parseFrame(source).elements.length !== old.length,
  }
}

/**
 * Edits one element through a temp file and a rename, re-reading just before
 * the rename so a write landing meanwhile is refused. No lock is taken, since
 * an agent's raw write never takes one and the hash protects a hand edit.
 */
export function editFrameFile(
  path: string,
  address: ElementAddress,
  change: EditChange,
  sourceAt?: SourceAt,
): FrameFileEdit {
  const read = readSource(path)
  if (!read.ok) return read
  const { source, hash } = read
  let index = address.index
  if (address.hash !== undefined && address.hash !== hash) {
    const was = sourceAt?.(address.hash)
    if (!was) return stale(path)
    const found = relocate(was, address.index, scopeOf(change), source)
    if (!found) return collided(path, was, address.index, source)
    index = found.index
  }

  const applied = applyEdit(source, { index }, change)
  if (!applied.ok) return applied
  if (!replaceFile(path, hash, applied.html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(applied.html),
    from: hash,
    index,
    span: applied.span,
    remap: identity,
  }
}

/** One element's change in a batch, by its index in the bytes the batch was made from. */
export interface ElementEdit {
  readonly index: number
  readonly change: EditChange | HiddenChange
}

export type FrameFileEdits =
  | {
      readonly ok: true
      /** The file's hash after the edits, which the next edit is made from. */
      readonly hash: string
      /** The hash the edits were written over, which differs from the sent one once relocated. */
      readonly from: string
      /** Each edit's element index in the file as written, in the order sent. */
      readonly indexes: readonly number[]
      /** Each edited element's bytes, in the order sent, which one undo puts back together. */
      readonly spans: readonly ElementSpan[]
      /** Every element keeps its index, since an edit writes inside one. */
      readonly remap: Remap
    }
  | EditRefused
  | Collided

/**
 * Edits several elements as one write, all or none. One named twice is refused,
 * since one undo could not put both spans back, except a text beside a style
 * or several attributes. A hide with no `mayShow` states the attribute alone.
 */
export function editFrameFileAll(
  path: string,
  hash: string,
  edits: readonly ElementEdit[],
  sourceAt?: SourceAt,
  mayShow: MayShow = () => false,
): FrameFileEdits {
  const read = readSource(path)
  if (!read.ok) return read
  const { source } = read
  const indexes: number[] = []
  for (const { index, change } of edits) {
    if (hash === read.hash) {
      indexes.push(index)
      continue
    }
    const was = sourceAt?.(hash)
    if (!was) return stale(path)
    const found = relocate(was, index, scopeOf(change), source)
    if (!found) return collided(path, was, index, source)
    indexes.push(found.index)
  }
  if (!namedOnceEach(indexes, edits)) {
    return refuse('invalid-edit', 'a batch names one element twice')
  }
  let html = source
  const spans: ElementSpan[] = []
  for (const [at, { change }] of edits.entries()) {
    const index = indexes[at] ?? -1
    const applied =
      change.kind === 'hidden'
        ? hideElement(html, index, change.value, mayShow)
        : applyEdit(html, { index }, change)
    if (!applied.ok) return applied
    html = applied.html
    spans.push(applied.span)
  }
  if (!replaceFile(path, read.hash, html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(html),
    from: read.hash,
    indexes,
    spans: mergedTwice(source, html, indexes, spans),
    remap: identity,
  }
}

/**
 * The spans of a batch with the two of an element named twice put together
 * as one over the whole element, from its bytes in `source` to its bytes in
 * `html`, at the place the first of the two held.
 */
function mergedTwice(
  source: string,
  html: string,
  indexes: readonly number[],
  spans: readonly ElementSpan[],
): ElementSpan[] {
  const twice = indexes.filter((index, at) => indexes.indexOf(index) !== at)
  if (twice.length === 0) return [...spans]
  const was = parseFrame(source).elements
  const now = parseFrame(html).elements
  return spans.flatMap((span, at) => {
    const index = indexes[at] ?? -1
    if (!twice.includes(index)) return [span]
    if (indexes.indexOf(index) !== at) return []
    const before = was[index]
    const after = now[index]
    if (!before || !after) return [span]
    return [
      {
        scope: 'element' as const,
        index,
        count: now.length,
        before: spanText(source, before, 'element'),
        after: spanText(html, after, 'element'),
      },
    ]
  })
}

/**
 * Whether each element a batch names is named once, twice as one `text`
 * change and one `style` or `styles` change, or by `attribute` changes that
 * each name another attribute.
 */
function namedOnceEach(
  indexes: readonly number[],
  edits: readonly ElementEdit[],
): boolean {
  const changes = new Map<number, ElementEdit['change'][]>()
  for (const [at, index] of indexes.entries()) {
    const change = edits[at]?.change
    if (change) changes.set(index, [...(changes.get(index) ?? []), change])
  }
  return [...changes.values()].every(
    (named) =>
      named.length === 1 || textAndStyle(named) || separateAttributes(named),
  )
}

function textAndStyle(named: readonly ElementEdit['change'][]): boolean {
  return (
    named.length === 2 &&
    named.filter(({ kind }) => kind === 'text').length === 1 &&
    named.some(({ kind }) => kind === 'style' || kind === 'styles')
  )
}

function separateAttributes(named: readonly ElementEdit['change'][]): boolean {
  const names = named.flatMap((change) =>
    change.kind === 'attribute' ? [change.name.toLowerCase()] : [],
  )
  return names.length === named.length && new Set(names).size === names.length
}

export type FrameFileInsert =
  | {
      readonly ok: true
      /** The file's hash after the insert, which the next write is made from. */
      readonly hash: string
      /** The new element's index in the file as written. */
      readonly index: number
      /** The new element as it was written, placed or not. */
      readonly span: InsertedSpan
      /** The parent's start tag, when a placement wrote `position: relative` on it. */
      readonly parent: ElementSpan | null
      /** What centering the new element in its shape added there. */
      readonly centered?: Centered
      readonly remap: Remap
    }
  | EditRefused

/**
 * Places the element an insert wrote at `index` in `html`, the inserted
 * source, as `placeElement` does, so the cascade facts it reads are the
 * inserted source's own.
 */
export type PlaceInserted = (html: string, index: number) => Placed

/**
 * Writes one new element, refusing a moved hash with no search, since the
 * gap's indices name nothing once the file moved, so a retry lands at most
 * once. With `viewer`, it adds the viewer's script, which an undo leaves.
 */
export function insertFrameFile(
  path: string,
  hash: string,
  placement: Placement,
  markup: string,
  place?: PlaceInserted,
  viewer = false,
): FrameFileInsert {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const scripted = viewer
    ? ensureViewerScript(read.source)
    : { ok: true as const, html: read.source, index: null }
  if (!scripted.ok) return scripted
  // The gap was read against the sent bytes, which the script now sits ahead of.
  const script = scripted.index
  const pastScript = (index: number) =>
    script !== null && index >= script ? index + 1 : index
  const inserted = insertElement(
    scripted.html,
    {
      parent: pastScript(placement.parent),
      before: placement.before === null ? null : pastScript(placement.before),
    },
    markup,
  )
  if (!inserted.ok) return inserted
  const placed = place?.(inserted.html, inserted.index)
  if (placed && !placed.ok) return placed
  const html = placed ? placed.html : inserted.html
  const element = parseFrame(html).elements[inserted.index]
  if (!element) return stale(path)
  if (!replaceFile(path, hash, html)) return stale(path)
  const pastElement = shiftedPast(
    inserted.index,
    subtreeSize(html, inserted.index),
  )
  return {
    ok: true,
    hash: contentHash(html),
    index: inserted.index,
    span: { ...inserted.span, markup: spanText(html, element, 'element') },
    parent:
      placed && placed.spans.length > 1 ? (placed.spans[0] ?? null) : null,
    ...(placed?.centered ? { centered: placed.centered } : {}),
    remap: (index) => pastElement(pastScript(index)),
  }
}

export type FrameFileInsertAll =
  | (Omit<Extract<InsertedAll, { ok: true }>, 'html' | 'remap'> & {
      readonly hash: string
      readonly remap: Remap
    })
  | EditRefused

/** Writes the several elements `write` adds as one write, refusing a moved hash as `insertFrameFile` does. */
export function insertFrameFileAll(
  path: string,
  hash: string,
  write: (source: string) => InsertedAll,
): FrameFileInsertAll {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const written = write(read.source)
  if (!written.ok) return written
  const { html, ...inserted } = written
  if (!replaceFile(path, hash, html)) return stale(path)
  return { ...inserted, hash: contentHash(html) }
}

export type FrameFileRemove =
  | {
      readonly ok: true
      /** The file's hash after the delete, which the next write is made from. */
      readonly hash: string
      /** The deleted element as `restoreInserted` puts it back. */
      readonly span: InsertedSpan
      /** The shape's start tag, when the delete took back the centering the element wrote there. */
      readonly shape?: ElementSpan
      readonly remap: Remap
    }
  | EditRefused

/** What an insert of a Text found, which taking it out unused puts back. */
export interface PlacedOn {
  /** The frame's hash before it. */
  readonly hash: string
  /** The start tag it rewrote on what holds the Text, absent where it rewrote none. */
  readonly holder?: ElementSpan
}

/**
 * Takes one element out of a frame file, refusing a moved hash as stale so a
 * retry takes out one at most. What it `centered` comes back off its shape,
 * byte for byte where that leaves the frame as `placed` found it.
 */
export function removeFrameFile(
  path: string,
  hash: string,
  index: number,
  centered?: Centered,
  placed?: PlacedOn,
): FrameFileRemove {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const removed = removeElement(read.source, index)
  if (!removed.ok) return removed
  // Only the shape it stood in, which sits ahead of it, so its index holds.
  const { parent } = removed.span.placement
  const shaped =
    asPlacedOn(removed.html, parent, placed) ??
    (centered?.index === parent ? uncenterShape(removed.html, centered) : null)
  if (shaped && !shaped.ok) return shaped
  const html = shaped?.html ?? removed.html
  if (!replaceFile(path, hash, html)) return stale(path)
  const shape = shaped?.spans[0]
  return {
    ok: true,
    hash: contentHash(html),
    span: removed.span,
    ...(shape ? { shape } : {}),
    remap: takenOut(index, subtreeSize(read.source, index)),
  }
}

/** The holder's start tag as it was written before the insert, null unless that leaves the whole frame as it was. */
function asPlacedOn(
  source: string,
  index: number,
  placed: PlacedOn | undefined,
): Placed | null {
  if (!placed?.holder) return null
  const { length: count } = parseFrame(source).elements
  const { before, after } = placed.holder
  const back = swapSpan(source, { ...placed.holder, index, count }, 'after')
  if (!back || contentHash(back.html) !== placed.hash) return null
  const span = { ...back.span, before: after, after: before }
  return { ok: true, html: back.html, spans: [span], sized: [] }
}

/** The file an extracted element's frame goes to, or why it cannot be written. */
export type ExtractTarget =
  | { readonly ok: true; readonly path: string; readonly html: string }
  | EditRefused

/**
 * Takes one element out of a frame file and into a new one `target` names,
 * writing the new file first and taking it back on any failure before the
 * source's write, so the element stands in one of the two at every moment.
 */
export async function extractFrameFile(
  path: string,
  hash: string,
  index: number,
  target: (element: ExtractedElement) => ExtractTarget,
  created: (path: string) => Promise<void>,
): Promise<FrameFileRemove> {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const extracted = extractElement(read.source, index)
  if (!extracted.ok) return extracted
  const own = target(extracted)
  if (!own.ok) return own
  writeFileSync(own.path, own.html, { flag: 'wx' })
  try {
    await created(own.path)
    if (replaceFile(path, hash, extracted.html)) {
      return {
        ok: true,
        hash: contentHash(extracted.html),
        span: extracted.span,
        remap: takenOut(index, subtreeSize(read.source, index)),
      }
    }
  } catch (error) {
    rmSync(own.path, { force: true })
    throw error
  }
  rmSync(own.path, { force: true })
  return stale(path)
}

export type FrameFileSwap =
  | {
      readonly ok: true
      /** The file's hash after the swap, which the next write is made from. */
      readonly hash: string
      /** The element written in, at the index the one taken out held. */
      readonly index: number
      readonly remap: Remap
    }
  | EditRefused

/**
 * Takes one element out of a frame file and writes the element `markup`
 * answers into its gap, refusing a hash the file no longer has as stale.
 * `markup` must hold no element inside it, since the remap reads it as one.
 */
export function swapFrameFile(
  path: string,
  hash: string,
  index: number,
  markup: (taken: ExtractedElement) => string,
): FrameFileSwap {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const taken = extractElement(read.source, index)
  if (!taken.ok) return taken
  const placed = insertElement(
    taken.html,
    taken.span.placement,
    markup(taken),
    taken.span.lead,
  )
  if (!placed.ok) return placed
  if (!replaceFile(path, hash, placed.html)) return stale(path)
  const out = takenOut(index + 1, subtreeSize(read.source, index) - 1)
  return { ok: true, hash: contentHash(placed.html), index, remap: out }
}

export type FrameFileRemoveAll =
  | {
      readonly ok: true
      readonly hash: string
      /** The deleted elements in the order taken out, last in the file first. */
      readonly spans: readonly InsertedSpan[]
      readonly remap: Remap
    }
  | EditRefused

/**
 * Takes several elements out as one write, last in the file first, so the
 * indices ahead of each hold, a nested named element going with its outer one.
 */
export function removeFrameFileAll(
  path: string,
  hash: string,
  indexes: readonly number[],
): FrameFileRemoveAll {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  let html = read.source
  const spans: InsertedSpan[] = []
  const remaps: Remap[] = []
  for (const index of outermost(read.source, indexes).toReversed()) {
    const size = subtreeSize(html, index)
    const removed = removeElement(html, index)
    if (!removed.ok) return removed
    html = removed.html
    spans.push(removed.span)
    remaps.push(takenOut(index, size))
  }
  if (!replaceFile(path, hash, html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(html),
    spans,
    remap: (index) =>
      remaps.reduce<number | null>(
        (at, remap) => (at === null ? null : remap(at)),
        index,
      ),
  }
}

export type FrameFileMove =
  | {
      readonly ok: true
      readonly hash: string
      /** The moved element's index in the file as written. */
      readonly index: number
      /** The moved element as it was written in its new gap, placed or not. */
      readonly span: MovedSpan
      /** The new parent's start tag, when a placement wrote `position: relative` on it. */
      readonly parent: ElementSpan | null
      readonly remap: Remap
    }
  | EditRefused

/**
 * Moves one element of a frame file into another gap, placing it there with
 * `place`, and refused as stale on a hash the file no longer has, since both
 * indices name nothing once the file moved.
 */
export function moveFrameFile(
  path: string,
  hash: string,
  index: number,
  placement: Placement,
  place?: PlaceInserted,
): FrameFileMove {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const moved = moveElement(read.source, index, placement)
  if (!moved.ok) return moved
  const placed = place?.(moved.html, moved.index)
  if (placed && !placed.ok) return placed
  const html = placed ? placed.html : moved.html
  const element = parseFrame(html).elements[moved.index]
  if (!element || !replaceFile(path, hash, html)) return stale(path)
  const { from, to } = moved.span
  return {
    ok: true,
    hash: contentHash(html),
    index: moved.index,
    span: { from, to: { ...to, markup: spanText(html, element, 'element') } },
    parent:
      placed && placed.spans.length > 1 ? (placed.spans[0] ?? null) : null,
    remap: carried(index, moved.index, subtreeSize(read.source, index)),
  }
}

/** A frame file and the hash its indices were read at. */
export interface FrameFileAt {
  readonly path: string
  readonly hash: string
}

type CrossedHalf<Side extends 'source' | 'target'> = Omit<
  Extract<Crossed, { ok: true }>[Side],
  'html'
> & { readonly hash: string }

export type FrameFileCross =
  | {
      readonly ok: true
      readonly source: CrossedHalf<'source'>
      readonly target: CrossedHalf<'target'>
    }
  | EditRefused

/**
 * Moves elements from one frame file into another, refusing either moved hash
 * as stale. The target is written first and put back on any failure before
 * the source's write, so neither file keeps half a move.
 */
export function moveFrameFileAcross(
  from: FrameFileAt,
  to: FrameFileAt,
  move: (source: string, target: string) => Crossed,
): FrameFileCross {
  const source = readSource(from.path)
  if (!source.ok) return source
  if (source.hash !== from.hash) return stale(from.path)
  const target = readSource(to.path)
  if (!target.ok) return target
  if (target.hash !== to.hash) return stale(to.path)
  const moved = move(source.source, target.source)
  if (!moved.ok) return moved
  const { html: left, ...taken } = moved.source
  const { html: landed, ...added } = moved.target
  const hash = contentHash(landed)
  if (!replaceFile(to.path, to.hash, landed)) return stale(to.path)
  const putBack = () => replaceFile(to.path, hash, target.source)
  try {
    if (!replaceFile(from.path, from.hash, left)) {
      putBack()
      return stale(from.path)
    }
  } catch (error) {
    putBack()
    throw error
  }
  return {
    ok: true,
    source: { ...taken, hash: contentHash(left) },
    target: { ...added, hash },
  }
}

export type FrameFilePlace =
  | {
      readonly ok: true
      readonly hash: string
      /** The parent's start tag first when it was written, then the element's. */
      readonly spans: readonly ElementSpan[]
      /** The sizes the placement wrote. */
      readonly sized: readonly PlacedSize[]
      /** Every element keeps its index, since a placement writes start tags alone. */
      readonly remap: Remap
    }
  | EditRefused

/**
 * Places one element at a spot or back in the flow, `facts` read from the
 * bytes `hash` names, so a parent's position never comes from another version.
 */
export function placeFrameFile(
  path: string,
  hash: string,
  index: number,
  spot: Spot | null,
  facts: readonly PlaceFacts[],
  drop: readonly PlacedSize[] = [],
  release: Release = {},
): FrameFilePlace {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const placed = placeElement(read.source, index, spot, facts, drop, release)
  if (!placed.ok) return placed
  if (!replaceFile(path, hash, placed.html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(placed.html),
    spans: placed.spans,
    sized: placed.sized,
    remap: identity,
  }
}

/** One element's placement in a batch, by its index in the bytes the batch was made from. */
export interface ElementPlace {
  readonly index: number
  readonly spot: Spot | null
  /** Back in flow, the sizes to drop. */
  readonly drop?: readonly PlacedSize[]
  /** Back in flow, what the placement froze on the parent and set on text. */
  readonly release?: Release
}

export type FrameFilePlaceAll =
  | {
      readonly ok: true
      readonly hash: string
      /** Every start tag written, in the order written, which one undo puts back together. */
      readonly spans: readonly ElementSpan[]
      /** The sizes each placement wrote, in the order sent. */
      readonly sized: readonly (readonly PlacedSize[])[]
      /** Every element keeps its index, since a placement writes start tags alone. */
      readonly remap: Remap
    }
  | EditRefused

/** Declarations one element takes ahead of a batch of placements, in the same write. */
export interface PlaceStyles {
  readonly index: number
  readonly declarations: readonly StyleDeclaration[]
}

/**
 * Places several elements as one write in file order, so a placed parent comes
 * first and no second span strands the undo. `styles` writes ahead of them.
 */
export function placeFrameFileAll(
  path: string,
  hash: string,
  places: readonly ElementPlace[],
  factsOf: (html: string) => readonly PlaceFacts[],
  styles?: PlaceStyles,
): FrameFilePlaceAll {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  let html = read.source
  const spans: ElementSpan[] = []
  if (styles) {
    const written = applyEdit(
      html,
      { index: styles.index },
      { kind: 'styles', declarations: styles.declarations },
    )
    if (!written.ok) return written
    html = written.html
    spans.push(written.span)
  }
  const sized = new Map<ElementPlace, readonly PlacedSize[]>()
  for (const place of places.toSorted((a, b) => a.index - b.index)) {
    const { index, spot, drop, release } = place
    const placed = placeElement(
      html,
      index,
      spot,
      factsOf(html),
      drop ?? [],
      release,
    )
    if (!placed.ok) return placed
    html = placed.html
    spans.push(...placed.spans)
    sized.set(place, placed.sized)
  }
  if (!replaceFile(path, hash, html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(html),
    spans: mergedTags(spans),
    sized: places.map((place) => sized.get(place) ?? []),
    remap: identity,
  }
}

/**
 * One span per start tag, from its first bytes to its last, since siblings
 * placed together each write their shared parent and the undo checks every
 * span against the file as the batch left it.
 */
function mergedTags(spans: readonly ElementSpan[]): ElementSpan[] {
  const merged: ElementSpan[] = []
  for (const span of spans) {
    const at = merged.findIndex(
      (held) => held.scope === span.scope && held.index === span.index,
    )
    const held = merged[at]
    if (held) merged[at] = { ...held, after: span.after }
    else merged.push(span)
  }
  return merged
}

export type FrameFileWrap =
  | {
      readonly ok: true
      readonly hash: string
      /** The container's index in the file as written. */
      readonly index: number
      /** Each member's index as written, in the order sent. */
      readonly members: readonly number[]
      /** The parent's whole element on both sides, which one undo puts back. */
      readonly span: ElementSpan
      readonly remap: Remap
    }
  | EditRefused

/**
 * Wraps siblings in one flow container, refused as stale on a moved hash, since
 * the indices name nothing once the file moved.
 */
export function wrapFrameFile(
  path: string,
  hash: string,
  indexes: readonly number[],
  flow: WrapFlow,
  spot: Pick<Spot, 'left' | 'top'> | null,
  facts: readonly PlaceFacts[],
): FrameFileWrap {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const wrapped = wrapElements(read.source, indexes, flow, spot, facts)
  if (!wrapped.ok) return wrapped
  if (!replaceFile(path, hash, wrapped.html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(wrapped.html),
    index: wrapped.index,
    members: wrapped.members,
    span: wrapped.span,
    remap: wrapped.remap,
  }
}

export type FrameFileUnwrap =
  | {
      readonly ok: true
      readonly hash: string
      /** Each former child's index as written, in file order. */
      readonly children: readonly number[]
      /** The parent's whole element on both sides, which one undo puts back. */
      readonly span: ElementSpan
      readonly remap: Remap
    }
  | EditRefused

/**
 * Puts a container's children in its place and drops it, each one `placing`
 * names standing where it says, refused as stale on a moved hash, since the
 * indices name nothing once the file moved.
 */
export function unwrapFrameFile(
  path: string,
  hash: string,
  index: number,
  facts: readonly PlaceFacts[] = [],
  placing?: Placing,
): FrameFileUnwrap {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const unwrapped = unwrapElement(read.source, index, facts, placing)
  if (!unwrapped.ok) return unwrapped
  if (!replaceFile(path, hash, unwrapped.html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(unwrapped.html),
    children: unwrapped.children,
    span: unwrapped.span,
    remap: unwrapped.remap,
  }
}

export type FrameFilePart =
  | {
      readonly ok: true
      /** The file's hash after the write, the one sent when nothing changed. */
      readonly hash: string
      /** The copy's index in the file as written. */
      readonly index: number
      /** The whole file on both sides, equal when nothing changed. */
      readonly before: string
      readonly after: string
      readonly remap: Remap
    }
  | EditRefused

/**
 * Writes one part of a copy as `writePartRule` does, refused as stale on a
 * moved hash, so a hand override never lands over a sheet an agent changed.
 */
export function writePartFrameFile(
  path: string,
  hash: string,
  index: number,
  part: string,
  change: PartChange,
): FrameFilePart {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const written = writePartRule(read.source, index, part, change)
  if (!written.ok) return written
  if (written.html !== read.source && !replaceFile(path, hash, written.html)) {
    return stale(path)
  }
  return {
    ok: true,
    hash: contentHash(written.html),
    index: written.index,
    before: read.source,
    after: written.html,
    remap: written.added === null ? identity : shiftedPast(written.added, 1),
  }
}

export type FrameFileRecolor =
  | {
      readonly ok: true
      /** The file's hash after the replace, the one sent when nothing stated the color inline. */
      readonly hash: string
      /** Each rewritten element's start tag, empty when nothing was written. */
      readonly spans: readonly ElementSpan[]
      /** Every element keeps its index, since a replace writes start tags alone. */
      readonly remap: Remap
    }
  | EditRefused

/**
 * Replaces a raw color with a token across a subtree, refused as stale on a
 * moved hash, so a retried replace lands once, and writing nothing when no
 * inline color is stated.
 */
export function recolorFrameFile(
  path: string,
  hash: string,
  root: number | undefined,
  recolor: Recolor,
): FrameFileRecolor {
  const read = readSource(path)
  if (!read.ok) return read
  if (read.hash !== hash) return stale(path)
  const recolored = recolorElements(read.source, root, recolor)
  if (!recolored.ok) return recolored
  if (recolored.spans.length === 0) {
    return { ok: true, hash, spans: [], remap: identity }
  }
  if (!replaceFile(path, hash, recolored.html)) return stale(path)
  return {
    ok: true,
    hash: contentHash(recolored.html),
    spans: recolored.spans,
    remap: identity,
  }
}

/** Elements written in at `at`, `size` of them with the descendants, push every later one on. */
function shiftedPast(at: number, size: number): Remap {
  return (index) => (index < at ? index : index + size)
}

/** Elements taken out from `at`, `size` of them, map to nothing and pull every later one back. */
function takenOut(at: number, size: number): Remap {
  return (index) => {
    if (index < at) return index
    return index < at + size ? null : index - size
  }
}

/** A subtree of `size` elements carried from `from` to `to`, both in document order. */
function carried(from: number, to: number, size: number): Remap {
  const out = takenOut(from, size)
  const into = shiftedPast(to, size)
  return (index) => {
    if (index >= from && index < from + size) return to + index - from
    const rest = out(index)
    return rest === null ? null : into(rest)
  }
}

/** The element at `index` with its descendants, which run on from it in document order. */
function subtreeSize(source: string, index: number): number {
  const element = parseFrame(source).elements[index]
  const count = (node: Element): number =>
    node.childNodes.reduce(
      (total, child) => (hasTag(child) ? total + count(child) : total),
      1,
    )
  return element ? count(element) : 1
}

/**
 * A frame file's text and hash. Bytes that do not survive a UTF-8 round trip
 * are refused, since decoding would rewrite every invalid byte.
 */
function readSource(
  path: string,
):
  | { readonly ok: true; readonly source: string; readonly hash: string }
  | EditRefused {
  const bytes = readFileSync(path)
  const source = bytes.toString('utf8')
  if (!Buffer.from(source, 'utf8').equals(bytes)) {
    return refuse(
      'invalid-utf8',
      `${basename(path)} is not valid UTF-8, so writing it back would change bytes outside the edit`,
    )
  }
  return { ok: true, source, hash: contentHash(bytes) }
}

/**
 * Replaces the file with `html` while it still holds the bytes `hash` names,
 * read again before the rename and each retry. Answers false, leaving the
 * newer bytes, when a write landed meanwhile.
 */
function replaceFile(path: string, hash: string, html: string): boolean {
  // A leading dot keeps the temporary file from reading as a frame.
  const temp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`)
  writeFileSync(temp, html)
  const unmoved = () => contentHash(readFileSync(path)) === hash
  try {
    if (unmoved() && renameOverSync(temp, path, { beforeRetry: unmoved })) {
      return true
    }
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
  rmSync(temp, { force: true })
  return false
}
