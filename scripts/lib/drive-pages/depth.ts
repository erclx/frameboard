import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * The page holding card and card2, each a container holding a text and a box,
 * so a double-click steps one level at a time and a Layers row dragged from
 * card2 finds card's rows refusing it.
 */
const DEPTH = {
  project: 'webapp',
  page: 'depth',
  width: 480,
  height: 320,
  gap: 80,
  frames: ['card', 'card2'],
}

const SOURCE = join(import.meta.dirname, '../drive-depth.html')

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const folder = join(root, DEPTH.project, DEPTH.page)
  if (existsSync(folder)) {
    await relistKept(root, DEPTH.project, DEPTH.page)
    return 'kept'
  }
  await mkdir(folder)

  const layout = {
    version: 1,
    frames: Object.fromEntries(
      DEPTH.frames.map((name, index) => [
        name,
        {
          x: index * (DEPTH.width + DEPTH.gap),
          y: 0,
          width: DEPTH.width,
          height: DEPTH.height,
          order: index,
          hidden: false,
          locked: false,
        },
      ]),
    ),
  }
  await Promise.all([
    ...DEPTH.frames.map((name) =>
      copyFile(SOURCE, join(folder, `${name}.html`)),
    ),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify(layout, null, 2)}\n`,
    ),
  ])
  await listPage(root, DEPTH.project, DEPTH.page)
  return 'laid'
}
