import { describe, expect, it } from 'vitest'

import { publishedThumbnailPath } from './publish'

describe('publishedThumbnailPath', () => {
  it('names the file under its theme, one folder per ref segment', () => {
    expect(publishedThumbnailPath('studio/home/hero', 'dark')).toBe(
      '/thumbnails/dark/studio/home/hero.png',
    )
  })

  it('encodes a space and keeps a dot, as a host decodes them back to the file', () => {
    expect(publishedThumbnailPath('my studio/v1.2/hero card', 'light')).toBe(
      '/thumbnails/light/my%20studio/v1.2/hero%20card.png',
    )
  })
})
