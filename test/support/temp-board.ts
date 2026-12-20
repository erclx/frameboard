import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * How a test removes its temp folder. Windows holds one for a moment after
 * the process using it ends, so the removal retries for up to 3.6 s, which
 * stays inside Vitest's 10 s hook limit.
 */
export const REMOVAL = { recursive: true, force: true, maxRetries: 8 } as const

export interface TempBoard {
  /** The realpath of the board folder. */
  root: string
  cleanup: () => void
}

/**
 * Writes a board from board-relative paths to contents, with `board.json`
 * added, so a test states the files its case turns on and nothing else.
 */
export function writeBoard(files: Record<string, string>): TempBoard {
  const parent = realpathSync.native(
    mkdtempSync(join(tmpdir(), 'frameboard-temp-')),
  )
  const root = join(parent, 'board')
  for (const [path, contents] of Object.entries({
    'board.json': '{ "version": 1 }\n',
    ...files,
  })) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), contents)
  }
  return {
    root,
    cleanup: () => rmSync(parent, REMOVAL),
  }
}
