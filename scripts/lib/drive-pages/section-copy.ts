import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { FRAME_GAP } from '@/shared/frame-sizes'
import { wrapBox } from '@/shared/sections'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * A plain and a picked section of a phone, a tablet, and a laptop each, and
 * one whose only frame is hidden, so Copy as PNG on a section has a mixed
 * round to draw, a frame to flip, and a section it greys on.
 */
const PAGE = { project: 'webapp', page: 'section-copy' } as const

const DEVICES = [
  { width: 390, height: 844, device: 'phone' },
  { width: 834, height: 1112, device: 'tablet' },
  { width: 1280, height: 800, device: 'laptop' },
] as const

const SECTIONS = [
  { name: 'plain-round', tone: undefined },
  { name: 'picked-round', tone: 'picked' },
] as const

/** The room between two rows of frames, past a section's padding on both. */
const ROW = 1112 + 500

const FRAME_PAGE = join(import.meta.dirname, '../drive-section-copy.html')

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project, page } = PAGE
  const folder = join(root, project, page)
  if (existsSync(folder)) {
    await relistKept(root, project, page)
    return 'kept'
  }
  await mkdir(folder)

  const frames: Record<string, object> = {}
  const sections: Record<string, object> = {}
  SECTIONS.forEach(({ name, tone }, row) => {
    let x = 0
    const placed = DEVICES.map(({ width, height, device }) => {
      const box = { x, y: row * ROW, width, height }
      x += width + FRAME_GAP * 2
      frames[`${name}-${width}`] = {
        ...box,
        order: Object.keys(frames).length,
        hidden: false,
        locked: false,
        showDevice: true,
      }
      return { box, device }
    })
    sections[name] = { ...wrapBox(placed), order: row, ...(tone && { tone }) }
  })
  const box = { x: 0, y: SECTIONS.length * ROW, width: 390, height: 300 }
  frames['hidden-390'] = {
    ...box,
    order: Object.keys(frames).length,
    hidden: true,
    locked: false,
  }
  sections['all-hidden'] = { ...wrapBox([{ box }]), order: SECTIONS.length }

  await Promise.all([
    ...Object.keys(frames).map((frame) =>
      copyFile(FRAME_PAGE, join(folder, `${frame}.html`)),
    ),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify({ version: 1, frames, sections }, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}
