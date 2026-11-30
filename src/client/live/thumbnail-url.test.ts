import { afterEach, describe, expect, it } from 'vitest'

import { thumbnailUrl } from './thumbnail-url'

describe('thumbnailUrl', () => {
  let marker: HTMLMetaElement | undefined

  afterEach(() => {
    marker?.remove()
    marker = undefined
  })

  it("asks the server's route for the stamp on a served board", () => {
    expect(thumbnailUrl('studio/home/hero', 'dark', 'r1-0-640x400')).toBe(
      '/api/thumbnails/png?ref=studio%2Fhome%2Fhero&theme=dark&v=r1-0-640x400',
    )
  })

  it('names the pre-rendered file in a published copy, since a static host reads no query', () => {
    marker = document.createElement('meta')
    marker.name = 'frameboard-static'
    document.head.append(marker)

    expect(thumbnailUrl('studio/home/hero', 'dark', 'published')).toBe(
      '/thumbnails/dark/studio/home/hero.png',
    )
  })
})
