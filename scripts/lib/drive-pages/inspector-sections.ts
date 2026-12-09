import { join } from 'node:path'

import { layOne } from '../drive-seed.ts'

/**
 * The page holding the element states the inspector's sections answer to: an
 * absolute flex stack with no width, a container whose text sits in a child,
 * and a card a shared rule shadows.
 */
const SECTIONS = {
  project: 'webapp',
  page: 'inspector-sections',
  frame: 'states',
}

const SECTIONS_PAGE = join(import.meta.dirname, '../drive-sections.html')

export function lay(root: string): Promise<'laid' | 'kept'> {
  return layOne(root, SECTIONS, SECTIONS_PAGE)
}
