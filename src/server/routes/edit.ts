import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { resolveAsset } from '@/server/board/assets'
import {
  layoutAt,
  readFrame as readBoardFrame,
  withLayouts,
} from '@/server/board/frames'
import { resolveFrameRef } from '@/server/board/refs'
import {
  frameFrom,
  type FrameTarget,
  readFrame,
  type Sheet,
} from '@/server/checks/frame-source'
import { frameKit, readSheets } from '@/server/checks/tokens'
import { refuseClaimed } from '@/server/claims/gate'
import { readClaims } from '@/server/claims/store'
import { mainPath } from '@/server/components/mains'
import { contentHash } from '@/server/edit/address'
import { applyEdit } from '@/server/edit/apply'
import { elementPlaceFacts } from '@/server/edit/elements'
import {
  editFrameFile,
  editFrameFileAll,
  extractFrameFile,
  insertFrameFile,
  insertFrameFileAll,
  moveFrameFile,
  moveFrameFileAcross,
  placeFrameFile,
  placeFrameFileAll,
  type PlaceInserted,
  recolorFrameFile,
  type Remap,
  removeFrameFile,
  removeFrameFileAll,
  unwrapFrameFile,
  wrapFrameFile,
} from '@/server/edit/frame-file'
import { mayShow } from '@/server/edit/hide'
import {
  assetTag,
  centerInShape,
  copyElements,
  copyMarkup,
  elementMarkup,
  type InsertKind,
  type Placement,
  TEXT_SIZE,
  textFont,
} from '@/server/edit/insert'
import { keptReading, mirrorsAbove, UPRIGHT } from '@/server/edit/mirror'
import { type CrossingItem, moveAcross } from '@/server/edit/move'
import { placeElement, standInFlow } from '@/server/edit/place'
import type { History } from '@/server/history/stack'
import { styleValue } from '@/server/look/colors'
import { readTokenTable } from '@/server/look/token-table'
import { ensureViewer } from '@/server/models/viewer'
import { followEdit, notesPath } from '@/server/notes/store'
import { FRAME_EXTENSION } from '@/shared/board-files'
import { isComponentName } from '@/shared/components'
import { FrameboardError } from '@/shared/errors'
import type { Mirrored } from '@/shared/frame-bridge/live-element'
import { VIEWER_TAG } from '@/shared/model-viewer'
import { elementFrameName, nextFreeName } from '@/shared/names'
import {
  centeredSchema,
  type EditResult,
  type ExtractResult,
  type InsertResult,
  type MoveResult,
  placedSizeSchema,
  type PlaceResult,
  type RecolorResult,
  type RemoveResult,
  type UnwrapResult,
  type WrapResult,
} from '@/shared/records/edit'
import { shapePaint } from '@/shared/shape-paint'

import { type Access, requireWriter } from '../access/guard'
import { answerRefusal, parseBody } from './envelope'
import type { FrameLook } from './frames'

// Bounds the body alone. The writer refuses a value past its own limit as `invalid-edit`.
const value = z.string().max(10_000)
const name = z.string().min(1).max(256)
/** A dragged shape's side in CSS pixels. */
const side = z.int().min(1).max(10_000)
/** A spot in CSS pixels, bounded well past any frame. */
const offset = z.number().min(-100_000).max(100_000)

/** How many elements one batch names, well past any selection a hand makes. */
const BATCH = 1024

// A plain union, since the two attribute members share a kind. Both are
// strict, so a body naming `value` and `remove` together is refused rather
// than read as whichever member parses first.
const changeSchema = z.union([
  z.object({ kind: z.literal('style'), property: name, value }),
  z.strictObject({ kind: z.literal('attribute'), name, value }),
  z.strictObject({
    kind: z.literal('attribute'),
    name,
    remove: z.literal(true),
  }),
  z.object({ kind: z.literal('class'), name, on: z.boolean() }),
  z.object({
    kind: z.literal('text'),
    value,
    run: z.int().min(0).optional(),
  }),
  z.object({
    kind: z.literal('styles'),
    declarations: z.array(z.object({ property: name, value })).max(16),
  }),
])

