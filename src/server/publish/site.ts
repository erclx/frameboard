import type { Dirent } from 'node:fs'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path'

import type { Hono } from 'hono'

import { scanBoard } from '@/server/board/scan'
import { listTransitions, ownKeyframes } from '@/server/board/transitions'
import { boardSheetPath } from '@/server/checks/tokens'
import { BRIDGE_URL } from '@/server/look/inject'
import { BOARD_SHEET_URL } from '@/server/routes/frames'
import { servedFrames } from '@/server/routes/look'
import { COMPONENT_SCRIPT } from '@/shared/components'
import { FrameboardError } from '@/shared/errors'
import { FACES_URL } from '@/shared/faces'
import { FONT_SHEET } from '@/shared/fonts'
import {
  PUBLISHED_META,
  PUBLISHED_THUMBNAILS,
  PUBLISHED_TRANSITIONS,
  publishedTransitionsPath,
  SNAPSHOT_PATH,
} from '@/shared/publish'
import type { TransitionKeyframesList } from '@/shared/records/assets'
import type { ListResult, ProjectRecord } from '@/shared/records/list'
import type {
  PublishedSnapshot,
  PublishResult,
  PublishWarning,
} from '@/shared/records/publish'
import { version } from '@/shared/version'

import { limitWarnings, type WrittenFile } from './limits'
import { inlineSheet } from './sheet'

/** The top-level names a publish writes beside the client's own. */
const OWN_ENTRIES = [
  'frames',
  'frameboard',
  PUBLISHED_THUMBNAILS.slice(1),
  PUBLISHED_TRANSITIONS.slice(1),
]

/** Home's thumbnails as `publish` hands them to the writer, one stamp map per theme. */
export interface PublishedThumbnails {
  stamps: PublishedSnapshot['thumbnails']
  warnings: PublishWarning[]
}

export interface PublishOptions {
  /** The realpath of the board folder. */
  root: string
  /** The absolute folder the copy is written into. */
  out: string
  /** The projects to publish by folder name, every project when empty. */
  projects: readonly string[]
  /** The built client, holding its `index.html`. */
  clientDir: string
  /** The folder holding the faces every frame imports. */
  facesDir: string
  /** Whether to remove what the copy writes from a folder already holding it. */
  clean?: boolean
  /**
   * Writes home's thumbnails of `board` under `write`, answering their stamps.
   * Absent, home draws its placeholders.
   */
  thumbnails?: (
    board: ListResult,
    write: (path: string, bytes: Uint8Array) => Promise<void>,
  ) => Promise<PublishedThumbnails>
}

/**
 * Writes a static view-only copy of the named projects into `out` through the
 * frame routes, with no `404.html`, so a host answers a board route with the
 * client.
 */
export async function publishSite(
  options: PublishOptions,
): Promise<PublishResult> {
  const { root, out, clientDir, facesDir } = options
  assertApart(root, out)
  const scanned = await scanBoard(root)
  const board = pickProjects(scanned, options.projects)
  await prepareOut(out, clientDir, options.clean ?? false)

  const written: WrittenFile[] = []
  const warnings: PublishWarning[] = []
  const write = async (path: string, bytes: Uint8Array) => {
    const file = join(out, ...path.split('/'))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, bytes)
    written.push({ path, bytes: bytes.byteLength })
  }
  const routes = servedFrames(root, { facesDir }).routes

  // The client first, so nothing it holds can stand over a frame.
  await copyClient(clientDir, write)
  for (const project of board.projects) {
    await copyProject(root, project.name, routes, write, warnings)
    await copyTransitions(root, project.name, write)
  }
  await copyLook(root, facesDir, routes, write, warnings)

  const thumbnails = options.thumbnails
    ? await options.thumbnails(board, write)
    : { stamps: { light: {}, dark: {} }, warnings: [] }
  warnings.push(...thumbnails.warnings)

  const snapshot: PublishedSnapshot = {
    board: relativeBoard(board),
    thumbnails: thumbnails.stamps,
  }
  await write(
    SNAPSHOT_PATH.slice(1),
    new TextEncoder().encode(`${JSON.stringify(snapshot)}\n`),
  )
  warnings.push(...limitWarnings(written))

  return {
    out,
    projects: board.projects.map(({ name }) => name),
    frames: board.projects
      .flatMap((project) => project.pages)
      .reduce((sum, page) => sum + page.frames.length, 0),
    files: written.length,
    bytes: written.reduce((sum, file) => sum + file.bytes, 0),
    warnings,
  }
}

