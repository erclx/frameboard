import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { listPage, relistKept } from '../drive-seed.ts'

/**
 * The page holding four phone frames in a row, each in a section of its own:
 * a picked, a muted, and a current one, each drawing its ribbon, and a plain
 * one drawing its name as before.
 */
const SECTIONS = {
  project: 'webapp',
  page: 'sections',
  width: 390,
  height: 844,
  step: 470,
  pad: 24,
  top: 200,
  frames: [
    { frame: 'chosen', section: 'pick', tone: 'picked' },
    { frame: 'parked', section: 'set-aside', tone: 'muted' },
    { frame: 'working', section: 'next-round', tone: 'current' },
    { frame: 'untouched', section: 'plain', tone: undefined },
  ],
} as const

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const folder = join(root, SECTIONS.project, SECTIONS.page)
  if (existsSync(folder)) {
    await relistKept(root, SECTIONS.project, SECTIONS.page)
    return 'kept'
  }
  await mkdir(folder)

  const { width, height, step, pad, top } = SECTIONS
  const layout = {
    version: 1,
    frames: Object.fromEntries(
      SECTIONS.frames.map(({ frame }, index) => [
        frame,
        {
          x: index * step,
          y: 0,
          width,
          height,
          order: index,
          hidden: false,
          locked: false,
        },
      ]),
    ),
    sections: Object.fromEntries(
      SECTIONS.frames.map(({ section, tone }, index) => [
        section,
        {
          x: index * step - pad,
          y: -top,
          width: width + pad * 2,
          height: height + top + pad,
          order: index,
          ...(tone ? { tone } : {}),
        },
      ]),
    ),
  }
  await Promise.all([
    ...SECTIONS.frames.map(({ frame }) =>
      writeFile(join(folder, `${frame}.html`), sectionHtml(frame)),
    ),
    writeFile(
      join(folder, 'layout.json'),
      `${JSON.stringify(layout, null, 2)}\n`,
    ),
  ])
  await listPage(root, SECTIONS.project, SECTIONS.page)
  return 'laid'
}

/** A phone screen naming itself in one heading over a short line. */
function sectionHtml(name: string): string {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>${name}</title></head>
  <body style="margin: 0; padding: 24px; font-family: var(--font-text); background: var(--surface); color: var(--text)">
    <h1>${name}</h1>
    <p>One option in a design round.</p>
  </body>
</html>
`
}
