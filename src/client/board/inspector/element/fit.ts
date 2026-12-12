import { toast } from '@/client/components/ui/toast'

import { request } from '../../bridge/channel'
import { liveIframe } from '../../frame-dom'
import type { ElementKey } from '../../selection'
import { type Axis, fitDeclarations } from './size-declarations'
import { fetchStyles } from './styles'
import { writeElements } from './write'

/**
 * Hugs each element, all in one frame, on `axis` alone or else both axes, as
 * one write and one undo step.
 */
export async function fitElements(
  page: string,
  keys: readonly ElementKey[],
  axis?: Axis,
): Promise<void> {
  const [first] = keys
  const iframe = first ? liveIframe(first.frame) : null
  if (!first) return
  const [live, styles] = await Promise.all([
    iframe
      ? request(iframe, 'live-element', {
          hash: first.hash,
          indexes: keys.map(({ index }) => index),
        })
      : null,
    Promise.all(
      keys.map(({ frame, index }) =>
        fetchStyles(frame, index).catch(() => null),
      ),
    ),
  ])
  const edits = keys.map((key, at) => {
    const layout = live?.[at]?.layout
    const size = styles[at]?.element?.flow?.size
    return layout && size
      ? {
          key,
          declarations: fitDeclarations(
            layout,
            size,
            axis ? [axis] : undefined,
          ),
        }
      : null
  })
  if (edits.includes(null)) {
    toast.add({
      title: 'Nothing resized',
      description:
        'The frame did not answer with its sizes. Scroll to it and try again.',
      type: 'warning',
    })
    return
  }
  const changes = edits.flatMap((edit) =>
    edit && edit.declarations.length > 0
      ? [
          {
            key: edit.key,
            change: {
              kind: 'styles' as const,
              declarations: edit.declarations,
            },
          },
        ]
      : [],
  )
  if (changes.length > 0) await writeElements(page, changes)
}
