import type { Theme } from './theme'

/**
 * The meta tag `publish` writes into its copy of the client's page, which
 * alone turns the client's static mode on, so a served board never takes it.
 */
export const PUBLISHED_META = 'frameboard-static'

/** Where a published copy holds its board, read in place of the socket. */
export const SNAPSHOT_PATH = '/snapshot.json'

/** Where a published copy holds home's pre-rendered thumbnails. */
export const PUBLISHED_THUMBNAILS = '/thumbnails'

/** Where a published copy holds each project's own transitions, as the route answers them. */
export const PUBLISHED_TRANSITIONS = '/transitions'

/** The path of one project's own transitions record in a published copy. */
export function publishedTransitionsPath(project: string): string {
  return `${PUBLISHED_TRANSITIONS}/${encodeURIComponent(project)}.json`
}

/**
 * The stamp a published copy's snapshot gives each thumbnail it holds, since
 * a published file never changes under the copy.
 */
export const PUBLISHED_STAMP = 'published'

/**
 * The path of one frame's thumbnail in one theme in a published copy, each
 * ref segment encoded as the host decodes it back to the file written.
 */
export function publishedThumbnailPath(ref: string, theme: Theme): string {
  const segments = ref.split('/').map(encodeURIComponent).join('/')
  return `${PUBLISHED_THUMBNAILS}/${theme}/${segments}.png`
}
