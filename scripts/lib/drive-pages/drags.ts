import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * The page holding three frames side by side: one of three free shapes, a
 * text a rule styles, and a column to reorder, an empty one a drop moves them
 * into, and a locked one that refuses it.
 */
const DRAGS = { project: 'webapp', page: 'drags' }

const SHAPES_PAGE = join(import.meta.dirname, '../drive-drags.html')

const BOX = { y: 0, width: 390, height: 600, hidden: false }

const FRAMES = {
  shapes: { ...BOX, x: 0, order: 0, locked: false },
  landing: { ...BOX, x: 470, order: 1, locked: false },
  locked: { ...BOX, x: 940, order: 2, locked: true },
}

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page } = DRAGS
  const folder = join(root, project, page)
  if (existsSync(folder)) {
    await relistKept(root, project, page)
    return 'kept'
  }
  await mkdir(folder)
  await Promise.all([
    copyFile(SHAPES_PAGE, join(folder, 'shapes.html')),
    ...['landing', 'locked'].map((name) =>
      writeFile(join(folder, `${name}.html`), emptyHtml(name)),
    ),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify({ version: 1, frames: FRAMES }, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}

/** A bare screen a drop lands in. */
function emptyHtml(name: string): string {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>${name}</title></head>
  <body style="margin: 0; height: 600px; font-family: var(--font-text); background: var(--surface); color: var(--text)"></body>
</html>
`
}
