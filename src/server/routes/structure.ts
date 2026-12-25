import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Hono } from 'hono'
import { z } from 'zod'

import { resolveAsset } from '@/server/board/assets'
import {
  addFolder,
  membersOf,
  removeFolders,
  renameFolder,
} from '@/server/board/folders'
import {
  addFrame,
  deleteFrame,
  duplicateFrame,
  type HeightTarget,
  orderFrame,
  readFrame,
  renameFrame,
  setFrameDevice,
  setFrameFlag,
  setFrameKit,
  setFrameSpeakerNotes,
  setFrameTransition,
  setHeightModes,
  setLinkedWidths,
  type WidthsTarget,
} from '@/server/board/frames'
import {
  addPage,
  deletePage,
  duplicatePage,
  movePage,
  renamePage,
  setPageTransition,
} from '@/server/board/pages'
import { type HeldFrame, holdFrames, pasteFrames } from '@/server/board/paste'
import {
  addProject,
  deleteProject,
  duplicateProject,
  fileProjects,
  renameProject,
  retitleProject,
  setProjectRule,
} from '@/server/board/projects'
import {
  resolveFrameRef,
  resolvePageRef,
  resolveProject,
} from '@/server/board/refs'
import { listProjects, readPageOrder } from '@/server/board/scan'
import {
  addSection,
  deleteSection,
  deleteSections,
  renameSection,
} from '@/server/board/sections'
import { frameFrom } from '@/server/checks/frame-source'
import { RULES } from '@/server/checks/run'
import { frameKit, readSheets } from '@/server/checks/tokens'
import { refuseClaimed } from '@/server/claims/gate'
import {
  type HeldElements,
  holdElements,
  pasteElements,
} from '@/server/clipboard/elements'
import { contentHash } from '@/server/edit/address'
import type { EditRefused } from '@/server/edit/apply'
import {
  insertFrameFileAll,
  removeFrameFileAll,
} from '@/server/edit/frame-file'
import { assetTag, elementMarkup, VIEWER_SCRIPT } from '@/server/edit/insert'
import type { History, Step } from '@/server/history/stack'
import type { MeasureFrame } from '@/server/live/hug'
import { writeStarterSheet } from '@/server/look/starter'
import { ensureViewer } from '@/server/models/viewer'
import { followEdit, notesPath } from '@/server/notes/store'
import type { PlaceableKind } from '@/shared/asset-kinds'
import { START_PROJECT } from '@/shared/board-files'
import { FrameboardError } from '@/shared/errors'
import { ISLANDS, pageBox, POSES, topInset, TURNS } from '@/shared/frame-device'
import { FRAME_SIZE_NAMES, referenceHeight } from '@/shared/frame-sizes'
import { linkedBar, type LinkedWidth } from '@/shared/frame-widths'
import { nextFreeName } from '@/shared/names'
import { DIRECTIONS, TRANSITION_MS } from '@/shared/present-transition'
import type { InsertResult } from '@/shared/records/edit'
import { shapePaint } from '@/shared/shape-paint'
import {
  DEFAULT_LOOK,
  STARTER_ACCENTS,
  STARTER_FONTS,
  type StarterAccent,
  type StarterFont,
} from '@/shared/starter-tokens'

import { type Access, requireWriter } from '../access/guard'
import { answerRefusal, parseBody } from './envelope'
import type { FrameLook } from './frames'

const ref = z.string().min(1).max(1024)
const name = z.string().min(1).max(256)
const index = z.int().min(0)

const addSchema = z.object({ ref, index: index.optional() })
const duplicateSchema = z.object({ ref, name: name.optional() })
const renameSchema = z.object({ ref, name })
/** Any characters, since the folder takes a valid name made from it, and the verb refuses a title past its limit. */
const retitleSchema = z.object({ ref, title: z.string().max(1024) })
const moveSchema = z.object({ ref, index })
const deleteSchema = z.object({ ref })

/** More frames than any page holds, so a body cannot grow without bound. */
const refs = z.array(ref).min(1).max(1000)
const coordinate = z.int()
const frameAddSchema = z.object({
  ref,
  size: z.enum(FRAME_SIZE_NAMES).optional(),
  width: z.int().min(1).optional(),
  height: z.int().min(1).optional(),
  x: coordinate.optional(),
  y: coordinate.optional(),
  /** A file under the project's `assets/` the new frame holds, at the frame's size. */
  asset: z.string().min(1).max(1024).optional(),
})
const framesSchema = z.object({ refs })
const frameDuplicateSchema = z.object({
  refs,
  offset: z.object({ x: coordinate, y: coordinate }).optional(),
})
const frameHeightSchema = z.object({
  refs,
  mode: z.enum(['fixed', 'fit', 'scroll']),
  expected: z
    .record(
      ref,
      z.object({
        x: coordinate,
        y: coordinate,
        width: z.int().min(1),
        height: z.int().min(1),
      }),
    )
    .refine((boxes) => Object.keys(boxes).length <= 1000),
  heights: z
    .record(ref, z.int().min(1))
    .refine((heights) => Object.keys(heights).length <= 1000)
    .optional(),
})
const frameFitSchema = frameHeightSchema.pick({ refs: true, expected: true })

