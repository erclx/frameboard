import { toast } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { BoardWriteError, writeBoard } from '@/client/live/write'
import type { UnwrapPlace } from '@/shared/frame-bridge/messages'
import type { UnwrapResult } from '@/shared/records/edit'

import { request } from '../bridge/channel'
import { shownHashOf } from '../bridge/shown'
import { WaitDropped } from '../claims/waiting'
import { askThroughReload } from '../element/through-reload'
import { catchUpTree, treeOf } from '../element/tree'
import { liveIframe } from '../frame-dom'
import { inFrameTurn, type Landed, sentence } from '../inspector/element/write'
import {
  awaitHash,
  type ElementKey,
  rememberHash,
  selectElements,
  selectionStore,
} from '../selection'
import type { PlaceDeps } from './write'

/** Where a container's children stand with it gone, null where no page showing its bytes answers. */
async function placesWithout({
  frame,
  hash,
  index,
}: ElementKey): Promise<UnwrapPlace[] | null> {
  return askThroughReload(frame, async () => {
    const iframe = liveIframe(frame)
    return iframe && shownHashOf(iframe) === hash
      ? request(iframe, 'unwrap-places', { index, hash })
      : null
  })
}

/** Whether the frame's tree lists the element out of the flow, where its children have places to keep. */
function isPlaced({ frame, hash, index }: ElementKey): boolean {
  const tree = treeOf(frame)
  return (
    tree?.hash === hash &&
    tree.elements.some((row) => row.index === index && row.placed)
  )
}

/**
 * Puts a container's children in its place and drops it, in the frame's turn,
 * selecting them, a placed container's standing where they drew. Every index
 * after it moves back one, so a queued edit goes from its own hash.
 */
export async function unwrapElement(
  page: string,
  key: ElementKey,
  {
    selection = selectionStore,
    live = liveStore,
    send = fetch,
    notify = (refusal) => toast.add({ ...refusal, type: 'warning' }),
    catchUp = catchUpTree,
  }: Omit<PlaceDeps, 'mode' | 'size'> & {
    /** Brings the frame's element tree up to the bytes the write answered, `catchUpTree` by default. */
    catchUp?: (ref: string, hash: string) => Promise<void>
  } = {},
): Promise<boolean> {
  const ref = key.frame
  const holder = live.getState().claims[ref]
  if (holder) {
    notify({
      title: 'Container kept',
      description: `${holder.tag} is editing ${ref.split('/').at(-1) ?? ref}, so nothing was written.`,
    })
    return false
  }
  // Read at the press, while the page still shows the bytes it named.
  const asked = placesWithout(key)
  const landed = await inFrameTurn(ref, async (prior): Promise<Landed> => {
    const [before, read] = await Promise.all([prior, asked])
    if (before === null) return null
    if (read === null && isPlaced(key)) {
      notify({
        title: 'Container kept',
        description:
          'The frame is not drawn yet, so nothing was written. Bring it into view and try again.',
      })
      return null
    }
    const places = read ?? []
    const follows = before !== undefined && before.from.includes(key.hash)
    const rebased = follows && (!before.shifted || before.at.has(key.index))
    const from = rebased ? before.to : key.hash
    const index = rebased ? (before.at.get(key.index) ?? key.index) : key.index
    const done = awaitHash(ref)
    rememberHash(ref, from)
    try {
      const answer = await writeBoard<UnwrapResult>(
        '/api/frames/unwrap',
        {
          ref,
          hash: from,
          index,
          ...(places.length > 0
            ? {
                places: places.map((place) => ({
                  ...place,
                  index: place.index + index - key.index,
                  pin: true,
                })),
              }
            : {}),
        },
        'POST',
        send,
      )
      rememberHash(ref, answer.hash)
      if (selection.getState().page === page) {
        selectElements(
          selection,
          page,
          answer.children.map((child) => ({
            frame: ref,
            index: child,
            hash: answer.hash,
          })),
        )
      }
      done()
      // The turn holds until Layers reads the shifted tree, or a failed read leaves it.
      await catchUp(ref, answer.hash).catch(() => {})
      return { from: [from], to: answer.hash, at: new Map(), shifted: true }
    } catch (error) {
      if (!(error instanceof WaitDropped)) {
        notify({
          title: 'Container kept',
          description:
            error instanceof BoardWriteError
              ? sentence(error.message)
              : 'The board could not be reached, so nothing was written.',
        })
      }
      return null
    } finally {
      done()
    }
  })
  return landed !== null
}
