import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { wrapBox } from '@/shared/sections'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * One laptop frame carrying two check findings in a picked section wrapped
 * around its body, the state a zoom out folds its label into the ribbon from.
 */
const RIBBON = {
  project: 'webapp',
  page: 'ribbon',
  frame: 'arm-b-1280',
  section: 'operator-arm-b',
} as const

/** A dialog whose two pictures point at files that are not there. */
const RIBBON_PAGE = join(import.meta.dirname, '../drive-ribbon.html')

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page, frame, section } = RIBBON
  const folder = join(root, project, page)
  if (existsSync(folder)) {
    await relistKept(root, project, page)
    return 'kept'
  }
  await mkdir(folder)

  const placed = {
    x: 0,
    y: 0,
    width: 1280,
    height: 800,
    order: 0,
    hidden: false,
    locked: false,
    showDevice: true,
  }
  const box = wrapBox([{ ...placed, box: placed, device: 'laptop' }])
  const layout = {
    version: 1,
    frames: { [frame]: placed },
    sections: { [section]: { ...box, order: 0, tone: 'picked' } },
  }
  await Promise.all([
    copyFile(RIBBON_PAGE, join(folder, `${frame}.html`)),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify(layout, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}