const hiddenSchema = z.object({
  kind: z.literal('hidden'),
  value: z.boolean(),
})

const editSchema = z.union([
  z.object({
    ref: z.string().min(1).max(1024),
    index: z.int().min(0),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    change: changeSchema,
  }),
  z.object({
    ref: z.string().min(1).max(1024),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    edits: z
      .array(
        z.object({
          index: z.int().min(0),
          change: z.union([changeSchema, hiddenSchema]),
        }),
      )
      .min(1)
      .max(BATCH),
  }),
])

/** Where an element lands out of the flow, in CSS pixels against the box it counts from, and the size it rendered at. */
const spotShape = z.object({
  left: offset,
  top: offset,
  width: side.optional(),
  height: side.optional(),
  /** For text alone, how it keeps its lines once placed. */
  line: z.enum(['nowrap', 'wrap']).optional(),
  /** Writes the size over a rule stating `auto` or a percentage too, as a drag does, so the element keeps the size it drew. */
  pin: z.boolean().optional(),
})

/** A spot read off a gap that chose it on its own. */
const landingSpot = spotShape.extend({
  /** Joins the flow at the gap instead when placing would move another element anchored above the parent. */
  orFlow: z.boolean().optional(),
})

const insertOneSchema = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  parent: z.int().min(0),
  before: z.int().min(0).nullable(),
  element: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('text'),
      /** The `font-size` it states, left out to take its frame's own. */
      size: z.string().regex(TEXT_SIZE).max(128).optional(),
    }),
    z.object({
      kind: z.literal('rectangle'),
      width: side.optional(),
      height: side.optional(),
    }),
    z.object({
      kind: z.literal('ellipse'),
      width: side.optional(),
      height: side.optional(),
    }),
    z.object({ kind: z.literal('divider'), vertical: z.boolean() }),
    z.object({
      kind: z.literal('asset'),
      path: z.string().min(1).max(1024),
      width: side,
      height: side,
    }),
    z.object({ kind: z.literal('component'), name: z.string().min(1).max(64) }),
    /** A copy of the frame's own element at this index in the bytes `hash` names, an Alt drag's drop. */
    z.object({ kind: z.literal('copy'), index: z.int().min(0) }),
  ]),
  /** Where the element lands out of the flow, against the box it counts from, else it joins the flow at the gap. */
  at: landingSpot.optional(),
})

/** Copies of the frame's own elements at these indices in the bytes `hash` names, each landing in its original's parent. */
const insertCopiesSchema = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  element: z.object({
    kind: z.literal('copies'),
    items: z
      .array(
        z.object({
          index: z.int().min(0),
          /** Where the copy lands out of the flow, else it lands in the flow right after its original. */
          at: z.object({ left: offset, top: offset }).optional(),
        }),
      )
      .min(1)
      .max(BATCH),
  }),
})

const insertSchema = z.union([insertOneSchema, insertCopiesSchema])

const removeSchema = z.union([
  z.object({
    ref: z.string().min(1).max(1024),
    index: z.int().min(0),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    /** The centering the element's insert answered, taken back in the same step where the shape still states it. */
    uncenter: centeredSchema.optional(),
    /** The step the insert of an element never used answered, which goes with this one where the frame reads as it did before both. */
    step: z.int().min(0).optional(),
  }),
  z.object({
    ref: z.string().min(1).max(1024),
    indexes: z.array(z.int().min(0)).min(1).max(BATCH),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
  }),
])

const extractSchema = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  index: z.int().min(0),
  /** Where the new frame stands, its size holding until the frame is measured. */
  box: z.object({ x: z.int(), y: z.int(), width: side, height: side }),
})

const moveFields = {
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The gap's container, and the child it goes before, in `to`'s frame when the move crosses into one. */
  parent: z.int().min(0),
  before: z.int().min(0).nullable(),
}

/** Another frame of the page a move lands in, at the bytes the gap was read from. */
const otherFrame = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
})

