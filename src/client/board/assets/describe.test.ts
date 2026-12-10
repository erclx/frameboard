import { describe, expect, it } from 'vitest'

import { liveStore } from '@/client/live/store'
import type { AssetFile } from '@/shared/records/assets'

import {
  assetUrl,
  describeAsset,
  describeUsage,
  formatLength,
  formatSize,
  frameLabel,
  linkPath,
  stemOf,
  tileLabel,
} from './describe'

describe('describeAsset', () => {
  it.each<[AssetFile, string[]]>([
    [{ path: 'hero.png', kind: 'image', size: 1_200_000 }, ['image', '1.2 MB']],
    [{ path: 'loader.gif', kind: 'gif', size: 240_000 }, ['GIF', '240 KB']],
    [{ path: 'logo.svg', kind: 'svg', size: 2_000 }, ['SVG', '2 KB']],
    [{ path: 'Inter.woff2', kind: 'font', size: 98_000 }, ['font', '98 KB']],
    [{ path: 'demo.mp4', kind: 'video', size: 4_100_000 }, ['video', '4.1 MB']],
    [{ path: 'phone.glb', kind: 'model', size: 5_576 }, ['model', '6 KB']],
    [
      { path: 'shared.css', kind: 'stylesheet', size: 3_000 },
      ['stylesheet', '3 KB'],
    ],
  ])('draws %j as %s', (file, line) => {
    expect(describeAsset(file)).toEqual(line)
  })
})

describe('describeUsage', () => {
  const file: AssetFile = { path: 'logo.svg', kind: 'svg', size: 1 }

  it.each<[number, string]>([
    [0, 'Unused'],
    [1, '1 frame'],
    [3, '3 frames'],
  ])('names %i linking frames as %s', (frames, line) => {
    expect(describeUsage({ ...file, frames })).toBe(line)
  })

  it('names nothing where the listing carries no count', () => {
    expect(describeUsage(file)).toBeNull()
  })
})

describe('formatSize', () => {
  it('counts bytes under a kilobyte and drops a trailing .0', () => {
    expect(formatSize(0)).toBe('0 B')
    expect(formatSize(999)).toBe('999 B')
    expect(formatSize(2_000_000)).toBe('2 MB')
  })

  it('moves to megabytes rather than showing 1000 KB', () => {
    expect(formatSize(999_999)).toBe('1 MB')
  })
})

describe('formatLength', () => {
  it('shows minutes and seconds under an hour, rounded down', () => {
    expect(formatLength(8.9)).toBe('0:08')
    expect(formatLength(605)).toBe('10:05')
  })

  it('adds hours past an hour', () => {
    expect(formatLength(3725)).toBe('1:02:05')
  })

  it('reads a length that is not finite as 0:00', () => {
    expect(formatLength(Number.POSITIVE_INFINITY)).toBe('0:00')
    expect(formatLength(Number.NaN)).toBe('0:00')
  })
})

describe('linkPath', () => {
  it('walks one level up to the project assets', () => {
    expect(linkPath('hero.png')).toBe('../assets/hero.png')
  })

  it('encodes each segment and keeps the slashes', () => {
    expect(linkPath('img/Hero Image#1.png')).toBe(
      '../assets/img/Hero%20Image%231.png',
    )
  })
})

describe('assetUrl', () => {
  it("points at the frame port's route for the project assets", () => {
    liveStore.setState({ framePort: 47123 })

    expect(assetUrl('my studio', 'img/a b.png')).toBe(
      `http://${location.hostname}:47123/frames/my%20studio/assets/img/a%20b.png`,
    )
  })

  it("stays on the board's own port before the frame port arrives", () => {
    liveStore.setState({ framePort: null })

    expect(assetUrl('studio', 'a.png')).toBe('/frames/studio/assets/a.png')
  })
})

describe('stemOf', () => {
  it('splits at the last dot, keeping the dot with the extension', () => {
    expect(stemOf('hero.v2.png')).toEqual({
      stem: 'hero.v2',
      extension: '.png',
    })
  })

  it('takes a name with no dot, or a leading dot alone, whole as the stem', () => {
    expect(stemOf('LICENSE')).toEqual({ stem: 'LICENSE', extension: '' })
    expect(stemOf('.env')).toEqual({ stem: '.env', extension: '' })
  })
})

describe('tileLabel', () => {
  it('holds the caption as drawn ahead of the size, so the name contains the visible text', () => {
    expect(
      tileLabel({
        path: 'img/lake.jpg',
        kind: 'image',
        size: 2_000,
        frames: 1,
      }),
    ).toBe('Copy path of img/lake.jpg, image, 1 frame, 2 KB')
  })

  it('uses the kind and size caption a listing with no counts draws', () => {
    expect(tileLabel({ path: 'lake.jpg', kind: 'image', size: 2_000 })).toBe(
      'Copy path of lake.jpg, image, 2 KB',
    )
  })
})

describe('frameLabel', () => {
  it('names a frame by its page and its own name', () => {
    expect(frameLabel('studio/home/hero')).toBe('home / hero')
  })
})
