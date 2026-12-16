import { rename, rm } from 'node:fs/promises'
import { relative } from 'node:path'

import type { Journal } from '../../src/server/board/journal'
import { toPosix } from '../../src/shared/posix-path'

/** One call a verb made into the journal, with paths relative to the board root. */
export type JournalCall =
  | {
      kind: 'entry'
      page: string
      frame: string
      before: unknown
      after: unknown
    }
  | {
      kind: 'section'
      page: string
      section: string
      before: unknown
      after: unknown
    }
  | { kind: 'present'; page: string; before: unknown; after: unknown }
  | { kind: 'pages'; project: string; before: string[]; after: string[] }
  | { kind: 'project'; file: string; before: unknown; after: unknown }
  | { kind: 'folder'; name: string; before: unknown; after: unknown }
  | { kind: 'moved'; from: string; to: string }
  | { kind: 'created'; path: string }
  | { kind: 'replaced'; path: string }
  | { kind: 'rewritten'; path: string; ref: string }
  | { kind: 'removed'; path: string }
  | {
      kind: 'token'
      path: string
      name: string
      before: unknown
      after: unknown
    }

/**
 * A journal that does what a verb asks of it on disk and lists each call, so a
 * test reads what the verb reported against what it changed.
 */
export function recordingJournal(root: string): {
  journal: Journal
  calls: JournalCall[]
} {
  const calls: JournalCall[] = []
  const at = (path: string) => toPosix(relative(root, path))
  return {
    calls,
    journal: {
      entry: (page, frame, before, after) => {
        calls.push({ kind: 'entry', page: at(page), frame, before, after })
      },
      section: (page, section, before, after) => {
        calls.push({ kind: 'section', page: at(page), section, before, after })
      },
      present: (page, before, after) => {
        calls.push({ kind: 'present', page: at(page), before, after })
      },
      pages: (project, before, after) => {
        calls.push({ kind: 'pages', project: at(project), before, after })
      },
      project: (file, before, after) => {
        calls.push({ kind: 'project', file: at(file), before, after })
      },
      folder: (_file, name, before, after) => {
        calls.push({ kind: 'folder', name, before, after })
      },
      moved: async (from, to) => {
        await rename(from, to)
        calls.push({ kind: 'moved', from: at(from), to: at(to) })
      },
      token: (path, name, before, after) => {
        calls.push({ kind: 'token', path: at(path), name, before, after })
      },
      created: async (path) => {
        calls.push({ kind: 'created', path: at(path) })
      },
      rewritten: (path, ref) => {
        calls.push({ kind: 'rewritten', path: at(path), ref })
      },
      replaced: async (path, from) => {
        await rename(from, path)
        calls.push({ kind: 'replaced', path: at(path) })
      },
      removed: async (path) => {
        await rm(path, { recursive: true })
        calls.push({ kind: 'removed', path: at(path) })
      },
    },
  }
}