const moveSchema = z.union([
  z.object({
    ...moveFields,
    items: z
      .array(z.object({ index: z.int().min(0), at: landingSpot.optional() }))
      .min(1)
      .max(BATCH),
    to: otherFrame,
  }),
  z.object({
    ...moveFields,
    index: z.int().min(0),
    /** Where it lands out of the flow in its own frame, last in `parent` whatever `before` names. Left out, it joins the flow at the gap. */
    spot: spotShape.optional(),
    to: otherFrame.extend({ at: landingSpot.optional() }).optional(),
  }),
])

const spotFields = {
  spot: spotShape
    .extend({
      /** Deprecated and ignored, since a placement no longer freezes its parent, and removed once the board stops sending it. */
      parent: z
        .object({
          width: z.number().positive().max(10_000).optional(),
          height: z.number().positive().max(10_000).optional(),
        })
        .optional(),
    })
    .nullable(),
  /** Back in flow, the sizes to drop, being ones a placement wrote that nothing changed since. */
  drop: z.array(placedSizeSchema).max(2).optional(),
  /** Back in flow, what a placement froze on the parent and set on text. Deprecated now that nothing freezes, and removed once the board stops sending it. */
  release: z
    .object({
      parent: z
        .object({
          width: z.string().max(32).optional(),
          height: z.string().max(32).optional(),
        })
        .optional(),
      line: z.literal('nowrap').optional(),
    })
    .optional(),
}

const placeSchema = z.union([
  z.object({
    ref: z.string().min(1).max(1024),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    index: z.int().min(0),
    ...spotFields,
  }),
  z.object({
    ref: z.string().min(1).max(1024),
    hash: z.string().regex(/^[0-9a-f]{64}$/),
    places: z
      .array(z.object({ index: z.int().min(0), ...spotFields }))
      .min(1)
      .max(BATCH),
    /** Declarations written on one element ahead of the placements, in the same step, such as a container leaving flex. */
    styles: z
      .object({
        index: z.int().min(0),
        declarations: z.array(z.object({ property: name, value })).max(16),
      })
      .optional(),
  }),
])

const wrapSchema = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The sibling elements to wrap, by their index in the bytes `hash` names. */
  indexes: z.array(z.int().min(0)).min(1).max(BATCH),
  flow: z.object({
    direction: z.enum(['row', 'column']),
    gap: z.number().min(0).max(10_000),
  }),
  /** Where the container sits when every member was placed freely, null to sit in the flow. */
  spot: z.object({ left: offset, top: offset }).nullable(),
})

const unwrapSchema = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The container to remove, by its index in the bytes `hash` names. */
  index: z.int().min(0),
  /** Where its children stand with it gone, by their index in the same bytes. A child left out joins the flow. */
  places: z
    .array(spotShape.extend({ index: z.int().min(0) }))
    .max(BATCH)
    .optional(),
})

const recolorSchema = z.object({
  ref: z.string().min(1).max(1024),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The selected element, whose subtree the replace covers, or none for the whole frame. */
  index: z.int().min(0).optional(),
  /** A raw color as Selection colors lists it, never a token. */
  from: z.object({
    value: z
      .string()
      .min(1)
      .max(200)
      .refine((written) => styleValue(written).token === null, {
        message: 'from is a raw color, not a token',
      }),
    percent: z.int().min(0).max(100),
  }),
  /** A color token's custom property, with its leading `--`. */
  to: z.string().regex(/^--[\w-]+$/),
})

/** The source a frame held under a hash an agent's write replaced, or null when none is kept. */
export type SettledVersion = (
  ref: string,
  hash: string,
) => Promise<string | null>

/**
 * The hand element writes, each naming the rendered `hash` and recording one
 * undo step, a batch refused whole. An insert takes a kind, never markup.
 */
