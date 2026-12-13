import { expectsRail, noteArrival } from '@/client/home/rail/expect'
import { initialsOf } from '@/client/home/rail/initials'
import { readShownCount } from '@/client/home/shown-count'
import type { HomeSort } from '@/client/home/sort'
import { isPublishedCopy } from '@/client/live/published'
import type { RecentBoard } from '@/client/servers/servers'
import { BOARDS_PARAM, CARRIED_CHOICES } from '@/shared/switch-carry'

/**
 * The keys the shell reads beside the ones `expect.ts` and `shown-count.ts` read
 * for it, copied since a store's import would land in the inline script.
 */
export const SHELL_KEYS = {
  rail: 'frameboard.home.rail',
  layout: 'frameboard.home.layout',
  keys: 'frameboard.characterKeys',
  sort: 'frameboard.home.sort',
} as const

/** Every sort, typed so a new one fails here until the build draws its label. */
const SORT_NAMES: Readonly<Record<HomeSort, true>> = {
  edited: true,
  created: true,
  name: true,
}

export const SORTS = Object.keys(SORT_NAMES) as HomeSort[]

/** How a rail row draws, one prototype piece each. */
export type RowState = 'self' | 'running' | 'stopped' | 'missing'

export const ROW_STATES: readonly RowState[] = [
  'self',
  'running',
  'stopped',
  'missing',
]

/** The words a piece holds for the fill to replace, in text and attributes alike. */
export type ShellToken = 'name' | 'folder' | 'initials' | 'board' | 'sort'

export function token(name: ShellToken): string {
  return `{{${name}}}`
}

/** Each piece the build hands the inline script, markup but for the sort labels' plain text. */
export type ShellPiece =
  | 'frame'
  | 'title-rail'
  | 'rail-rail'
  | 'rail-strip'
  | 'hint'
  | 'block-list'
  | 'slot-grid'
  | 'slot-list'
  | `row-${RowState}`
  | `initial-${RowState}`
  | `sort-${HomeSort}`

/** The marks the build sets inside the pieces, which only the static shell carries. */
export const MARKS = {
  /** The grid or the list, which the list piece replaces. */
  block: 'data-shell-block',
  /** Where the placeholders go. */
  slots: 'data-shell-slots',
  /** Where the rows go, valued `rail` or `strip`. */
  rows: 'data-shell-rows',
} as const

export type ShellPieces = Readonly<Record<ShellPiece, string>>

/**
 * Stores the choices a switch carried, then draws the home shell into `#root`
 * as the parser inserts it, in the same task, on `/` alone and outside a published copy.
 */
export function fillShell(
  doc: Document,
  href: string,
  pieces: ShellPieces,
): void {
  const url = new URL(href)
  storeCarried(url.searchParams)
  if (url.pathname !== '/' || isPublishedCopy(doc)) return
  const root = doc.getElementById('root')
  if (root !== null) {
    draw(doc, root, url, pieces)
    return
  }
  const watch = new MutationObserver(() => {
    const inserted = doc.getElementById('root')
    if (inserted === null) return
    watch.disconnect()
    draw(doc, inserted, url, pieces)
  })
  watch.observe(doc, { childList: true, subtree: true })
  doc.addEventListener('DOMContentLoaded', () => watch.disconnect(), {
    once: true,
  })
}

function storeCarried(params: URLSearchParams): void {
  for (const [name, values] of Object.entries(CARRIED_CHOICES)) {
    const value = params.get(name)
    if (value === null || !(values as readonly string[]).includes(value)) {
      continue
    }
    try {
      localStorage.setItem(
        SHELL_KEYS[name as keyof typeof CARRIED_CHOICES],
        value,
      )
    } catch {
      // A browser refusing storage lands with its own choices.
    }
  }
}

