import { existsSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { FRAME_GAP } from '@/shared/frame-sizes'
import { wrapBox } from '@/shared/sections'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * Three sections of two frames 80 px apart, the middle one picked, and one a
 * phone wide, so zooming out brings each name strip over the frames above it.
 * The narrow frames break a content rule, so a strip carries their findings.
 */
const PAGE = { project: 'webapp', page: 'section-names' } as const

const ROUNDS = [
  { name: 'question-box', tone: undefined },
  { name: 'long-question', tone: 'picked' },
  { name: 'empty-box', tone: undefined },
] as const

const WIDE = { width: 1920, height: 1080 }
const NARROW = { width: 768, height: 1080 }
const PHONE = { width: 390, height: 844 }

const PLAIN = join(import.meta.dirname, '../drive-section-copy.html')
const FLAGGED = join(import.meta.dirname, '../drive-raw.html')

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
  const sources: Record<string, string> = {}
  let y = 0
  const place = (name: string, x: number, size: typeof WIDE, from: string) => {
    const box = { x, y, ...size }
    const order = Object.keys(frames).length
    frames[name] = { ...box, order, hidden: false, locked: false }
    sources[name] = from
    return { box }
  }
  const right = WIDE.width + FRAME_GAP
  const phoneAt = right + NARROW.width + FRAME_GAP * 2
  const phone = place('phone-390', phoneAt, PHONE, FLAGGED)
  sections['phone-only'] = { ...wrapBox([phone]), order: ROUNDS.length }
  ROUNDS.forEach(({ name, tone }, order) => {
    const box = wrapBox([
      place(`${name}-1920`, 0, WIDE, PLAIN),
      place(`${name}-768`, right, NARROW, FLAGGED),
    ])
    sections[name] = { ...box, order, ...(tone && { tone }) }
    y += (box?.height ?? 0) + 80
  })

  await Promise.all([
    ...Object.entries(sources).map(([frame, from]) =>
      copyFile(from, join(folder, `${frame}.html`)),
    ),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify({ version: 1, frames, sections }, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}
