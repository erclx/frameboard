import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { FRAME_GAP } from '@/shared/frame-sizes'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * A page of two frames holding four copies of `fb-button` in two variants,
 * beside the main in the project's `assets/components/`, so a reel has a
 * Components section, a copy's Properties, and a main view to show.
 */
const COMPONENTS = {
  project: 'webapp',
  page: 'components',
  frames: ['settings', 'checkout'],
  main: 'fb-button',
  width: 720,
  height: 480,
}

const SOURCES = join(import.meta.dirname, '../drive-components')

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page, main } = COMPONENTS
  const folder = join(root, project, page)
  const mains = join(root, project, 'assets', 'components')
  if (existsSync(folder)) {
    await relistKept(root, project, page)
    return 'kept'
  }
  await mkdir(folder)
  await mkdir(mains, { recursive: true })

  const frames = Object.fromEntries(
    COMPONENTS.frames.map((name, index) => [
      name,
      {
        x: index * (COMPONENTS.width + FRAME_GAP),
        y: 0,
        width: COMPONENTS.width,
        height: COMPONENTS.height,
        order: index,
        hidden: false,
        locked: false,
      },
    ]),
  )
  const mainFile = join(mains, `${main}.html`)
  await Promise.all([
    ...COMPONENTS.frames.map((name) =>
      copyFile(join(SOURCES, `${name}.html`), join(folder, `${name}.html`)),
    ),
    existsSync(mainFile)
      ? Promise.resolve()
      : copyFile(join(SOURCES, `${main}.html`), mainFile),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify({ version: 1, frames }, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}
