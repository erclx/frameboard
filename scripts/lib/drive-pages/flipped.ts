import { join } from 'node:path'

import { layOne } from '../drive-seed.ts'

/**
 * The page holding one desktop frame of an empty shape upright and one
 * flipped, one holding a centered text, and one flipped holding a free box,
 * so a new Text and a drag have each to land in.
 */
const FLIPPED = { project: 'webapp', page: 'flipped', frame: 'cards' }

const CARDS_PAGE = join(import.meta.dirname, '../drive-flipped.html')

export function lay(root: string): Promise<'laid' | 'kept'> {
  return layOne(root, FLIPPED, CARDS_PAGE)
}