/** Refuses an output folder that holds the board or sits inside it, which a clean would reach. */
function assertApart(root: string, out: string): void {
  const inside = (parent: string, child: string) => {
    const path = relative(parent, child)
    return path === '' || (!path.startsWith('..') && !isAbsolute(path))
  }
  if (inside(root, out) || inside(out, root)) {
    throw new FrameboardError(
      'usage',
      `Publish into a folder apart from the board at ${root}, since the board would read a copy inside it as a project.`,
      { out, root },
    )
  }
}

function pickProjects(board: ListResult, names: readonly string[]): ListResult {
  if (names.length === 0) return board
  const wanted = new Set(names)
  return {
    ...board,
    projects: board.projects.filter(({ name }) => wanted.has(name)),
  }
}

/**
 * Makes `out` ready to write, refusing a folder holding anything unless told
 * to clean it, and then removing only the entries the copy writes, so a file
 * the developer keeps there, such as a host's config, stays.
 */
async function prepareOut(
  out: string,
  clientDir: string,
  clean: boolean,
): Promise<void> {
  const held = await readdir(out).catch((error: unknown) => {
    if (isCode(error, 'ENOENT')) return null
    if (isCode(error, 'ENOTDIR')) {
      throw new FrameboardError('usage', `${out} is a file, not a folder.`, {
        out,
      })
    }
    throw error
  })
  if (held === null || held.length === 0) {
    await mkdir(out, { recursive: true })
    return
  }
  if (!clean) {
    throw new FrameboardError(
      'out-not-empty',
      `${out} already holds files. Pass --clean to replace what a publish writes there, or name an empty folder.`,
      { out, entries: held.toSorted() },
    )
  }
  const own = new Set([
    ...(await readdir(clientDir)),
    ...OWN_ENTRIES,
    SNAPSHOT_PATH.slice(1),
  ])
  await Promise.all(
    held
      .filter((name) => own.has(name))
      .map((name) => rm(join(out, name), { recursive: true, force: true })),
  )
}

/** Copies the built client, its page carrying the marker that turns its static mode on. */
async function copyClient(
  clientDir: string,
  write: (path: string, bytes: Uint8Array) => Promise<void>,
): Promise<void> {
  for (const path of await filesUnder(clientDir)) {
    const bytes = new Uint8Array(await readFile(join(clientDir, ...path)))
    const name = path.join('/')
    await write(name, name === 'index.html' ? withMarker(bytes) : bytes)
  }
}

function withMarker(page: Uint8Array): Uint8Array {
  const html = new TextDecoder().decode(page)
  const marked = html.replace(
    /<head>/i,
    `<head>\n    <meta name="${PUBLISHED_META}" content="1" />`,
  )
  return new TextEncoder().encode(marked)
}

/**
 * Copies every file of a project the frame routes serve, each frame as the route renders it with its sheets and bridge,
 * every sheet with its imports made servable, and the font sheet and component script where the project holds fonts or a main.
 */
async function copyProject(
  root: string,
  project: string,
  routes: Hono,
  write: (path: string, bytes: Uint8Array) => Promise<void>,
  warnings: PublishWarning[],
): Promise<void> {
  const dir = join(root, project)
  const files = await filesUnder(dir)
  // The route builds these from the installed fonts and the mains, held as a file or not.
  const built = [FONT_SHEET, COMPONENT_SCRIPT].filter(
    (name) => !files.some((path) => path.length === 1 && path[0] === name),
  )
  const paths = [...files, ...built.map((name) => [name])]
  for (const path of paths) {
    const url = `/frames/${[project, ...path].map(encodeURIComponent).join('/')}`
    const bytes = await served(routes, url)
    if (bytes === null) continue
    const file = join(dir, ...path)
    const name = ['frames', project, ...path].join('/')
    const isSheet =
      extname(file).toLowerCase() === '.css' &&
      !(path.length === 1 && path[0] === FONT_SHEET)
    await write(
      name,
      isSheet
        ? await servableSheet(bytes, file, name, warnings, (imported) =>
            imported.startsWith(dir + sep),
          )
        : bytes,
    )
  }
}

