import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, sep } from 'node:path'

import { withLocks } from '@/server/board/json-record'
import { keepingTimes } from '@/server/board/projects'
import { holdsSpan } from '@/server/edit/element-span'
import type { PlacedOn } from '@/server/edit/frame-file'
import { editedInsert, isBlankInsert } from '@/server/edit/insert'
import { FRAME_EXTENSION } from '@/shared/board-files'
import { FrameboardError } from '@/shared/errors'

import {
  type Change,
  holds,
  lockPaths,
  restore,
  type Side,
  StepJournal,
} from './changes'

/** The steps the stacks hold at most, the oldest dropped past it. */
export const HISTORY_CAP = 100

/** One board write as the history holds it. */
export interface Step {
  /** The id the step's journal took, naming its trash folder. */
  id: number
  changes: Change[]
  /** The page ref the board shows with the step undone, and with it done, when the step moves it. */
  page: { before: string | null; after: string | null } | null
  /** The frame refs the step touched, as the board shows them. */
  frames: string[]
  /** The project name, page ref, or frame ref on each side, when the step only renamed it, so the board keeps what it shows. */
  renamed?: { before: string; after: string }
  /** The hash its frame held before the step placed a Text there, which taking that Text out unused leaves it at again. */
  placedOn?: string
}

/** What an undo or redo answers, so the board can follow what it changed. */
export interface StepAnswer {
  /** The page to show now, or null to stay where the board is. */
  page: string | null
  frames: string[]
  /** Each hand-edited frame's content hash as the step left it, by ref, so the board keeps an element selected. */
  hashes?: Record<string, string>
}

/** Checks the refs a step would write before it is taken, throwing to keep it. */
export type Gate = (refs: string[]) => Promise<void>

const OPEN: Gate = async () => {}

export interface HistoryCounts {
  undo: number
  redo: number
}

/**
 * The developer's in-memory undo and redo stacks, checking a whole step before
 * writing any, and dropping it with `undo-overtaken` once an agent changed one.
 */
export class History {
  #undo: Step[] = []
  #redo: Step[] = []
  #nextId = 1
  #turn: Promise<unknown> = Promise.resolve()

  constructor(
    readonly root: string,
    readonly onChange: (counts: HistoryCounts) => void = () => {},
    /** Told each step once it is written, by a record, an undo, or a redo, with the side it left. */
    readonly onWrite: (step: Step, side: Side) => void = () => {},
  ) {}

