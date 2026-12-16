import { toast } from '@/client/components/ui/toast'
import { onFramePort } from '@/client/live/frame-url'
import { writeBoard } from '@/client/live/write'
import { ASSETS_FOLDER } from '@/shared/board-files'
import { COMPONENTS_FOLDER } from '@/shared/components'
import type {
  BoardComponentList,
  ComponentAddResult,
  CopyFacts,
  MainEditResult,
  MainFacts,
} from '@/shared/records/components'
import { type Theme, THEME_QUERY } from '@/shared/theme'

import { sendElement, type WriteDeps } from '../inspector/element/write'
import { frameInView, placeElement } from '../place/write'
import {
  type ElementKey,
  type SelectionStore,
  selectionStore,
} from '../selection'

type Read<T> = { ok: true; data: T } | { ok: false }

/** Reads a route answering the board's envelope, null on any refusal or a failed request. */
async function read<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(path)
    const body = (await response.json()) as Read<T>
    return body.ok ? body.data : null
  } catch {
    return null
  }
}

/** A project's components with their variants, slots, and the frames holding a copy. */
export function fetchComponents(
  project: string,
): Promise<BoardComponentList | null> {
  return read(`/api/components?${new URLSearchParams({ project })}`)
}

/** What one element of a frame copies, null for an element that is no copy. */
export function fetchCopy(
  ref: string,
  index: number,
): Promise<CopyFacts | null> {
  return read(
    `/api/components/copy?${new URLSearchParams({ ref, index: String(index) })}`,
  )
}

/** One main's elements and variants as the main view edits them. */
export function fetchMain(
  project: string,
  name: string,
): Promise<MainFacts | null> {
  return read(`/api/components/main?${new URLSearchParams({ project, name })}`)
}

export interface CreateComponent {
  ref: string
  index: number
  hash: string
  name: string
}

/** Makes a main of one element and swaps a copy into its place, throwing the server's refusal. */
export function createComponent(
  body: CreateComponent,
): Promise<ComponentAddResult> {
  return writeBoard<ComponentAddResult>('/api/components/create', body)
}

/** One change to an element of a main, as `POST /api/components/edit` takes it. */
export type MainChange =
  | { kind: 'style'; property: string; value: string }
  | { kind: 'text'; value: string }
  /** The part names the element takes, each separated by spaces, none dropping them. */
  | { kind: 'part'; value: string }

export interface EditMain {
  project: string
  name: string
  index: number
  hash: string
  change: MainChange
}

/** Writes one element of a main, throwing the server's refusal. */
export function editMain(body: EditMain): Promise<MainEditResult> {
  return writeBoard<MainEditResult>('/api/components/edit', body)
}

/** One change to a part of a copy, as `POST /api/components/part` takes it, a blank value dropping its declaration. */
export type PartChange =
  | { kind: 'style'; property: string; value: string }
  | { kind: 'clear' }

/** Writes one part of a copy into its frame's sheet and answers whether it was written, a refusal shown as a toast. */
export function writePart(
  page: string,
  copy: ElementKey,
  part: string,
  change: PartChange,
  deps?: WriteDeps,
): Promise<boolean> {
  return sendElement(
    page,
    copy,
    { path: '/api/components/part', body: { part, change } },
    deps,
  )
}

/**
 * Where the frame port serves a main as its surface, a live copy of each
 * variant, null until the frame origin is settled. `version` names the reload.
 */
export function mainSurfaceUrl(
  origin: string | null,
  project: string,
  name: string,
  theme: Theme,
  version = 0,
): string | null {
  const query = new URLSearchParams({
    main: '1',
    [THEME_QUERY]: theme,
    v: String(version),
  })
  return onFramePort(
    `/frames/${encodeURIComponent(project)}/${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/${encodeURIComponent(name)}.html?${query}`,
    origin,
  )
}

export interface PlaceCopyDeps {
  selection?: SelectionStore
  /** Places the copy at a board point of the frame, `placeElement` in the app. */
  place?: typeof placeElement
  /** The frame's record and its part in view, `frameInView` in the app. */
  inView?: (ref: string) => ReturnType<typeof frameInView>
  /** Says why nothing was placed, a toast by default. */
  notify?: (refusal: { title: string; description: string }) => void
}

/**
 * Places a copy of `name` at the center of the one selected frame's part in
 * view, free there, or in the flow where flex or grid lays it out. Says why
 * and places nothing while no one frame is selected or it is out of view.
 */
export async function placeCopy(
  name: string,
  {
    selection = selectionStore,
    place = placeElement,
    inView = frameInView,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
  }: PlaceCopyDeps = {},
): Promise<ElementKey | null> {
  const { page, frames, element } = selection.getState()
  const ref = element?.frame ?? (frames.length === 1 ? frames[0] : undefined)
  const shown = ref === undefined ? null : inView(ref)
  if (page === null || !shown) {
    notify({
      title: 'Nothing placed',
      description: `Select one frame on screen to place ${name} in.`,
    })
    return null
  }
  const { frame, part } = shown
  const at = { x: part.x + part.width / 2, y: part.y + part.height / 2 }
  return place(document, page, [frame], at, 'component', { component: name })
}
