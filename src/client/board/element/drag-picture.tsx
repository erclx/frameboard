import { useState } from 'react'
import { useStore } from 'zustand'

import { useLive } from '@/client/live/store'
import { useFrameTheme } from '@/client/theme/store'
import type { FrameRecord } from '@/shared/records/list'

import { OUTLINE } from '../geometry/draw'
import { OVERLAY_Z } from '../geometry/overlay'
import { carriedStore, type DragCopy } from '../place/tool'
import { droppedOnLeave, pictureUrl } from './overflow'

/** The copies an Alt drag would land, each following the pointer while its original holds. */
export function DragPictures({ frames }: { frames: readonly FrameRecord[] }) {
  const copies = useStore(carriedStore, (state) => state.copies)
  return copies.map(({ key, box }) => {
    const frame = frames.find(({ ref }) => ref === key.frame)
    return frame ? (
      <DragPicture
        key={`${key.hash}-${key.index}`}
        element={key}
        box={box}
        frame={frame}
      />
    ) : null
  })
}

interface DragPictureProps {
  element: DragCopy['key']
  /** Where the drag holds it on the canvas. */
  box: DragCopy['box']
  frame: FrameRecord
}

/** One element's picture at the drag's box, an outline alone until the picture loads. */
function DragPicture({ element, box, frame }: DragPictureProps) {
  const theme = useFrameTheme(frame.ref)
  const version = useLive(
    ({ reloads, kept }) => (reloads[frame.ref] ?? 0) - (kept[frame.ref] ?? 0),
  )
  // Held from the press, since the reload a copy brings leaves these bytes behind.
  const [picture] = useState(() =>
    pictureUrl(element, frame.box, theme, version),
  )
  const [loaded, setLoaded] = useState(false)
  const landing = useStore(carriedStore, (state) => state.landing)
  return (
    <div
      data-drag-picture
      aria-hidden
      className="pointer-events-none absolute"
      style={{
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
        outline: loaded ? undefined : OUTLINE,
        zIndex: OVERLAY_Z,
      }}
    >
      {landing && !loaded ? null : (
        <img
          ref={droppedOnLeave}
          src={picture}
          alt=""
          draggable={false}
          className="block size-full max-w-none"
          onLoad={() => setLoaded(true)}
          // A picture the server cannot render leaves the outline, never a broken image.
          hidden={!loaded}
        />
      )}
    </div>
  )
}
