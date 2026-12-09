import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { installKit } from '@/server/kits/install'
import { findKit } from '@/server/kits/list'
import { projectKitDir } from '@/server/kits/project'

import { layOne } from '../drive-seed.ts'

/**
 * The page holding one Sketch frame of two buttons, one primary, so a reel
 * turns the kit's Primary on and off from the inspector.
 */
const BUTTONS = { project: 'webapp', page: 'kit-buttons', frame: 'signup' }

const KIT = 'sketch'

const BUTTONS_PAGE = join(import.meta.dirname, '../drive-kit-buttons.html')

export async function lay(root: string): Promise<'laid' | 'kept'> {
  const { project } = BUTTONS
  if (!existsSync(projectKitDir(join(root, project), KIT))) {
    await installKit(root, project, findKit(root, KIT))
  }
  return layOne(root, BUTTONS, BUTTONS_PAGE, {
    width: 560,
    height: 340,
    kit: KIT,
  })
}