/**
 * Writes a project's own transitions as the transitions route answers them,
 * since present mode reads them from a server a static host lacks.
 */
async function copyTransitions(
  root: string,
  project: string,
  write: (path: string, bytes: Uint8Array) => Promise<void>,
): Promise<void> {
  const held = await listTransitions(join(root, project))
  if (held.length === 0) return
  const data: TransitionKeyframesList = {
    transitions: held.map((transition) => ({
      name: transition.name,
      css: ownKeyframes(project, transition),
    })),
  }
  const path = decodeURIComponent(publishedTransitionsPath(project).slice(1))
  await write(
    path,
    new TextEncoder().encode(JSON.stringify({ ok: true, data })),
  )
}

/** Copies the board's token sheet, the bridge, and every face under the running release. */
async function copyLook(
  root: string,
  facesDir: string,
  routes: Hono,
  write: (path: string, bytes: Uint8Array) => Promise<void>,
  warnings: PublishWarning[],
): Promise<void> {
  const sheet = await served(routes, BOARD_SHEET_URL)
  const sheetFile = boardSheetPath(root)
  if (sheet !== null && sheetFile !== null) {
    const name = BOARD_SHEET_URL.slice(1)
    await write(name, await servableSheet(sheet, sheetFile, name, warnings))
  }
  const bridge = await served(routes, BRIDGE_URL)
  if (bridge !== null) await write(BRIDGE_URL.slice(1), bridge)

  const release = `${FACES_URL}/v${version}`
  for (const path of await filesUnder(facesDir)) {
    const url = `${release}/${path.map(encodeURIComponent).join('/')}`
    const bytes = await served(routes, url)
    if (bytes !== null)
      await write(`${release.slice(1)}/${path.join('/')}`, bytes)
  }
}

async function servableSheet(
  bytes: Uint8Array,
  file: string,
  name: string,
  warnings: PublishWarning[],
  keep?: (imported: string) => boolean,
): Promise<Uint8Array> {
  const { css, dropped } = await inlineSheet(
    new TextDecoder().decode(bytes),
    file,
    keep,
  )
  for (const target of dropped) {
    warnings.push({
      code: 'import-dropped',
      path: name,
      message: `${name} imports ${target}, which resolves to no file, so the copy leaves the import out.`,
    })
  }
  return dropped.length === 0 && css === new TextDecoder().decode(bytes)
    ? bytes
    : new TextEncoder().encode(css)
}

/** The bytes a route answers for `url`, or null for anything but a whole file. */
async function served(routes: Hono, url: string): Promise<Uint8Array | null> {
  const response = await routes.fetch(new Request(`http://publish${url}`))
  if (response.status !== 200) return null
  return new Uint8Array(await response.arrayBuffer())
}

/** Every file below `dir` as path segments, sorted, skipping dot-named entries. */
async function filesUnder(dir: string): Promise<string[][]> {
  const found: string[][] = []
  const walk = async (segments: string[]) => {
    let entries: Dirent[]
    try {
      entries = await readdir(join(dir, ...segments), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.toSorted((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.name.startsWith('.')) continue
      const path = [...segments, entry.name]
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile() || (await isFileLink(join(dir, ...path)))) {
        found.push(path)
      }
    }
  }
  await walk([])
  return found
}

async function isFileLink(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/**
 * The board with every path relative to its folder, so a published copy names
 * no folder on the machine it came from, and with no folder list, which would
 * tell of folders its projects sit outside. A reader takes them off the projects.
 */
function relativeBoard(board: ListResult): ListResult {
  const local = (path: string) =>
    isAbsolute(path) ? relative(board.root, path).split(sep).join('/') : path
  const localError = <T extends { path: string } | null>(error: T): T =>
    error === null ? error : { ...error, path: local(error.path) }
  return {
    root: '.',
    projects: board.projects.map((project): ProjectRecord => ({
      ...project,
      path: local(project.path),
      projectFileError: localError(project.projectFileError),
      pages: project.pages.map((page) => ({
        ...page,
        path: local(page.path),
        layoutError: localError(page.layoutError),
        frames: page.frames.map((frame) => ({
          ...frame,
          path: local(frame.path),
        })),
      })),
    })),
  }
}

function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}
