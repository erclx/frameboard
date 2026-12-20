import { join } from 'node:path'

import { layOne } from '../drive-seed.ts'

/**
 * The page holding one frame that hugs its width, so the widths row reads its
 * plus disabled. Its content sizes off no viewport, which a fit refuses.
 */
const HUG = { project: 'webapp', page: 'hug', frame: 'badge' }

const HUG_PAGE = join(import.meta.dirname, '../drive-hug.html')

export function lay(root: string): Promise<'laid' | 'kept'> {
  return layOne(root, HUG, HUG_PAGE, {
    width: 320,
    height: 200,
    hugWidth: true,
  })
}