function draw(
  doc: Document,
  root: HTMLElement,
  url: URL,
  pieces: ShellPieces,
): void {
  if (root.hasChildNodes()) return
  // Parsed here rather than as templates in the page, so no frame paints while the parser reads them.
  const parsed = new Map<ShellPiece, HTMLTemplateElement>()
  const piece = (name: ShellPiece): DocumentFragment => {
    let template = parsed.get(name)
    if (template === undefined) {
      template = doc.createElement('template')
      template.innerHTML = pieces[name]
      parsed.set(name, template)
    }
    return template.content.cloneNode(true) as DocumentFragment
  }

  const frame = piece('frame')
  noteArrival(url.search)
  if (expectsRail()) {
    const boards = carriedBoards(url.searchParams.get(BOARDS_PARAM))
    const collapsed = stored(SHELL_KEYS.rail) === 'strip'
    const rail = piece(collapsed ? 'rail-strip' : 'rail-rail')
    const rows = mark(rail, `[${MARKS.rows}="rail"]`)
    const initials = mark(rail, `[${MARKS.rows}="strip"]`)
    for (const board of boards ?? []) {
      const values = {
        name: board.name,
        folder: board.folder,
        initials: initialsOf(board.name),
      }
      rows.append(filled(piece(`row-${stateOf(board)}`), values))
      initials.append(filled(piece(`initial-${stateOf(board)}`), values))
    }
    if (boards !== null && boards.length <= 1) rows.after(piece('hint'))
    const header = mark(frame, 'header')
    header.parentElement?.before(rail)
    // The rail's header differs from the wordmark's in its title alone.
    const name = boards?.find((board) => board.self)?.name ?? ''
    mark(header, ':scope > :first-child').replaceWith(
      filled(piece('title-rail'), { board: name }),
    )
  }

  const layout = stored(SHELL_KEYS.layout) === 'list' ? 'list' : 'grid'
  if (layout === 'list') {
    mark(frame, `[${MARKS.block}]`).replaceWith(piece('block-list'))
  }
  const slots = mark(frame, `[${MARKS.slots}]`)
  for (let at = 0; at < readShownCount(); at += 1) {
    slots.append(piece(`slot-${layout}`))
  }
  const by = SORTS.find((sort) => sort === stored(SHELL_KEYS.sort)) ?? 'edited'
  root.append(filled(frame, { sort: pieces[`sort-${by}`] }))
}

/** The list a switch carried, read as `servers/carry.ts` reads it, or null for none or one that does not read as boards. */
export function carriedBoards(raw: string | null): RecentBoard[] | null {
  if (raw === null) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  return Array.isArray(parsed) && parsed.every(isBoard) ? parsed : null
}

const BOARD_FIELDS = ['root', 'name', 'folder', 'running', 'self', 'missing']

function isBoard(value: unknown): value is RecentBoard {
  if (typeof value !== 'object' || value === null) return false
  const board = value as Record<string, unknown>
  return (
    Object.keys(board).every((key) => BOARD_FIELDS.includes(key)) &&
    typeof board.root === 'string' &&
    board.root !== '' &&
    typeof board.name === 'string' &&
    typeof board.folder === 'string' &&
    typeof board.running === 'boolean' &&
    typeof board.self === 'boolean' &&
    typeof board.missing === 'boolean'
  )
}

/** Which prototype draws a board. The open board is running, as a switch always carries it. */
function stateOf(board: RecentBoard): RowState {
  if (board.self) return 'self'
  if (board.missing) return 'missing'
  return board.running ? 'running' : 'stopped'
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function mark(node: ParentNode, selector: string): Element {
  const found = node.querySelector(selector)
  if (found === null) throw new Error(`No shell mark ${selector}`)
  return found
}

/** Replaces each token in the text and attributes under `node`, as text, so a board's name never reads as markup. */
function filled<T extends Node>(
  node: T,
  values: Partial<Record<ShellToken, string>>,
): T {
  const swap = (text: string) =>
    text.replace(
      /\{\{(\w+)\}\}/g,
      (whole, name: string) => values[name as ShellToken] ?? whole,
    )
  const walker = (node.ownerDocument ?? document).createTreeWalker(
    node,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  )
  for (let at: Node | null = walker.currentNode; at; at = walker.nextNode()) {
    if (at.nodeType === Node.TEXT_NODE) {
      const text = at as Text
      text.data = swap(text.data)
    } else if (at.nodeType === Node.ELEMENT_NODE) {
      for (const attribute of (at as Element).attributes) {
        attribute.value = swap(attribute.value)
      }
    }
  }
  return node
}
