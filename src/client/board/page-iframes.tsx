import type { ComponentProps } from 'react'

import { cn } from '@/client/lib/cn'

import type { FramePages } from './frame-still'

/** Marks a page drawn as a picture alone, which a lookup of a frame's live page passes over. */
const STILL = { inert: true, 'data-still': true }

interface PageIframesProps extends Omit<
  ComponentProps<'iframe'>,
  'ref' | 'src'
> {
  pages: FramePages
  /** Classes on the live page alone. */
  liveClassName?: string
}

/**
 * The live page's iframe first, which every lookup of a frame's iframe takes,
 * then the still over it. Neither node ever moves, since a moved one reloads.
 */
export function PageIframes({
  pages: { live, still },
  title,
  className,
  liveClassName,
  style,
  'aria-busy': busy,
  ...shared
}: PageIframesProps) {
  return (
    <>
      <iframe
        key={live.id}
        ref={live.iframe}
        title={title}
        src={live.src ?? undefined}
        aria-busy={busy}
        className={cn(className, liveClassName)}
        // Clear under the still, since a see-through or dimmed page would show both.
        style={still ? { ...style, opacity: 0 } : style}
        {...shared}
      />
      {still ? (
        <iframe
          key={still.id}
          ref={still.iframe}
          title=""
          src={still.src ?? undefined}
          className={cn(className, 'absolute inset-0')}
          style={style}
          {...shared}
          {...STILL}
        />
      ) : null}
    </>
  )
}
