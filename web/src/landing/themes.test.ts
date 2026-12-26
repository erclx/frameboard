import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { wireThemes } from './themes'

const STEMS = ['slides', 'devices', 'play', 'images-3d', 'kits', 'hand-edits']

function renderThemes(): HTMLElement {
  // canon-allow-embedded: the themes section markup the playback wiring runs against, kept beside the test
  document.body.innerHTML = `
    <section id="themes">
      <button type="button" data-pause-clips hidden aria-pressed="false">Pause clips</button>
      ${STEMS.map(
        (stem) => `
        <div data-shot>
          <img alt="${stem} still" />
          <video id="${stem}" data-light="/themes/${stem}.mp4" data-dark="/themes/${stem}-dark.mp4" muted loop playsinline preload="none"></video>
          <button type="button" hidden aria-pressed="true" aria-label="Play the ${stem} clip" data-clip="the ${stem} clip"></button>
        </div>`,
      ).join('')}
    </section>`
  return document.body
}

/** Stands in for IntersectionObserver, which jsdom lacks, and lets a test move clips in and out of view. */
class FakeObserver {
  static current: FakeObserver | undefined

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeObserver.current = this
  }

  observe(): void {}

  disconnect(): void {}

  show(stem: string, ratio: number): void {
    const target = document.getElementById(stem)
    if (!target) throw new Error(`no clip ${stem}`)
    const entry = {
      target,
      isIntersecting: ratio > 0,
      intersectionRatio: ratio,
    } as unknown as IntersectionObserverEntry
    this.callback([entry], this as unknown as IntersectionObserver)
  }
}

function observer(): FakeObserver {
  if (!FakeObserver.current) throw new Error('wireThemes observed nothing')
  return FakeObserver.current
}

const systemThemeListeners = new Set<() => void>()

function stubSystem({
  reduce = false,
  dark = false,
}: {
  reduce?: boolean
  dark?: boolean
} = {}): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : dark,
    addEventListener: (_type: string, listener: () => void) =>
      systemThemeListeners.add(listener),
  }))
}

function clip(stem: string): HTMLVideoElement {
  const video = document.getElementById(stem)
  if (!(video instanceof HTMLVideoElement)) throw new Error(`no clip ${stem}`)
  return video
}

function clipButton(stem: string): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(`the ${stem} clip`) })
}

function playing(): string[] {
  return STEMS.filter((stem) => !clip(stem).paused)
}

beforeEach(() => {
  // jsdom implements no playback, so play and pause flip `paused` the way a browser does.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { value: false, configurable: true })
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { value: true, configurable: true })
  })
  vi.stubGlobal('IntersectionObserver', FakeObserver)
  stubSystem()
})

afterEach(async () => {
  // Every page wired so far still watches the theme, so reset it before the stubs go.
  document.documentElement.removeAttribute('data-theme')
  await Promise.resolve()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  FakeObserver.current = undefined
  systemThemeListeners.clear()
  document.body.innerHTML = ''
})

describe('wireThemes', () => {
  it('shows the section pause and each clip button once scripts run', () => {
    wireThemes(renderThemes())

    expect(screen.getByRole('button', { name: 'Pause clips' })).toBeVisible()
    expect(clipButton('slides')).toBeVisible()
  })

  it('plays a clip once half of it is in view', () => {
    wireThemes(renderThemes())

    observer().show('slides', 0.5)

    expect(playing()).toEqual(['slides'])
  })

  it('leaves a clip under half in view paused', () => {
    wireThemes(renderThemes())

    observer().show('slides', 0.4)

    expect(playing()).toEqual([])
  })

  it('pauses a clip as it leaves view', () => {
    wireThemes(renderThemes())
    observer().show('slides', 1)

    observer().show('slides', 0.2)

    expect(playing()).toEqual([])
  })

  it('marks a playing clip button as not paused', () => {
    wireThemes(renderThemes())

    observer().show('devices', 1)

    expect(clipButton('devices')).toHaveAttribute('aria-pressed', 'false')
    expect(clipButton('devices')).toHaveAccessibleName('Pause the devices clip')
  })
})

