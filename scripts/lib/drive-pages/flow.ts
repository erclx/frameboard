import { join } from 'node:path'

import { layOne } from '../drive-seed.ts'

/**
 * The page holding one frame of a hugging column, whose caption sizes it
 * beside a Fill-width box, and a flex row of three boxes, so Absolute and a
 * Block pick have a container to keep in place.
 */
const FLOW = { project: 'webapp', page: 'flow', frame: 'layout' }

const FLOW_PAGE = join(import.meta.dirname, '../drive-flow.html')

export function lay(root: string): Promise<'laid' | 'kept'> {
  return layOne(root, FLOW, FLOW_PAGE)
}
