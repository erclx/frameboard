import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { wrapBox } from '@/shared/sections'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * A laptop frame with two findings in a picked section wrapped around its body,
 * and below it a current section far wider than its one frame, whose ribbon
 * still holds the folded frame's name and controls at the fold.
 */
const RIBBON = {
  project: 'webapp',
  page: 'ribbon',
  frame: 'arm-b-1280',
  section: 'operator-arm-b',
  wideFrame: 'arm-c-1280',
  wideSection: 'operator-arm-c',
} as const

/** The wide section's width, room for its ribbon's name and controls at about 10%. */
const WIDE_SECTION_WIDTH = 4000

/** A dialog whose two pictures point at files that are not there. */
const RIBBON_PAGE = join(import.meta.dirname, '../drive-ribbon.html')

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page, frame, section, wideFrame, wideSection } = RIBBON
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
  if (!box) throw new Error('wrapBox returned no box for the ribbon frame')
  const below = box.y + box.height + 400
  const wide = {
    ...placed,
    y: below + (placed.y - box.y),
    showDevice: false,
  }
  const layout = {
    version: 1,
    frames: { [frame]: placed, [wideFrame]: wide },
    sections: {
      [section]: { ...box, order: 0, tone: 'picked' },
      [wideSection]: {
        ...box,
        y: below,
        width: WIDE_SECTION_WIDTH,
        order: 0,
        tone: 'current',
      },
    },
  }
  await Promise.all([
    copyFile(RIBBON_PAGE, join(folder, `${frame}.html`)),
    copyFile(RIBBON_PAGE, join(folder, `${wideFrame}.html`)),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify(layout, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}