/** The box a fit or height write names for `ref`, refusing usage where it names none. */
function expectedOf<T>(expected: Readonly<Record<string, T>>, ref: string): T {
  const box = expected[ref]
  if (!box) {
    throw new FrameboardError(
      'usage',
      `The body gives ${ref} no expected box.`,
      { ref },
    )
  }
  return box
}
const hash = z.string().regex(/^[0-9a-f]{64}$/)
/** Elements of one frame, each by its index in the bytes `hash` names, held in place of frames. */
const elementsSchema = z.object({
  elements: z.array(z.object({ ref, hash, index })).min(1).max(1000),
})
const holdSchema = z.union([framesSchema, elementsSchema])
const pasteSchema = z.union([
  z.object({
    ref,
    at: z.object({ x: coordinate, y: coordinate }).optional(),
  }),
  /** Held elements land in a frame's gap, read in the bytes `hash` names. */
  z.object({
    into: z.object({ ref, hash, parent: index, before: index.nullable() }),
  }),
])
const frameDeviceSchema = z.object({
  refs,
  /** Absent leaves the device as it stands, but for naming a foldable, which shows it. */
  show: z.boolean().optional(),
  foldable: z.boolean().optional(),
  pose: z.enum(POSES).optional(),
  island: z.enum(ISLANDS).optional(),
  turn: z.enum(TURNS).optional(),
})
const linkedWidth = z.int().min(1)
/** More widths than any device list offers, so a body cannot grow without bound. */
const widthList = z.array(linkedWidth).max(64)
/**
 * The whole list of widths each frame also shows at, in draw order, an empty
 * list clearing it. `expected` holds each frame's list as the caller drew it,
 * keyed by the ref the body names.
 */
const frameWidthsSchema = z.object({
  refs,
  widths: widthList,
  expected: z
    .record(ref, widthList)
    .refine((lists) => Object.keys(lists).length <= 1000),
})
/** `name` is checked by the setters, which know the project's own transitions. */
const transition = z.object({
  name: z.string().min(1).max(64),
  direction: z.enum(DIRECTIONS).optional(),
  ms: z.int().min(TRANSITION_MS.min).max(TRANSITION_MS.max).optional(),
})
/** Null clears the page's transition, so its slides cut. */
const pageTransitionSchema = z.object({
  ref,
  transition: transition.nullable(),
})
/** Null clears each frame's override, so it takes its page's. */
const frameTransitionSchema = z.object({
  refs,
  transition: transition.nullable(),
})
/** Null clears each frame's kit, so it draws with the project's sheets alone. */
const frameKitSchema = z.object({ refs, kit: name.nullable() })
/**
 * Blank text clears the note, and the setter refuses one past its limit.
 * `expected` is the note the edit began from, so one an agent set since is kept.
 */
const frameSpeakerNotesSchema = z.object({
  ref,
  speakerNotes: z.string(),
  expected: z.string(),
})
const frameFlagSchema = z.object({
  refs,
  flag: z.enum(['hidden', 'locked', 'showOverflow']),
  on: z.boolean(),
})
const sectionBox = z.object({
  x: coordinate,
  y: coordinate,
  width: z.int().min(1),
  height: z.int().min(1),
})
const sectionAddSchema = z.object({
  page: ref,
  name: name.optional(),
  box: sectionBox,
})
const sectionRenameSchema = z.object({ page: ref, section: name, name })
/** One section as `section`, or several deleted as one undo step as `sections`, no more than any page holds. */
const sectionDeleteSchema = z.union([
  z.object({ page: ref, section: name }),
  z.object({ page: ref, sections: z.array(name).min(1).max(1000) }),
])
const projectAddSchema = z.object({
  name: name.optional(),
  /** The home folder the project starts filed in. */
  group: name.optional(),
})
const projectSchema = z.object({ ref })
/** More projects than any board holds, so a body cannot grow without bound. */
const projectRefs = z.array(ref).min(1).max(1000)
const projectGroupSchema = z.object({
  refs: projectRefs,
  group: name.nullable(),
})
/** A new folder, with the projects it starts with. */
const folderAddSchema = z.object({ name, refs: projectRefs.optional() })
const folderRenameSchema = z.object({ folder: name, name })
/** Folders to take away and the projects to delete with them, every other project in them staying and leaving its folder. */
const folderRemoveSchema = z.object({
  folders: z.array(name).min(1).max(1000),
  refs: projectRefs.optional(),
})
/** One project as `ref`, or several deleted as one undo step as `refs`. */
const projectDeleteSchema = z.union([
  projectSchema,
  z.object({ refs: projectRefs }),
])
const projectArchiveSchema = z.object({
  refs: projectRefs,
  archived: z.boolean(),
})
/**
 * A rule turned off is one a check declares. One turned on takes any id, so
 * one written by hand, or left by a rule since retired, can still come out.
 */
