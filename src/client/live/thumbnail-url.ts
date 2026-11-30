import { publishedThumbnailPath } from '@/shared/publish'
import type { Theme } from '@/shared/theme'

import { isPublishedCopy } from './published'

/**
 * The address of a frame's stored thumbnail at `stamp`, which home and the
 * slide overview both draw, or a published copy's pre-rendered file, since a
 * static host answers a path and never a query.
 */
export function thumbnailUrl(ref: string, theme: Theme, stamp: string): string {
  if (isPublishedCopy()) return publishedThumbnailPath(ref, theme)
  return `/api/thumbnails/png?${new URLSearchParams({ ref, theme, v: stamp })}`
}
