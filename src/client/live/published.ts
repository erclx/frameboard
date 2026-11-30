import { PUBLISHED_META } from '@/shared/publish'

/** Whether this page is a published copy, read off the marker only `publish` writes. */
export function isPublishedCopy(doc: Document = document): boolean {
  return doc.querySelector(`meta[name="${PUBLISHED_META}"]`) !== null
}