const projectRuleSchema = z.discriminatedUnion('off', [
  z.object({
    project: ref,
    rule: z.enum(RULES.map((rule) => rule.id) as [string, ...string[]]),
    off: z.literal(true),
  }),
  z.object({
    project: ref,
    rule: z.string().min(1).max(200),
    off: z.literal(false),
  }),
])
const projectTokensSchema = z.object({
  ref,
  accent: z
    .enum(Object.keys(STARTER_ACCENTS) as [StarterAccent])
    .default(DEFAULT_LOOK.accent),
  font: z
    .enum(Object.keys(STARTER_FONTS) as [StarterFont])
    .default(DEFAULT_LOOK.font),
})

/**
 * A new frame's bytes for an asset, an audio taking the width alone so its
 * frame hugs the player's height.
 */
function mediaMarkup(
  ref: string,
  path: string,
  kind: PlaceableKind,
  { width, height }: { width?: number; height?: number },
): string {
  const tag = assetTag(kind)
  if (width === undefined || (tag !== 'audio' && height === undefined)) {
    throw new FrameboardError(
      'usage',
      `A frame added with an asset takes the media's width${tag === 'audio' ? '' : ' and height'}.`,
      { ref, path },
    )
  }
  // An asset's markup reads neither the paint nor the font.
  return elementMarkup(
    { kind: 'asset', path, tag, width, height: height ?? 0 },
    shapePaint([]),
    '',
  )
}

/**
 * The board's structure writes, mirroring the CLI verbs, each one undo step
 * naming the page on either side, so an undo can follow a page it brings back.
 */