  counts(): HistoryCounts {
    return { undo: this.#undo.length, redo: this.#redo.length }
  }

  /** A journal for one write, to pass into the board verb and then record. */
  journal(): StepJournal {
    return new StepJournal(this.root, this.#nextId++)
  }

  /** Pushes a write's step, clearing redo. A write that changed nothing records nothing. */
  record(step: Step): void {
    if (step.changes.length === 0) return
    this.#undo.push(step)
    if (this.#undo.length > HISTORY_CAP) this.#undo.shift()
    this.#redo = []
    this.onChange(this.counts())
    this.onWrite(step, 'after')
  }

  /** What the step `placing` names found where it placed a Text, undefined once that step is gone. */
  placedOn(placing: number): PlacedOn | undefined {
    const step = this.#undo.find(({ id }) => id === placing)
    if (!step?.placedOn) return undefined
    const tag = step.changes.find((change) => change.kind === 'element')
    return { hash: step.placedOn, ...(tag ? { holder: tag.span } : {}) }
  }

  /**
   * Records taking out an element that was never used, `placing` naming the
   * step that placed it. Neither stays, nor the styling between them, once the
   * frame is back at the bytes that step found, which leaves nothing to undo.
   */
  recordUnused(removal: Step, placing: number, hash: string): void {
    const at = this.#undo.findIndex(({ id }) => id === placing)
    const since = at === -1 ? [] : this.#undo.slice(at)
    const [ref] = removal.frames
    const spent =
      since[0]?.placedOn === hash &&
      since.every(({ changes }) =>
        changes.every((change) => 'ref' in change && change.ref === ref),
      )
    if (!spent) {
      this.record(removal)
      return
    }
    this.#undo.splice(at)
    this.#redo = []
    this.onChange(this.counts())
    this.onWrite(removal, 'after')
  }

  /**
   * Records an edit of a frame's elements. The first words of a placed Text
   * join the step that placed it, with the styling between, so one undo takes
   * the Text out whole. Any other edit is a step of its own.
   */
  recordWords(edit: Step): void {
    const at = this.#undo.findLastIndex(({ placedOn }) => placedOn)
    const placing = this.#undo[at]
    const joined =
      placing && withWords(placing, [...this.#undo.slice(at + 1), edit])
    if (!joined) {
      this.record(edit)
      return
    }
    this.#undo.splice(at, Infinity, { ...edit, changes: joined })
    this.#redo = []
    this.onChange(this.counts())
    this.onWrite(edit, 'after')
  }

  /**
   * The refs the top step would write, without popping it, so a route can refuse
   * a claimed frame before the step is taken.
   */
  peek(side: 'undo' | 'redo'): string[] {
    const step = (side === 'undo' ? this.#undo : this.#redo).at(-1)
    if (!step) return []
    const paths = step.changes.flatMap((change) => {
      if (change.kind === 'moved') return [change.from, change.to]
      if (change.kind === 'path') return [change.path]
      return []
    })
    const refs = paths.flatMap((path) => {
      const inBoard = relative(this.root, path)
      if (inBoard === '' || inBoard.startsWith('..') || isAbsolute(inBoard)) {
        return []
      }
      const ref = inBoard.split(sep).join('/')
      return [
        ref.endsWith(FRAME_EXTENSION)
          ? ref.slice(0, -FRAME_EXTENSION.length)
          : ref,
      ]
    })
    return [...new Set([...step.frames, ...refs])]
  }

  /**
   * Undoes the top step. `gate` reads what `peek` names of that step in turn,
   * before it is taken, so a refusal it throws leaves the step on its stack
   * and a quick second undo never checks one step and takes another.
   */
  undo(gate: Gate = OPEN): Promise<StepAnswer> {
    return this.#inTurn(() =>
      this.#move(this.#undo, this.#redo, 'before', gate),
    )
  }

  /** Redoes the top step, gated as `undo` is. */
  redo(gate: Gate = OPEN): Promise<StepAnswer> {
    return this.#inTurn(() => this.#move(this.#redo, this.#undo, 'after', gate))
  }

  /** Takes the top step of `from`, writes `to` side of it, and pushes it onto `onto`. */
  async #move(
    from: Step[],
    onto: Step[],
    to: Side,
    gate: Gate,
  ): Promise<StepAnswer> {
    const empty = () =>
      new FrameboardError(
        'nothing-to-undo',
        `There is nothing to ${to === 'before' ? 'undo' : 'redo'}.`,
      )
    if (from.length === 0) throw empty()
    await gate(this.peek(from === this.#undo ? 'undo' : 'redo'))
    const step = from.pop()
    if (!step) throw empty()
    const was: Side = to === 'before' ? 'after' : 'before'
    const standing = step.changes.map((change, index) =>
      standingAt(change, step.changes.slice(index + 1), was),
    )
    // Unlocked inside a removed or moved folder, where a lock would move or outlive the release.
    const hashes: Record<string, string> = {}
    const moves = step.changes.flatMap((change) =>
      change.kind === 'moved' ? [change.from, change.to] : [],
    )
    const locks = standing
      .flatMap(lockPaths)
      .filter((path) => existsSync(dirname(path)))
      .filter((path) => !moves.some((folder) => path.startsWith(folder + sep)))
    // A filing's undo keeps the times too, since a filing is not an edit.
    const landing = new Map(
      standing.flatMap((change, index) =>
        change.kind === 'project'
          ? [
              [
                change.file,
                standingAt(
                  step.changes[index] ?? change,
                  step.changes.slice(index + 1),
                  to,
                ),
              ] as const,
            ]
          : [],
      ),
    )
    const timed = [...landing.keys()]
    const landed = (file: string) => {
      const change = landing.get(file)
      return change?.kind === 'project' ? change.file : file
    }
    try {
      await keepingTimes(
        timed,
        (keep) =>
          withLocks(locks, async () => {
            for (const change of standing) {
              if (!(await holds(change, was))) {
                throw new FrameboardError(
                  'undo-overtaken',
                  `An agent changed ${nameOf(change)} after your edit, so that step was dropped.`,
                  { change: change.kind },
                )
              }
            }
            for (const file of timed) await keep(file)
            const ordered =
              to === 'before' ? [...step.changes].reverse() : step.changes
            for (const change of ordered) {
              const hash = await restore(change, to)
              if (hash !== undefined && 'ref' in change)
                hashes[change.ref] = hash
            }
          }),
        landed,
      )
    } catch (error) {
      // Only an overtaken step is dropped. One that waited out a lock stays to try again.
      const overtaken =
        error instanceof FrameboardError && error.code === 'undo-overtaken'
      if (!overtaken) from.push(step)
      this.onChange(this.counts())
      throw error
    }
    onto.push(step)
    this.onChange(this.counts())
    this.onWrite(step, to)
    const answer: StepAnswer = {
      page: step.page?.[to] ?? null,
      frames: step.frames,
    }
    return Object.keys(hashes).length > 0 ? { ...answer, hashes } : answer
  }

  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(task)
    this.#turn = run.catch(() => {})
    return run
  }
}

/**
 * The placing step's changes with its Text as the steps `since` left it,
 * undefined while it is blank, once one changed anything else, or once an agent
 * rewrote the shape holding it, since one stale change refuses a whole undo.
 */
function withWords(
  placing: Step,
  since: readonly Step[],
): Change[] | undefined {
  const insert = placing.changes.find((change) => change.kind === 'inserted')
  if (!insert) return undefined
  const changes = since.flatMap((step) => step.changes)
  const edits = changes.flatMap((change) =>
    change.kind === 'element' && change.path === insert.path
      ? [change.span]
      : [],
  )
  if (edits.length !== changes.length) return undefined
  const span = editedInsert(insert.span, edits)
  if (!span || isBlankInsert(span)) return undefined
  const source = readFileSync(insert.path, 'utf8')
  const stands = placing.changes.every(
    (change) =>
      change.kind !== 'element' || holdsSpan(source, change.span, 'after'),
  )
  if (!stands) return undefined
  return placing.changes.map((change) =>
    change === insert ? { ...insert, span } : change,
  )
}

/**
 * The change as the board stands at `side`, following later folder moves,
 * since a retitle writes the file before moving its folder.
 */
function standingAt(change: Change, later: Change[], side: Side): Change {
  if (side === 'before' || change.kind !== 'project') return change
  let file = change.file
  for (const each of later) {
    if (each.kind !== 'moved') continue
    if (file.startsWith(each.from + sep)) {
      file = each.to + file.slice(each.from.length)
    }
  }
  return file === change.file ? change : { ...change, file }
}

/** What a refusal names as overtaken, being a frame, a section, a page, the slide transition, the page order, a filed project, or a home folder. */
function nameOf(change: Change): string {
  if (change.kind === 'entry') return change.frame
  if (change.kind === 'section') return `section ${change.section}`
  if (change.kind === 'pages') return 'the page order'
  if (change.kind === 'present') return 'the slide transition'
  if (change.kind === 'project') return basename(dirname(change.file))
  if (change.kind === 'folder') return `the folder ${change.name}`
  if (change.kind === 'token') return change.name
  const path = change.kind === 'moved' ? change.to : change.path
  return basename(path, FRAME_EXTENSION)
}
