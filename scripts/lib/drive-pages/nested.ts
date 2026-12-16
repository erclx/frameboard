import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * The page holding what a click picks from: a card with a title over a row of
 * two squares beside two free shapes, and an empty frame a click inside selects.
 */
const NESTED = { project: 'webapp', page: 'nested' }

const CARD_PAGE = join(import.meta.dirname, '../drive-nested.html')

const BOX = { y: 0, width: 800, height: 600, hidden: false, locked: false }

const FRAMES = {
  card: { ...BOX, x: 0, order: 0 },
  empty: { ...BOX, x: 880, width: 390, order: 1 },
}

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page } = NESTED
  const folder = join(root, project, page)
  if (existsSync(folder)) {
    await relistKept(root, project, page)
    return 'kept'
  }
  await mkdir(folder)
  await Promise.all([
    copyFile(CARD_PAGE, join(folder, 'card.html')),
    writeFile(join(folder, 'empty.html'), EMPTY),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify({ version: 1, frames: FRAMES }, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}

const EMPTY =
  '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>empty</title></head><body style="margin: 0; height: 600px; background: var(--surface)"></body></html>\n'