export function structureRoutes(
  root: string,
  access: Access,
  history: History,
  measure?: MeasureFrame,
  tokens: string | null = null,
  sheets?: FrameLook['sheets'],
): Hono {
  const app = new Hono()
  app.use('/api/page/*', requireWriter(access))
  app.use('/api/frame/*', requireWriter(access))
  app.use('/api/clipboard/*', requireWriter(access))
  app.use('/api/project/*', requireWriter(access))
  app.use('/api/folder/*', requireWriter(access))
  app.use('/api/section/*', requireWriter(access))
  const cwd = root

  /** Runs one verb with a fresh journal and records what it reported. */
  const recorded = async <T>(
    write: (journal: ReturnType<History['journal']>) => Promise<T>,
    describe: (result: T) => Promise<Pick<Step, 'page' | 'frames' | 'renamed'>>,
  ): Promise<T> => {
    const journal = history.journal()
    const result = await write(journal)
    history.record({
      id: journal.id,
      changes: journal.changes,
      ...(await describe(result)),
    })
    return result
  }

  // Only writes renaming, moving, or removing a held frame are refused up front.
  const refuseHeld = (refs: string[]) => refuseClaimed(root, refs, new Date())

  /** `refuseHeld` for frames as the body names them, read back to their canonical refs. */
  const refuseHeldFrames = async (frames: string[]) => {
    const records = await Promise.all(
      frames.map((frame) => readFrame(root, frame, { cwd })),
    )
    await refuseHeld(records.map((record) => record.ref))
  }

  const orderOf = async (project: string) =>
    (await readPageOrder(join(root, project))).pages

  app.post('/api/page/add', async (c) => {
    const body = await parseBody(c.req.raw, addSchema)
    const page = await recorded(
      (journal) => addPage(root, body.ref, { cwd, index: body.index, journal }),
      async (added) => {
        const [project] = added.ref.split('/')
        const order = await orderOf(project ?? '')
        const beside = order[added.index - 1] ?? order[added.index + 1]
        return {
          page: {
            before: beside === undefined ? null : `${project}/${beside}`,
            after: added.ref,
          },
          frames: [],
        }
      },
    )
    return c.json({ ok: true, data: page })
  })

  app.post('/api/page/duplicate', async (c) => {
    const body = await parseBody(c.req.raw, duplicateSchema)
    const source = await resolvePageRef(root, body.ref, { cwd })
    const page = await recorded(
      (journal) =>
        duplicatePage(root, body.ref, { cwd, name: body.name, journal }),
      async (copy) => ({
        page: { before: `${source.project}/${source.name}`, after: copy.ref },
        frames: [],
      }),
    )
    return c.json({ ok: true, data: page })
  })

  app.post('/api/page/rename', async (c) => {
    const body = await parseBody(c.req.raw, renameSchema)
    const source = await resolvePageRef(root, body.ref, { cwd })
    await refuseHeld([`${source.project}/${source.name}`])
    const page = await recorded(
      (journal) => renamePage(root, body.ref, body.name, { cwd, journal }),
      async (renamed) => ({
        page: {
          before: `${source.project}/${source.name}`,
          after: renamed.ref,
        },
        frames: [],
        renamed: {
          before: `${source.project}/${source.name}`,
          after: renamed.ref,
        },
      }),
    )
    return c.json({ ok: true, data: page })
  })

  app.post('/api/page/move', async (c) => {
    const body = await parseBody(c.req.raw, moveSchema)
    const page = await recorded(
      (journal) =>
        movePage(root, body.ref, { cwd, index: body.index, journal }),
      async () => ({ page: null, frames: [] }),
    )
    return c.json({ ok: true, data: page })
  })

  /** Sets or clears a page's slide transition as one step, leaving every frame file alone. */
  app.post('/api/page/transition', async (c) => {
    const body = await parseBody(c.req.raw, pageTransitionSchema)
    const page = await recorded(
      (journal) =>
        setPageTransition(root, body.ref, body.transition, { cwd, journal }),
      async () => ({ page: null, frames: [] }),
    )
    return c.json({ ok: true, data: page })
  })

  app.post('/api/page/delete', async (c) => {
    const body = await parseBody(c.req.raw, deleteSchema)
    const source = await resolvePageRef(root, body.ref, { cwd })
    await refuseHeld([`${source.project}/${source.name}`])
    const order = await orderOf(source.project)
    const at = order.indexOf(source.name)
    const beside = order[at + 1] ?? order[at - 1]
    const result = await recorded(
      (journal) => deletePage(root, body.ref, { cwd, journal }),
      async () => ({
        page: {
          before: `${source.project}/${source.name}`,
          after: beside === undefined ? null : `${source.project}/${beside}`,
        },
        frames: [],
      }),
    )
    return c.json({ ok: true, data: result })
  })

  /** A frame write stays on its page, so the board follows no page across it. */
  const onFrames = async (frames: string[]) => ({ page: null, frames })

  /** Refuses the whole write when any frame is locked, before anything is written. */
  const refuseLocked = async (frames: string[]) => {
    const records = await Promise.all(
      frames.map((frame) => readFrame(root, frame, { cwd })),
    )
    const locked = records.find((record) => record.locked)
    if (locked) {
      throw new FrameboardError('frame-locked', `${locked.ref} is locked.`, {
        ref: locked.ref,
      })
    }
  }

  /** Measures each target's content for a fit, and its width where `width` asks and no device shows. */
  const measureFits = async (targets: HeightTarget[], width: boolean) => {
    if (!measure) {
      throw new FrameboardError(
        'browser-not-found',
        "Fitting a frame needs the board server's browser, and none runs here.",
      )
    }
    for (const target of targets) {
      const frame = await readFrame(root, target.ref, { cwd })
      // A device's screen sets the frame's width, so only a bare frame hugs its content's.
      const hugWidth = width && frame.device === undefined
      // A phone's page stands inside its status bar or side strips, so the box holds the page and both.
      const page = pageBox(frame.box, frame.device, frame.turn)
      const content = await measure({ ...frame, hugWidth, box: page })
      // Measured here, since a fit writes no frame file and so queues no hug.
      const widths: LinkedWidth[] = []
      for (const { width: linkedWidth } of frame.widths) {
        const bar = linkedBar(frame, linkedWidth)
        const linked = await measure(frame, {
          width: linkedWidth,
          height: referenceHeight(linkedWidth) - bar,
        })
        widths.push({ width: linkedWidth, height: linked.height + bar })
      }
      target.measured = {
        height: content.height + topInset(frame.device, frame.turn),
        widths,
        ...(hugWidth ? { width: content.width } : {}),
      }
    }
  }

  /** Runs `write` on each frame in turn, under one journal, so the set undoes as one step. */
  const eachFrame = <T>(
    frames: string[],
    write: (
      frame: string,
      journal: ReturnType<History['journal']>,
    ) => Promise<T>,
    touched: (results: T[]) => string[],
  ) =>
    recorded(
      async (journal) => {
        const results: T[] = []
        for (const frame of frames) results.push(await write(frame, journal))
        return results
      },
      (results) => onFrames(touched(results)),
    )

  app.post('/api/frame/add', async (c) => {
    const body = await parseBody(c.req.raw, frameAddSchema)
    // A name an agent reserved is held, so its later file never overwrites this one.
    const target = await resolveFrameRef(root, body.ref, {
      cwd,
      allowMissing: true,
    })
    const targetRef = `${target.project}/${target.page}/${target.name}`
    await refuseHeld([targetRef])
    const { asset: path, ...placing } = body
    let media: string | undefined
    let head: string | undefined
    if (path !== undefined) {
      const asset = await resolveAsset(join(root, target.project), path)
      if (!asset.ok) {
        return c.json(
          {
            ok: false,
            error: {
              code: asset.code,
              message: asset.message,
              details: { ref: targetRef, path },
            },
          },
          409,
        )
      }
      media = mediaMarkup(targetRef, path, asset.kind, body)
      if (asset.kind === 'model') {
        await ensureViewer(join(root, target.project))
        head = VIEWER_SCRIPT
      }
    }
    const frame = await recorded(
      (journal) =>
        addFrame(root, body.ref, {
          ...placing,
          body: media,
          head,
          cwd,
          journal,
        }),
      (added) => onFrames([added.ref]),
    )
    return c.json({ ok: true, data: frame })
  })

  app.post('/api/frame/duplicate', async (c) => {
    const body = await parseBody(c.req.raw, frameDuplicateSchema)
    const copies = await eachFrame(
      body.refs,
      (frame, journal) =>
        duplicateFrame(root, frame, { cwd, journal, offset: body.offset }),
      (records) => records.map((record) => record.ref),
    )
    return c.json({ ok: true, data: copies })
  })

  app.post('/api/frame/rename', async (c) => {
    const body = await parseBody(c.req.raw, renameSchema)
    const source = await readFrame(root, body.ref, { cwd })
    await refuseHeld([
      source.ref,
      `${source.project}/${source.page}/${body.name}`,
    ])
    const frame = await recorded(
      (journal) => renameFrame(root, body.ref, body.name, { cwd, journal }),
      async (renamed) => ({
        ...(await onFrames([renamed.ref])),
        ...(renamed.ref === source.ref
          ? {}
          : { renamed: { before: source.ref, after: renamed.ref } }),
      }),
    )
    return c.json({ ok: true, data: frame })
  })

  app.post('/api/frame/order', async (c) => {
    const body = await parseBody(c.req.raw, moveSchema)
    const frame = await recorded(
      (journal) =>
        orderFrame(root, body.ref, { cwd, index: body.index, journal }),
      (ordered) => onFrames([ordered.ref]),
    )
    return c.json({ ok: true, data: frame })
  })

  app.post('/api/frame/flag', async (c) => {
    const body = await parseBody(c.req.raw, frameFlagSchema)
    const frames = await eachFrame(
      body.refs,
      (frame, journal) =>
        setFrameFlag(root, frame, body.flag, { cwd, on: body.on, journal }),
      (records) => records.map((record) => record.ref),
    )
    return c.json({ ok: true, data: frames })
  })

  /** Shows or hides each frame's device, names the foldable, folds it, or picks a phone's island, in one step, leaving every frame file alone. */
  app.post('/api/frame/device', async (c) => {
    const body = await parseBody(c.req.raw, frameDeviceSchema)
    const frames = await eachFrame(
      body.refs,
      (frame, journal) =>
        setFrameDevice(root, frame, body.show, {
          cwd,
          journal,
          foldable: body.foldable,
          pose: body.pose,
          island: body.island,
          turn: body.turn,
        }),
      (records) => records.map((record) => record.ref),
    )
    return c.json({ ok: true, data: frames })
  })

  // Compared to `expected` under the write's lock, so no agent's width is dropped.
  app.post('/api/frame/widths', async (c) => {
    const body = await parseBody(c.req.raw, frameWidthsSchema)
    const targets: WidthsTarget[] = body.refs.map((ref) => {
      const expected = body.expected[ref]
      if (!expected) {
        throw new FrameboardError(
          'usage',
          `The body gives ${ref} no expected widths.`,
          { ref },
        )
      }
      return { ref, expected }
    })
    await refuseLocked(body.refs)
    const frames = await recorded(
      (journal) =>
        setLinkedWidths(root, targets, body.widths, { cwd, journal }),
      (records) => onFrames(records.map((record) => record.ref)),
    )
    return c.json({ ok: true, data: frames })
  })

  /** Sets or clears each frame's transition override, in one step, leaving every frame file alone. */
  app.post('/api/frame/transition', async (c) => {
    const body = await parseBody(c.req.raw, frameTransitionSchema)
    const frames = await eachFrame(
      body.refs,
      (frame, journal) =>
        setFrameTransition(root, frame, body.transition, { cwd, journal }),
      (records) => records.map((record) => record.ref),
    )
    return c.json({ ok: true, data: frames })
  })

  /** Sets or clears the project kit each frame draws with, in one step, leaving every frame file alone. */
  app.post('/api/frame/kit', async (c) => {
    const body = await parseBody(c.req.raw, frameKitSchema)
    const frames = await eachFrame(
      body.refs,
      (frame, journal) => setFrameKit(root, frame, body.kit, { cwd, journal }),
      (records) => records.map((record) => record.ref),
    )
    return c.json({ ok: true, data: frames })
  })

  /** Sets or clears one frame's speaker note in one step, leaving its file alone. */
  app.post('/api/frame/speaker-notes', async (c) => {
    const body = await parseBody(c.req.raw, frameSpeakerNotesSchema)
    await refuseHeldFrames([body.ref])
    const [frame] = await eachFrame(
      [body.ref],
      (target, journal) =>
        setFrameSpeakerNotes(root, target, body.speakerNotes, {
          cwd,
          journal,
          expected: body.expected,
        }),
      (records) => records.map((record) => record.ref),
    )
    return c.json({ ok: true, data: frame })
  })

  // One step for every frame's height mode, refused whole on a moved `expected`.
  app.post('/api/frame/height', async (c) => {
    const body = await parseBody(c.req.raw, frameHeightSchema)
    if (body.heights && body.mode !== 'scroll') {
      throw new FrameboardError(
        'usage',
        `The body gives heights to a ${body.mode} write, which takes them only with scroll.`,
      )
    }
    const targets: HeightTarget[] = body.refs.map((ref) => {
      const expected = expectedOf(body.expected, ref)
      const height = body.heights?.[ref]
      return height === undefined
        ? { ref, expected }
        : { ref, expected, height }
    })
    await refuseLocked(body.refs)
    await refuseHeldFrames(body.refs)
    if (body.mode === 'fit') await measureFits(targets, false)
    const frames = await recorded(
      (journal) => setHeightModes(root, targets, body.mode, { cwd, journal }),
      (records) => onFrames(records.map((record) => record.ref)),
    )
    return c.json({ ok: true, data: frames })
  })

  // Resize to fit: one step hugging both axes, a shown device's width left alone.
  app.post('/api/frame/fit', async (c) => {
    const body = await parseBody(c.req.raw, frameFitSchema)
    const targets: HeightTarget[] = body.refs.map((ref) => ({
      ref,
      expected: expectedOf(body.expected, ref),
    }))
    await refuseLocked(body.refs)
    await refuseHeldFrames(body.refs)
    await measureFits(targets, true)
    const frames = await recorded(
      (journal) => setHeightModes(root, targets, 'fit', { cwd, journal }),
      (records) => onFrames(records.map((record) => record.ref)),
    )
    return c.json({ ok: true, data: frames })
  })

  app.post('/api/frame/delete', async (c) => {
    const body = await parseBody(c.req.raw, framesSchema)
    await refuseLocked(body.refs)
    await refuseHeldFrames(body.refs)
    const deleted = await eachFrame(
      body.refs,
      (frame, journal) => deleteFrame(root, frame, { cwd, journal }),
      (results) => results.map((result) => result.deleted),
    )
    return c.json({ ok: true, data: deleted })
  })

  // Held as bytes, so a paste never depends on the source surviving, and each copy replaces the other kind.
  let clipboard:
    | { kind: 'frames'; frames: HeldFrame[] }
    | { kind: 'elements'; elements: HeldElements }
    | null = null

  const heldAnswer = () => ({
    held:
      clipboard === null
        ? 0
        : clipboard.kind === 'frames'
          ? clipboard.frames.length
          : clipboard.elements.items.length,
    kind: clipboard?.kind ?? null,
  })

  /** The sheets the frame renders ahead of its own, as the frame route imports them. */
  const tokenSheets = (frame: Parameters<typeof frameKit>[0]) =>
    sheets
      ? readSheets(root, frame.project, sheets(frame.project), frameKit(frame))
      : []

  const refusedEdit = (refused: EditRefused, ref: string) =>
    new FrameboardError(
      refused.reason === 'stale-address' ? 'stale-address' : 'invalid-edit',
      refused.detail,
      { ref, reason: refused.reason },
    )

  /** Reads the named elements of one frame at the bytes they were named in. */
  const holdFrom = async (
    elements: z.infer<typeof elementsSchema>['elements'],
  ) => {
    const [first] = elements
    if (
      !first ||
      elements.some(
        (element) => element.ref !== first.ref || element.hash !== first.hash,
      )
    ) {
      throw new FrameboardError(
        'usage',
        'Elements are copied from one frame at a time.',
      )
    }
    const frame = await resolveFrameRef(root, first.ref, { cwd })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    const bytes = await readFile(frame.path)
    if (contentHash(bytes) !== first.hash) {
      throw new FrameboardError(
        'stale-address',
        `${frame.name} changed after these elements were selected, so nothing was held.`,
        { ref },
      )
    }
    const held = holdElements(
      frameFrom(frame, bytes.toString('utf8')),
      elements.map((element) => element.index),
      tokenSheets(frame),
    )
    if (!held.ok) throw refusedEdit(held, ref)
    return { frame, ref, hash: first.hash, held: held.held }
  }

  /** Carries a frame's notes across a write that moved its elements. */
  const follow = (
    frame: { project: string; page: string; name: string },
    before: string,
    after: string,
    remap: (index: number) => number | null,
  ) =>
    followEdit(
      notesPath(root, frame.project, frame.page),
      frame.name,
      before,
      after,
      remap,
    )

  app.post('/api/clipboard/copy', async (c) => {
    const body = await parseBody(c.req.raw, holdSchema)
    if ('elements' in body) {
      const { held } = await holdFrom(body.elements)
      clipboard = { kind: 'elements', elements: held }
    } else {
      clipboard = {
        kind: 'frames',
        frames: await holdFrames(root, body.refs, { cwd }),
      }
    }
    return c.json({ ok: true, data: heldAnswer() })
  })

  app.post('/api/clipboard/cut', async (c) => {
    const body = await parseBody(c.req.raw, holdSchema)
    if ('elements' in body) {
      const { frame, ref, hash, held } = await holdFrom(body.elements)
      await refuseHeld([ref])
      const result = removeFrameFileAll(
        frame.path,
        hash,
        held.items.map((item) => item.index),
      )
      if (!result.ok) throw refusedEdit(result, ref)
      const journal = history.journal()
      journal.deletedElements(frame.path, ref, result.spans)
      history.record({
        id: journal.id,
        changes: journal.changes,
        page: null,
        frames: [ref],
      })
      await follow(frame, hash, result.hash, result.remap)
      clipboard = { kind: 'elements', elements: held }
      return c.json({
        ok: true,
        data: { ...heldAnswer(), ref, hash: result.hash },
      })
    }
    await refuseLocked(body.refs)
    await refuseHeldFrames(body.refs)
    const held = await holdFrames(root, body.refs, { cwd })
    await eachFrame(
      body.refs,
      (frame, journal) => deleteFrame(root, frame, { cwd, journal }),
      (results) => results.map((result) => result.deleted),
    )
    clipboard = { kind: 'frames', frames: held }
    return c.json({ ok: true, data: heldAnswer() })
  })

  /** Lands the held elements in a frame of their own project as one step. */
  const pasteInto = async (
    into: { ref: string; hash: string; parent: number; before: number | null },
    held: HeldElements,
  ): Promise<InsertResult> => {
    const frame = await resolveFrameRef(root, into.ref, { cwd })
    const ref = `${frame.project}/${frame.page}/${frame.name}`
    if (frame.project !== held.project) {
      throw new FrameboardError(
        'invalid-edit',
        `Elements paste into a frame of ${held.project}, whose assets and components they name, so nothing was written.`,
        { ref },
      )
    }
    await refuseHeld([ref])
    await refuseLocked([ref])
    let scripted = false
    const result = insertFrameFileAll(frame.path, into.hash, (source) => {
      const pasted = pasteElements(
        source,
        held,
        { parent: into.parent, before: into.before },
        {
          target: (html) => frameFrom(frame, html),
          sheets: tokenSheets(frame),
        },
      )
      if (!pasted.ok) return pasted
      scripted = pasted.target.scripted
      return { ok: true, ...pasted.target }
    })
    if (!result.ok) throw refusedEdit(result, ref)
    if (scripted) await ensureViewer(join(root, frame.project))
    const journal = history.journal()
    journal.insertedElements(frame.path, ref, result.spans)
    for (const tag of result.tags) journal.element(frame.path, ref, tag)
    history.record({
      id: journal.id,
      changes: journal.changes,
      page: null,
      frames: [ref],
    })
    await follow(frame, into.hash, result.hash, result.remap)
    return {
      ref,
      index: result.indexes.at(-1) ?? 0,
      indexes: [...result.indexes],
      hash: result.hash,
    }
  }

  app.post('/api/clipboard/paste', async (c) => {
    const body = await parseBody(c.req.raw, pasteSchema)
    const held = clipboard
    if (held === null) {
      throw new FrameboardError('usage', 'There is nothing to paste.')
    }
    if ('into' in body) {
      if (held.kind !== 'elements') {
        throw new FrameboardError(
          'usage',
          'The clipboard holds frames, so they paste onto a page.',
        )
      }
      return c.json({
        ok: true,
        data: await pasteInto(body.into, held.elements),
      })
    }
    if (held.kind !== 'frames') {
      throw new FrameboardError(
        'usage',
        'The clipboard holds elements, so they paste into a frame.',
      )
    }
    const frames = await recorded(
      (journal) =>
        pasteFrames(root, body.ref, held.frames, {
          cwd,
          journal,
          at: body.at,
        }),
      (pasted) => onFrames(pasted.map((frame) => frame.ref)),
    )
    return c.json({ ok: true, data: frames })
  })

  // A section write moves no frame file or box, so no claim refuses it.
  app.post('/api/section/add', async (c) => {
    const body = await parseBody(c.req.raw, sectionAddSchema)
    const section = await recorded(
      (journal) =>
        addSection(root, body.page, {
          cwd,
          name: body.name,
          box: body.box,
          journal,
        }),
      () => onFrames([]),
    )
    return c.json({ ok: true, data: section })
  })

  app.post('/api/section/rename', async (c) => {
    const body = await parseBody(c.req.raw, sectionRenameSchema)
    const section = await recorded(
      (journal) =>
        renameSection(root, body.page, body.section, body.name, {
          cwd,
          journal,
        }),
      () => onFrames([]),
    )
    return c.json({ ok: true, data: section })
  })

  app.post('/api/section/delete', async (c) => {
    const body = await parseBody(c.req.raw, sectionDeleteSchema)
    const result = await recorded<{ deleted: string | string[] }>(
      (journal) =>
        'section' in body
          ? deleteSection(root, body.page, body.section, { cwd, journal })
          : deleteSections(root, body.page, body.sections, { cwd, journal }),
      () => onFrames([]),
    )
    return c.json({ ok: true, data: result })
  })

  /** A project write leaves the board on home, so it follows no page or frame. */
  const onHome = async () => ({ page: null, frames: [] })

  app.post('/api/project/add', async (c) => {
    const body = await parseBody(c.req.raw, projectAddSchema)
    const projectName =
      body.name ?? nextFreeName(START_PROJECT, await listProjects(root))
    const project = await recorded(
      (journal) =>
        addProject(root, projectName, new Date(), {
          journal,
          group: body.group,
        }),
      onHome,
    )
    return c.json({ ok: true, data: project })
  })

  app.post('/api/project/rename', async (c) => {
    const body = await parseBody(c.req.raw, renameSchema)
    const source = await resolveProject(root, body.ref)
    await refuseHeld([source.name])
    const project = await recorded(
      (journal) => renameProject(root, body.ref, body.name, { journal }),
      async (renamed) => ({
        ...(await onHome()),
        renamed: { before: source.name, after: renamed.name },
      }),
    )
    return c.json({ ok: true, data: project })
  })

  app.post('/api/project/title', async (c) => {
    const body = await parseBody(c.req.raw, retitleSchema)
    const source = await resolveProject(root, body.ref)
    await refuseHeld([source.name])
    const project = await recorded(
      (journal) => retitleProject(root, body.ref, body.title, { journal }),
      async (retitled) => ({
        ...(await onHome()),
        ...(retitled.name === source.name
          ? {}
          : { renamed: { before: source.name, after: retitled.name } }),
      }),
    )
    return c.json({ ok: true, data: project })
  })

  app.post('/api/project/duplicate', async (c) => {
    const body = await parseBody(c.req.raw, projectSchema)
    const project = await recorded(
      (journal) => duplicateProject(root, body.ref, new Date(), { journal }),
      onHome,
    )
    return c.json({ ok: true, data: project })
  })

  /** Refuses a filing of any project another session holds, as rename does, before anything is written. */
  const refuseHeldProjects = async (refs: string[]) => {
    const projects = await Promise.all(
      refs.map((project) => resolveProject(root, project)),
    )
    await refuseHeld(projects.map((project) => project.name))
  }

  /** Files the named projects in one folder, a null group taking them out of theirs. */
  app.post('/api/project/group', async (c) => {
    const body = await parseBody(c.req.raw, projectGroupSchema)
    await refuseHeldProjects(body.refs)
    const projects = await recorded(
      (journal) =>
        fileProjects(root, body.refs, { group: body.group }, { journal }),
      onHome,
    )
    return c.json({ ok: true, data: projects })
  })

  app.post('/api/folder/add', async (c) => {
    const body = await parseBody(c.req.raw, folderAddSchema)
    await refuseHeldProjects(body.refs ?? [])
    const folder = await recorded(
      (journal) => addFolder(root, body.name, body.refs, { journal }),
      onHome,
    )
    return c.json({ ok: true, data: folder })
  })

  app.post('/api/folder/rename', async (c) => {
    const body = await parseBody(c.req.raw, folderRenameSchema)
    await refuseHeldProjects(await membersOf(root, [body.folder]))
    const folder = await recorded(
      (journal) => renameFolder(root, body.folder, body.name, { journal }),
      onHome,
    )
    return c.json({ ok: true, data: folder })
  })

  app.post('/api/folder/remove', async (c) => {
    const body = await parseBody(c.req.raw, folderRemoveSchema)
    await refuseHeldProjects([
      ...(await membersOf(root, body.folders)),
      ...(body.refs ?? []),
    ])
    const result = await recorded(
      (journal) => removeFolders(root, body.folders, body.refs, { journal }),
      onHome,
    )
    return c.json({ ok: true, data: result })
  })

  /** Moves the named projects into home's Archived section, or back out of it. */
  app.post('/api/project/archive', async (c) => {
    const body = await parseBody(c.req.raw, projectArchiveSchema)
    await refuseHeldProjects(body.refs)
    const projects = await recorded(
      (journal) =>
        fileProjects(root, body.refs, { archived: body.archived }, { journal }),
      onHome,
    )
    return c.json({ ok: true, data: projects })
  })

  // Waits on no claim, since it writes `project.json` alone under its lock.
  app.post('/api/project/rule', async (c) => {
    const body = await parseBody(c.req.raw, projectRuleSchema)
    const rules = await recorded(
      (journal) =>
        setProjectRule(root, body.project, body.rule, body.off, { journal }),
      onHome,
    )
    return c.json({ ok: true, data: rules })
  })

  /** Creates the project's `tokens.css` from a preset, refusing where any sheet already reaches it. */
  app.post('/api/project/tokens', async (c) => {
    const body = await parseBody(c.req.raw, projectTokensSchema)
    const sheet = await recorded(
      (journal) =>
        writeStarterSheet(
          root,
          body.ref,
          { accent: body.accent, font: body.font },
          { tokens, journal },
        ),
      onHome,
    )
    return c.json({ ok: true, data: sheet })
  })

  app.post('/api/project/delete', async (c) => {
    const body = await parseBody(c.req.raw, projectDeleteSchema)
    if ('ref' in body) {
      await refuseHeld([(await resolveProject(root, body.ref)).name])
      const result = await recorded(
        (journal) => deleteProject(root, body.ref, { journal }),
        onHome,
      )
      return c.json({ ok: true, data: result })
    }
    const refs = [...new Set(body.refs)]
    await refuseHeldProjects(refs)
    // One journal, in turn, so Undo brings the whole set back as one step.
    const deleted = await recorded(async (journal) => {
      const names: string[] = []
      for (const project of refs) {
        names.push((await deleteProject(root, project, { journal })).deleted)
      }
      return names
    }, onHome)
    return c.json({ ok: true, data: { deleted } })
  })

  app.onError(answerRefusal)

  return app
}
