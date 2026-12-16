import { join } from 'node:path'

import { BOARD_FILE } from '@/shared/board-files'
import { type BoardFile, boardFileSchema } from '@/shared/records/board'

import type { RecordSpec } from './json-record'

/** `board.json`, whose presence marks a folder as a board. One missing reads as holding nothing. */
export const boardSpec: RecordSpec<BoardFile> = {
  schema: boardFileSchema,
  invalidCode: 'board-file-invalid',
  empty: () => ({ version: 1 }),
}

export function boardFilePath(root: string): string {
  return join(root, BOARD_FILE)
}
