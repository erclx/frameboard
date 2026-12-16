import { join } from 'node:path'

import { layOne } from '../drive-seed.ts'

/**
 * The page holding one frame with no auto layout, two rectangles and a card
 * of two more in its flow and a link in a line of text, so a drag lands a
 * shape free, takes a child out of the card, and never tears the link out.
 */
const PLAIN = { project: 'webapp', page: 'plain', frame: 'plain' }

const PLAIN_PAGE = join(import.meta.dirname, '../drive-plain.html')

export function lay(root: string): Promise<'laid' | 'kept'> {
  return layOne(root, PLAIN, PLAIN_PAGE, { width: 900, height: 640 })
}
