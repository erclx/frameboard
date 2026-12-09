import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** A folder of nine, so the folder dialog shows its widest grid and Switch project a long folder. */
const FOLDER = {
  name: 'Many',
  projects: Array.from({ length: 9 }, (_, index) => `many-${index + 1}`),
}

/** Files nine projects of one empty page each in the Many folder, keeping a changed folder. */
export async function lay(root: string): Promise<'laid' | 'kept'> {
  if (FOLDER.projects.some((project) => existsSync(join(root, project))))
    return 'kept'
  await Promise.all(
    FOLDER.projects.map(async (project) => {
      await mkdir(join(root, project, 'home'), { recursive: true })
      await Promise.all([
        writeFile(
          join(root, project, 'home', 'layout.json'),
          `${JSON.stringify({ version: 1, frames: {} }, null, 2)}\n`,
        ),
        writeFile(
          join(root, project, 'project.json'),
          `${JSON.stringify({ version: 1, pages: ['home'], group: FOLDER.name }, null, 2)}\n`,
        ),
      ])
    }),
  )
  return 'laid'
}