export function editRoutes(
  root: string,
  access: Access,
  history: History,
  version?: SettledVersion,
  sheets?: FrameLook['sheets'],
): Hono {
  const app = new Hono()

  /** Carries the frame's notes from `before` to `after`, a write that changed no byte carrying none. */
  const follow = (
    frame: { project: string; page: string; name: string },
    before: string,
    after: string,
    remap: Remap,
  ): Promise<void> =>
    before === after
      ? Promise.resolve()
      : followEdit(
          notesPath(root, frame.project, frame.page),
          frame.name,
          before,
          after,
          remap,
        )

  app.post('/api/frames/edit', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, editSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    // The lookup waits on the scan turn, so an edit on the file's own hash skips it.
    const moved = contentHash(await readFile(frame.path)) !== body.hash
    const was = moved ? ((await version?.(ref, body.hash)) ?? null) : null
    if ('edits' in body) {
      const result = editFrameFileAll(
        frame.path,
        body.hash,
        body.edits,
        (hash) => (hash === body.hash ? was : null),
        (html, index) =>
          mayShow(frameFrom(frame, html), tokenSheets(frame), index),
      )
      if (!result.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: result.reason,
              message: result.detail,
              details: {
                ref,
                ...('moved' in result ? { moved: result.moved } : {}),
              },
            },
          },
          409,
        )
      }
      // Edits that leave the bytes as they were record nothing to undo.
      const written = result.spans.filter((span) => span.before !== span.after)
      if (written.length > 0) {
        const journal = history.journal()
        for (const span of written) journal.element(frame.path, ref, span)
        history.recordWords({
          id: journal.id,
          changes: journal.changes,
          page: null,
          frames: [ref],
        })
      }
      await follow(frame, result.from, result.hash, result.remap)
      const data: EditResult = {
        ref,
        index: result.indexes.at(-1) ?? 0,
        indexes: [...result.indexes],
        hash: result.hash,
        from: result.from,
      }
      return c.json({ ok: true, data })
    }
    const result = editFrameFile(
      frame.path,
      { index: body.index, hash: body.hash },
      body.change,
      (hash) => (hash === body.hash ? was : null),
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: {
              ref,
              index: body.index,
              ...('moved' in result ? { moved: result.moved } : {}),
            },
          },
        },
        409,
      )
    }
    // An edit that leaves the bytes as they were records nothing to undo.
    if (result.span.before !== result.span.after) {
      const journal = history.journal()
      journal.element(frame.path, ref, result.span)
      history.recordWords({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [ref],
      })
    }
    await follow(frame, result.from, result.hash, result.remap)
    const data: EditResult = {
      ref,
      index: result.index,
      hash: result.hash,
      from: result.from,
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/insert', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, insertSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    const tokens = sheets
      ? readTokenTable(root, sheets(frame.project)).tokens
      : []
    if (!('parent' in body)) {
      const result = insertFrameFileAll(frame.path, body.hash, (source) =>
        copyElements(source, body.element.items, (html, index, at) =>
          placeElement(
            html,
            index,
            at,
            elementPlaceFacts(frameFrom(frame, html), tokenSheets(frame)),
          ),
        ),
      )
      if (!result.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: result.reason,
              message: result.detail,
              details: { ref },
            },
          },
          409,
        )
      }
      const journal = history.journal()
      journal.insertedElements(frame.path, ref, result.spans)
      for (const tag of result.tags) journal.element(frame.path, ref, tag)
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [ref],
      })
      await follow(frame, body.hash, result.hash, result.remap)
      const data: InsertResult = {
        ref,
        index: result.indexes.at(-1) ?? 0,
        indexes: [...result.indexes],
        hash: result.hash,
      }
      return c.json({ ok: true, data })
    }
    let element: InsertKind | null = null
    let copied: string | null = null
    if (body.element.kind === 'copy') {
      // Read at the bytes the write goes from, since another version's bytes never land.
      const read = copyMarkup(readFrame(frame).html, body.element.index)
      if (!read.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: read.reason,
              message: read.detail,
              details: { ref, index: body.element.index },
            },
          },
          409,
        )
      }
      copied = read.markup
    } else if (body.element.kind === 'component') {
      const { name } = body.element
      if (
        !isComponentName(name) ||
        !existsSync(mainPath(join(root, frame.project), name))
      ) {
        return c.json(
          {
            ok: false,
            error: {
              code: 'component-not-found',
              message: `${frame.project} has no component ${name}.`,
              details: { ref, name },
            },
          },
          404,
        )
      }
      element = { kind: 'component', name }
    } else if (body.element.kind !== 'asset') {
      element = body.element
    } else {
      const asset = await resolveAsset(
        join(root, frame.project),
        body.element.path,
      )
      if (!asset.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: asset.code,
              message: asset.message,
              details: { ref, path: body.element.path },
            },
          },
          409,
        )
      }
      element = { ...body.element, tag: assetTag(asset.kind) }
    }
    const viewer = element?.kind === 'asset' && element.tag === VIEWER_TAG
    // Ahead of the frame's write, so the script its head links is never missing.
    if (viewer) await ensureViewer(join(root, frame.project))
    const { at } = body
    // A copy of a text reads as its original does, and a new one the right way round.
    const was =
      body.element.kind === 'copy'
        ? mirrorsOver(frame, body.element.index)
        : UPRIGHT
    // A free element lands last in its parent, so it stacks over every older sibling, and only a flow insert keeps the gap.
    const insert = (place?: PlaceInserted, free = false) =>
      insertFrameFile(
        frame.path,
        body.hash,
        { parent: body.parent, before: free ? null : body.before },
        copied ??
          (element
            ? elementMarkup(element, shapePaint(tokens), textFont(tokens))
            : ''),
        reading(frame, was, place),
        viewer,
      )
    const placed =
      at &&
      insert((html, index) => {
        // A paragraph's own margin would push it off the point it was placed at.
        const bare =
          element?.kind === 'text'
            ? applyEdit(
                html,
                { index },
                { kind: 'style', property: 'margin', value: '0' },
              )
            : { ok: true as const, html }
        if (!bare.ok) return bare
        const facts = elementPlaceFacts(
          frameFrom(frame, bare.html),
          tokenSheets(frame),
        )
        return placeElement(bare.html, index, at, facts)
      }, true)
    // A refused placement wrote nothing, so the flow insert goes from the same bytes.
    const result =
      !placed ||
      (!placed.ok && placed.reason === 'reanchors-descendant' && at.orFlow)
        ? insert(element?.kind === 'text' ? centerInShape : undefined)
        : placed
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, parent: body.parent },
          },
        },
        409,
      )
    }
    const journal = history.journal()
    journal.inserted(frame.path, ref, result.span)
    if (result.parent) journal.element(frame.path, ref, result.parent)
    const isText = element?.kind === 'text'
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref],
      ...(isText ? { placedOn: body.hash } : {}),
    })
    await follow(frame, body.hash, result.hash, result.remap)
    const data: InsertResult = {
      ref,
      index: result.index,
      hash: result.hash,
      ...(isText && result.centered ? { centered: result.centered } : {}),
      ...(isText ? { step: journal.id } : {}),
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/remove', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, removeSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    if ('indexes' in body) {
      const result = removeFrameFileAll(frame.path, body.hash, body.indexes)
      if (!result.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: result.reason,
              message: result.detail,
              details: { ref },
            },
          },
          409,
        )
      }
      const journal = history.journal()
      journal.deletedElements(frame.path, ref, result.spans)
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [ref],
      })
      await follow(frame, body.hash, result.hash, result.remap)
      const data: RemoveResult = { ref, hash: result.hash }
      return c.json({ ok: true, data })
    }
    const result = removeFrameFile(
      frame.path,
      body.hash,
      body.index,
      body.uncenter,
      body.step === undefined ? undefined : history.placedOn(body.step),
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, index: body.index },
          },
        },
        409,
      )
    }
    const journal = history.journal()
    journal.deletedElement(frame.path, ref, result.span, result.shape)
    const removal = {
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref],
    }
    if (body.step === undefined) history.record(removal)
    else history.recordUnused(removal, body.step, result.hash)
    await follow(frame, body.hash, result.hash, result.remap)
    const data: RemoveResult = { ref, hash: result.hash }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/extract', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, extractSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const pageRef = `${frame.project}/${frame.page}`
    const ref = `${pageRef}/${frame.name}`
    const now = new Date()
    await refuseClaimed(root, [ref], now)
    // A name an agent reserved is held, so its later file never overwrites this one.
    const reserved = (await readClaims(root, now)).flatMap((claim) =>
      claim.frame.startsWith(`${pageRef}/`)
        ? [claim.frame.slice(pageRef.length + 1)]
        : [],
    )
    const page = dirname(frame.path)
    const journal = history.journal()
    const was = mirrorsOver(frame, body.index)
    let name = ''
    const result = await withLayouts(
      [page],
      async (layouts) => {
        const layout = layoutAt(layouts, page)
        const { kit } = layout.placement(frame.name)
        const taken = [
          ...layout.names,
          ...Object.keys(layout.file.frames),
          ...reserved,
        ]
        const extracted = await extractFrameFile(
          frame.path,
          body.hash,
          body.index,
          (element) => {
            name = nextFreeName(
              elementFrameName(element.name, element.tagName),
              taken,
            )
            const stood = standInFlow(
              element.frame,
              element.index,
              elementPlaceFacts(
                frameFrom(frame, element.frame),
                tokenSheets(frame),
              ),
            )
            if (!stood.ok) return stood
            const read = keptReading(stood.html, element.index, was, (html) =>
              elementPlaceFacts(frameFrom(frame, html), tokenSheets(frame)),
            )
            if (!read.ok) return read
            const path = join(page, `${name}${FRAME_EXTENSION}`)
            return { ok: true, path, html: read.html }
          },
          (path) => journal.created(path),
        )
        if (!extracted.ok) return extracted
        journal.deletedElement(frame.path, ref, extracted.span)
        layout.names = [...layout.names, name].sort()
        layout.set(name, {
          box: body.box,
          order: layout.topOrder(),
          hidden: false,
          locked: false,
          hugWidth: true,
          hugHeight: true,
          scroll: false,
          widths: [],
          placed: true,
          // The kit's sheets load from the layout, so the copied head alone would drop them.
          ...(kit ? { kit } : {}),
        })
        layout.renumber()
        return extracted
      },
      journal,
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, index: body.index },
          },
        },
        409,
      )
    }
    const own = `${pageRef}/${name}`
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref, own],
    })
    await follow(frame, body.hash, result.hash, result.remap)
    const data: ExtractResult = { ref, hash: result.hash, frame: own }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/move', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, moveSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    if ('items' in body) return moveBetween(c, frame, body, body.items, body.to)
    if (body.to) {
      const { at, ...to } = body.to
      const item = { index: body.index, ...(at ? { at } : {}) }
      return moveBetween(c, frame, body, [item], to)
    }
    const { spot } = body
    const factsOf = (html: string) =>
      elementPlaceFacts(frameFrom(frame, html), tokenSheets(frame))
    const result = moveFrameFile(
      frame.path,
      body.hash,
      body.index,
      // A free element lands last in its parent, so it stacks over every older sibling, as an insert does.
      { parent: body.parent, before: spot ? null : body.before },
      reading(
        frame,
        mirrorsOver(frame, body.index),
        spot &&
          ((html, index) => placeElement(html, index, spot, factsOf(html))),
      ),
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, index: body.index, parent: body.parent },
          },
        },
        409,
      )
    }
    const journal = history.journal()
    journal.relocated(frame.path, ref, result.span, result.parent ?? undefined)
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref],
    })
    await follow(frame, body.hash, result.hash, result.remap)
    const data: MoveResult = { ref, index: result.index, hash: result.hash }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/place', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, placeSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    if ('places' in body) {
      const result = placeFrameFileAll(
        frame.path,
        body.hash,
        body.places.map(({ index, spot, drop, release }) => ({
          index,
          spot,
          drop: spot ? [] : (drop ?? []),
          release: spot ? {} : (release ?? {}),
        })),
        (html) => elementPlaceFacts(frameFrom(frame, html), tokenSheets(frame)),
        body.styles,
      )
      if (!result.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: result.reason,
              message: result.detail,
              details: { ref },
            },
          },
          409,
        )
      }
      const written = result.spans.filter((span) => span.before !== span.after)
      if (written.length > 0) {
        const journal = history.journal()
        for (const span of written) journal.element(frame.path, ref, span)
        history.record({
          id: journal.id,
          changes: journal.changes,
          page: null,
          frames: [ref],
        })
      }
      await follow(frame, body.hash, result.hash, result.remap)
      const placed = body.places.map(({ index }, at) => ({
        index,
        sized: [...(result.sized[at] ?? [])],
      }))
      const data: PlaceResult = {
        ref,
        index: placed.at(-1)?.index ?? 0,
        hash: result.hash,
        sized: placed.at(-1)?.sized ?? [],
        placed,
      }
      return c.json({ ok: true, data })
    }
    const source = readFrame(frame)
    // Facts read from other bytes than the hash names would pick the wrong tags.
    const facts =
      contentHash(source.html) === body.hash
        ? elementPlaceFacts(source, tokenSheets(frame))
        : []
    const result = placeFrameFile(
      frame.path,
      body.hash,
      body.index,
      body.spot,
      facts,
      body.spot ? [] : (body.drop ?? []),
      body.spot ? {} : (body.release ?? {}),
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, index: body.index },
          },
        },
        409,
      )
    }
    const written = result.spans.filter((span) => span.before !== span.after)
    if (written.length > 0) {
      const journal = history.journal()
      for (const span of written) journal.element(frame.path, ref, span)
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [ref],
      })
    }
    await follow(frame, body.hash, result.hash, result.remap)
    const data: PlaceResult = {
      ref,
      index: body.index,
      hash: result.hash,
      sized: [...result.sized],
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/wrap', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, wrapSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    const source = readFrame(frame)
    // Facts read from other bytes than the hash names would pick the wrong tags.
    const facts =
      contentHash(source.html) === body.hash
        ? elementPlaceFacts(source, tokenSheets(frame))
        : []
    const result = wrapFrameFile(
      frame.path,
      body.hash,
      body.indexes,
      body.flow,
      body.spot,
      facts,
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, indexes: body.indexes },
          },
        },
        409,
      )
    }
    const journal = history.journal()
    journal.element(frame.path, ref, result.span)
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref],
    })
    await follow(frame, body.hash, result.hash, result.remap)
    const data: WrapResult = {
      ref,
      index: result.index,
      members: [...result.members],
      hash: result.hash,
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/unwrap', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, unwrapSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    const source = readFrame(frame)
    // Facts read from other bytes than the hash names would pick the wrong tags.
    const facts =
      contentHash(source.html) === body.hash
        ? elementPlaceFacts(source, tokenSheets(frame))
        : []
    const { places } = body
    const result = unwrapFrameFile(
      frame.path,
      body.hash,
      body.index,
      facts,
      places?.length
        ? {
            places,
            factsOf: (html) =>
              elementPlaceFacts(frameFrom(frame, html), tokenSheets(frame)),
          }
        : undefined,
    )
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, index: body.index },
          },
        },
        409,
      )
    }
    const journal = history.journal()
    journal.element(frame.path, ref, result.span)
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref],
    })
    await follow(frame, body.hash, result.hash, result.remap)
    const data: UnwrapResult = {
      ref,
      children: [...result.children],
      hash: result.hash,
    }
    return c.json({ ok: true, data })
  })

  app.post('/api/frames/recolor', requireWriter(access), async (c) => {
    const body = await parseBody(c.req.raw, recolorSchema)
    const frame = await resolveFrameRef(root, body.ref, { cwd: root })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    await refuseClaimed(root, [ref], new Date())
    const tokens = sheets
      ? readTokenTable(root, sheets(frame.project)).tokens
      : []
    if (!tokens.some((row) => row.group === 'color' && row.name === body.to)) {
      return c.json(
        {
          ok: false,
          error: {
            code: 'unknown-token',
            message: `${body.to} is not one of ${frame.project}'s color tokens, so nothing was written`,
            details: { ref, to: body.to },
          },
        },
        409,
      )
    }
    const result = recolorFrameFile(frame.path, body.hash, body.index, {
      from: body.from,
      token: body.to,
    })
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          error: {
            code: result.reason,
            message: result.detail,
            details: { ref, index: body.index ?? null },
          },
        },
        409,
      )
    }
    if (result.spans.length > 0) {
      const journal = history.journal()
      for (const span of result.spans) journal.element(frame.path, ref, span)
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [ref],
      })
    }
    await follow(frame, body.hash, result.hash, result.remap)
    const data: RecolorResult = {
      ref,
      hash: result.hash,
      count: result.spans.length,
    }
    return c.json({ ok: true, data })
  })

  /** Moves elements of `frame` into another frame of its page as one step across both files. */
  const moveBetween = async (
    c: Context,
    frame: Awaited<ReturnType<typeof resolveFrameRef>>,
    { hash, parent, before }: { hash: string } & Placement,
    items: readonly CrossingItem[],
    to: { ref: string; hash: string },
  ) => {
    const pageRef = `${frame.project}/${frame.page}`
    const ref = `${pageRef}/${frame.name}`
    const other = await resolveFrameRef(root, to.ref, { cwd: root })
    const own = `${other.project}/${other.page}/${other.name}`
    const refused = (code: string, message: string) =>
      c.json(
        {
          ok: false,
          error: { code, message, details: { ref, to: own, parent } },
        },
        409,
      )
    if (!own.startsWith(`${pageRef}/`) || own === ref) {
      return refused(
        'invalid-container',
        'an element moves to another frame of its own page, so nothing was written',
      )
    }
    await refuseClaimed(root, [own], new Date())
    const { locked } = await readBoardFrame(root, own, { cwd: root })
    if (locked) {
      throw new FrameboardError('frame-locked', `${own} is locked.`, {
        ref: own,
      })
    }
    const result = moveFrameFileAcross(
      { path: frame.path, hash },
      { path: other.path, hash: to.hash },
      (source, target) =>
        moveAcross(
          source,
          target,
          items,
          { parent, before },
          {
            source: frameFrom(frame, source),
            target: (html) => frameFrom(other, html),
            sheets: tokenSheets(other),
          },
        ),
    )
    if (!result.ok) return refused(result.reason, result.detail)
    const { source, target } = result
    if (target.scripted) await ensureViewer(join(root, frame.project))
    const journal = history.journal()
    journal.deletedElements(frame.path, ref, source.spans)
    journal.insertedElements(other.path, own, target.spans)
    for (const tag of target.tags) journal.element(other.path, own, tag)
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref, own],
    })
    await follow(frame, hash, source.hash, source.remap)
    await follow(other, to.hash, target.hash, target.remap)
    const data: MoveResult = {
      ref,
      index: target.indexes.at(-1) ?? 0,
      hash: source.hash,
      to: { ref: own, hash: target.hash, indexes: [...target.indexes] },
    }
    return c.json({ ok: true, data })
  }

  /** The sheets the frame renders with ahead of its own, as the frame route imports them. */
  const tokenSheets = (frame: FrameTarget): Sheet[] =>
    sheets
      ? readSheets(root, frame.project, sheets(frame.project), frameKit(frame))
      : []

  /** The axes a frame's element draws mirrored on by what holds it, as its file now reads. */
  const mirrorsOver = (frame: FrameTarget, index: number): Mirrored => {
    const source = readFrame(frame)
    return mirrorsAbove(
      source.html,
      index,
      elementPlaceFacts(source, tokenSheets(frame)),
    )
  }

  /** `place`, with a text it lands written to read as it did under `was`. */
  const reading =
    (frame: FrameTarget, was: Mirrored, place?: PlaceInserted): PlaceInserted =>
    (html, index) => {
      const placed = place?.(html, index) ?? {
        ok: true as const,
        html,
        spans: [],
        sized: [],
      }
      if (!placed.ok) return placed
      const read = keptReading(placed.html, index, was, (written) =>
        elementPlaceFacts(frameFrom(frame, written), tokenSheets(frame)),
      )
      return read.ok ? { ...placed, html: read.html } : read
    }

  app.onError(answerRefusal)

  return app
}
