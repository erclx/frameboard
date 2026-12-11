import type { Edge } from '@atlaskit/pragmatic-drag-and-drop-hitbox/types'

import { cn } from '@/client/lib/cn'

/**
 * The drop line of a Layers row, drawn on the edge a drag would land on, from
 * `left` pixels in where a nested row's line follows the depth it lands at.
 */
export function DropLine({ edge, left }: { edge: Edge | null; left?: number }) {
  if (edge === null) return null
  return (
    <span
      aria-hidden
      style={left === undefined ? undefined : { left }}
      className={cn(
        'pointer-events-none absolute right-1.5 z-10 h-0.5 rounded-[1px] bg-primary',
        left === undefined && 'left-5',
        "before:absolute before:-top-[3px] before:-left-[5px] before:size-2 before:rounded-full before:border-2 before:border-primary before:bg-sidebar before:content-['']",
        edge === 'top' ? '-top-px' : '-bottom-px',
      )}
    />
  )
}