describe('the section pause', () => {
  it('holds every clip, including ones entering view after it', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    observer().show('devices', 1)

    await user.click(screen.getByRole('button', { name: 'Pause clips' }))
    observer().show('play', 1)

    expect(playing()).toEqual([])
    expect(screen.getByRole('button', { name: 'Play clips' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('resumes only the clips in view on play', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    observer().show('devices', 1)
    await user.click(screen.getByRole('button', { name: 'Pause clips' }))
    observer().show('devices', 0)

    await user.click(screen.getByRole('button', { name: 'Play clips' }))

    expect(playing()).toEqual(['slides'])
  })

  it('stops a clip started by its own button', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    await user.click(screen.getByRole('button', { name: 'Pause clips' }))
    observer().show('kits', 1)
    await user.click(clipButton('kits'))

    await user.click(screen.getByRole('button', { name: 'Play clips' }))
    await user.click(screen.getByRole('button', { name: 'Pause clips' }))

    expect(playing()).toEqual([])
  })
})

describe('a clip button', () => {
  it('pauses its own clip and leaves the others playing', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    observer().show('devices', 1)

    await user.click(clipButton('slides'))

    expect(playing()).toEqual(['devices'])
    expect(clipButton('slides')).toHaveAccessibleName('Play the slides clip')
  })

  it('plays its clip again on a second press', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    await user.click(clipButton('slides'))

    await user.click(clipButton('slides'))

    expect(playing()).toEqual(['slides'])
  })

  it('keeps a clip paused by hand paused as it re-enters view', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    await user.click(clipButton('slides'))
    observer().show('slides', 0)

    observer().show('slides', 1)

    expect(playing()).toEqual([])
  })

  it('keeps a clip paused by hand paused when the section plays again', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    observer().show('devices', 1)
    await user.click(clipButton('slides'))
    await user.click(screen.getByRole('button', { name: 'Pause clips' }))

    await user.click(screen.getByRole('button', { name: 'Play clips' }))

    expect(playing()).toEqual(['devices'])
  })

  it('leaves the still up when the browser refuses to play', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(
      new DOMException('refused', 'NotAllowedError'),
    )
    wireThemes(renderThemes())

    observer().show('slides', 1)
    await Promise.resolve()

    expect(playing()).toEqual([])
  })

  it('offers play on a clip whose play the browser refused', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(
      new DOMException('refused', 'NotAllowedError'),
    )
    wireThemes(renderThemes())

    observer().show('slides', 1)

    await waitFor(() =>
      expect(clipButton('slides')).toHaveAccessibleName('Play the slides clip'),
    )
    expect(clipButton('slides')).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('under reduced motion', () => {
  it('starts no clip in view and reads the section control as play', () => {
    stubSystem({ reduce: true })
    wireThemes(renderThemes())

    observer().show('slides', 1)
    observer().show('devices', 1)

    expect(playing()).toEqual([])
    expect(screen.getByRole('button', { name: 'Play clips' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('plays only the clip whose button is pressed', async () => {
    stubSystem({ reduce: true })
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    observer().show('devices', 1)

    await user.click(clipButton('devices'))

    expect(playing()).toEqual(['devices'])
  })
})

describe('the still under a clip', () => {
  it('stays until its clip has a picture to show', () => {
    wireThemes(renderThemes())
    observer().show('slides', 1)

    expect(clip('slides')).not.toHaveAttribute('data-started')
    clip('slides').dispatchEvent(new Event('playing'))

    expect(clip('slides')).toHaveAttribute('data-started')
  })
})

describe('the theme shown', () => {
  function switchTo(theme: 'light' | 'dark'): void {
    document.documentElement.setAttribute('data-theme', theme)
  }

  it('plays the light clip to a light reader', () => {
    wireThemes(renderThemes())

    observer().show('slides', 1)

    expect(playing()).toEqual(['slides'])
    expect(clip('slides')).toHaveAttribute('src', '/themes/slides.mp4')
  })

  it('plays the dark clip to a stored dark reader', () => {
    switchTo('dark')
    wireThemes(renderThemes())

    observer().show('slides', 1)

    expect(playing()).toEqual(['slides'])
    expect(clip('slides')).toHaveAttribute('src', '/themes/slides-dark.mp4')
  })

  it('plays the dark clip to a dark system reader', () => {
    stubSystem({ dark: true })
    wireThemes(renderThemes())

    observer().show('slides', 1)

    expect(playing()).toEqual(['slides'])
    expect(clip('slides')).toHaveAttribute('src', '/themes/slides-dark.mp4')
  })

  it('offers the section pause and each clip button in dark', () => {
    switchTo('dark')
    wireThemes(renderThemes())

    expect(screen.getByRole('button', { name: 'Pause clips' })).toBeVisible()
    expect(clipButton('slides')).toBeVisible()
  })

  it('swaps a playing clip for the other theme and keeps it playing', async () => {
    wireThemes(renderThemes())
    observer().show('slides', 1)

    switchTo('dark')

    await waitFor(() =>
      expect(clip('slides')).toHaveAttribute('src', '/themes/slides-dark.mp4'),
    )
    expect(playing()).toEqual(['slides'])
    expect(clipButton('slides')).toHaveAccessibleName('Pause the slides clip')
  })

  it('swaps back on a switch to light', async () => {
    switchTo('dark')
    wireThemes(renderThemes())
    observer().show('slides', 1)

    switchTo('light')

    await waitFor(() =>
      expect(clip('slides')).toHaveAttribute('src', '/themes/slides.mp4'),
    )
    expect(playing()).toEqual(['slides'])
  })

  it('keeps a clip paused by hand paused across a switch', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    observer().show('devices', 1)
    await user.click(clipButton('slides'))

    switchTo('dark')

    await waitFor(() =>
      expect(clip('slides')).toHaveAttribute('src', '/themes/slides-dark.mp4'),
    )
    expect(playing()).toEqual(['devices'])
    expect(clipButton('slides')).toHaveAccessibleName('Play the slides clip')
  })

  it('keeps the section pause across a switch', async () => {
    const user = userEvent.setup()
    wireThemes(renderThemes())
    observer().show('slides', 1)
    await user.click(screen.getByRole('button', { name: 'Pause clips' }))

    switchTo('dark')

    await waitFor(() =>
      expect(clip('slides')).toHaveAttribute('src', '/themes/slides-dark.mp4'),
    )
    expect(playing()).toEqual([])
    expect(screen.getByRole('button', { name: 'Play clips' })).toBeVisible()
  })

  it('brings the still back until the other clip has a picture to show', async () => {
    wireThemes(renderThemes())
    observer().show('slides', 1)
    clip('slides').dispatchEvent(new Event('playing'))

    switchTo('dark')

    await waitFor(() =>
      expect(clip('slides')).not.toHaveAttribute('data-started'),
    )
  })

  it('follows the system theme as it turns dark', () => {
    wireThemes(renderThemes())
    observer().show('slides', 1)

    stubSystem({ dark: true })
    for (const listener of systemThemeListeners) listener()

    expect(playing()).toEqual(['slides'])
    expect(clip('slides')).toHaveAttribute('src', '/themes/slides-dark.mp4')
  })

  it('leaves a started clip alone as the system turns under a stored theme', () => {
    switchTo('light')
    wireThemes(renderThemes())
    observer().show('slides', 1)
    clip('slides').dispatchEvent(new Event('playing'))

    stubSystem({ dark: true })
    for (const listener of systemThemeListeners) listener()

    expect(clip('slides')).toHaveAttribute('src', '/themes/slides.mp4')
    expect(clip('slides')).toHaveAttribute('data-started')
  })

  it('starts no dark clip under reduced motion', () => {
    stubSystem({ reduce: true, dark: true })
    wireThemes(renderThemes())

    observer().show('slides', 1)

    expect(playing()).toEqual([])
  })
})
