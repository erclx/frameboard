import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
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
    writeFile(join(folder, `${frame}.html`), RIBBON_HTML),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify(layout, null, 2)}\n`,
    ),
  ])
  await listPage(root, project, page)
  return 'laid'
}

/** A dialog over a dark page, its two pictures pointing at files that are not there. */
const RIBBON_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>arm-b-1280</title></head>
  <body style="margin: 0; height: 800px; display: grid; place-items: center; font-family: var(--font-text); background: var(--surface); color: var(--text)">
    <div><img src="hero.png" alt="" /><img src="avatar.png" alt="" /><p>Dialog</p></div>
  </body>
</html>
`
