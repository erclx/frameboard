import type { ChildNode, Element } from 'domhandler'

import type { Finding } from '@/shared/records/check'

import { described, textElements } from './fonts'
import { boardPath, type FrameSource, startTagLocation } from './frame-source'
import { findingFor, type RuleDoc } from './rule'

export const MIDDLE_DOT_RULES: RuleDoc[] = [
  {
    id: 'middle-dot',
    tier: 'selector',
    severity: 'warning',
    configKey: 'noMiddleDots',
    description:
      'No short runs of text are joined by a middle dot or a bullet, as in a date, a read time, and a tag',
  },
]

const finding = findingFor(MIDDLE_DOT_RULES)

/** A middle dot or a bullet with nothing but space or a node edge on either side. */
const SEPARATOR = /(?<=^|\s)[·•](?=\s|$)/gu

/** The most characters a run on either side of the dot holds and still reads as metadata. */
const SHORT_RUN = 32

/** `middle-dot`, which runs only when the project sets `noMiddleDots`. */
export function checkMiddleDot(source: FrameSource): Finding[] {
  const joined = textElements(source).filter((element) =>
    element.children.some(joinsShortRuns),
  )
  const first = joined[0]
  if (!first) return []
  return [
    finding('middle-dot', {
      frame: source.ref,
      path: boardPath(source.root, source.path),
      message: `Short runs of text are joined by a middle dot, which the project does not allow. Set them apart by layout or drop the less useful one. ${described(joined)}`,
      location: startTagLocation(first),
    }),
  ]
}

/**
 * Whether a text node holds a dot with a short run on each side, a side the
 * node leaves empty reading the sibling next to it, so a dot standing as its
 * own node between two spans counts and a leading list bullet does not.
 */
function joinsShortRuns(node: ChildNode): boolean {
  if (node.type !== 'text') return false
  const runs = node.data.split(SEPARATOR).map((run) => run.trim())
  if (runs.length < 2) return false
  const last = runs.length - 1
  if (runs[0] === '') runs[0] = textOf(node.prev)
  if (runs[last] === '') runs[last] = textOf(node.next)
  return runs.slice(1).some((after, index) => {
    const before = runs[index] ?? ''
    return isShort(before) && isShort(after)
  })
}

function isShort(run: string): boolean {
  return run !== '' && run.length <= SHORT_RUN
}

function textOf(node: ChildNode | null): string {
  if (!node) return ''
  if (node.type === 'text') return node.data.trim()
  if (!('children' in node)) return ''
  return (node as Element).children
    .map(textOf)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}
