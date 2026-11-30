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
 * Whether a text node holds a dot with a short run on each side, an empty side
 * reading the next sibling, so a dot between two spans counts and a leading
 * bullet does not. A `<pre>` renders its line breaks, so each line reads alone.
 */
function joinsShortRuns(node: ChildNode): boolean {
  if (node.type !== 'text') return false
  const lines = insidePre(node) ? node.data.split('\n') : [node.data]
  const lastLine = lines.length - 1
  return lines.some((line, index) =>
    lineJoinsShortRuns(
      line,
      index === 0 ? textOf(node.prev) : '',
      index === lastLine ? textOf(node.next) : '',
    ),
  )
}

function lineJoinsShortRuns(
  line: string,
  before: string,
  after: string,
): boolean {
  const runs = line.split(SEPARATOR).map((run) => run.trim())
  if (runs.length < 2) return false
  const last = runs.length - 1
  if (runs[0] === '') runs[0] = before
  if (runs[last] === '') runs[last] = after
  return runs
    .slice(1)
    .some((run, index) => isShort(runs[index] ?? '') && isShort(run))
}

function insidePre(node: ChildNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'tag' && (parent as Element).name === 'pre') return true
  }
  return false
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
