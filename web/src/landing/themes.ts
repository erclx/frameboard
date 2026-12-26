import { currentTheme, onThemeChange } from './nav'

/** A clip starts once this share of it shows, and stops below it. */
const IN_VIEW = 0.5

/**
 * What a reader last asked of one clip. `auto` follows the section, `on` was
 * started by its own button, and `off` was paused by it and stays paused.
 */
type Choice = 'auto' | 'on' | 'off'

interface Clip {
  readonly button: HTMLButtonElement
  readonly video: HTMLVideoElement
  inView: boolean
  choice: Choice
}

/**
 * Plays each `#themes` clip over its still while half of it shows, in the
 * page's theme. Only that theme's file loads until the reader switches. The
 * controls ship hidden, so a page with no scripts shows no dead one.
 */
export function wireThemes(root: ParentNode = document): void {
  const section = root.querySelector<HTMLButtonElement>(
    '#themes [data-pause-clips]',
  )
  const clips: Clip[] = [
    ...root.querySelectorAll<HTMLElement>('#themes [data-shot]'),
  ].flatMap((shot) => {
    const button = shot.querySelector<HTMLButtonElement>('[data-clip]')
    const video = shot.querySelector('video')
    return button && video
      ? [{ button, video, inView: false, choice: 'auto' }]
      : []
  })
  if (!section || clips.length === 0) return
  let held = prefersReducedMotion()

  const label = (clip: Clip, playing: boolean): void => {
    clip.button.setAttribute('aria-pressed', String(!playing))
    clip.button.setAttribute(
      'aria-label',
      `${playing ? 'Pause' : 'Play'} ${clip.button.dataset.clip ?? 'the clip'}`,
    )
  }

  const render = (clip: Clip): void => {
    const wanted =
      clip.inView && (clip.choice === 'on' || (clip.choice === 'auto' && !held))
    if (wanted && clip.video.paused) {
      // iOS Low Power Mode refuses play and leaves the still, so offer play.
      clip.video.play().catch(() => {
        if (clip.video.paused) label(clip, false)
      })
    } else if (!wanted && !clip.video.paused) {
      clip.video.pause()
    }
    label(clip, wanted)
  }

  const renderSection = (): void => {
    section.setAttribute('aria-pressed', String(held))
    section.textContent = held ? 'Play clips' : 'Pause clips'
  }

  section.addEventListener('click', () => {
    held = !held
    for (const clip of clips) {
      if (held && clip.choice === 'on') clip.choice = 'auto'
      render(clip)
    }
    renderSection()
  })

  for (const clip of clips) {
    clip.video.addEventListener('playing', () => {
      clip.video.dataset.started = ''
    })
    clip.button.addEventListener('click', () => {
      clip.choice = clip.video.paused ? 'on' : 'off'
      render(clip)
    })
  }

  const byVideo = new Map<Element, Clip>(
    clips.map((clip) => [clip.video, clip]),
  )
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const clip = byVideo.get(entry.target)
        if (!clip) continue
        clip.inView = entry.isIntersecting && entry.intersectionRatio >= IN_VIEW
        render(clip)
      }
    },
    { threshold: [0, IN_VIEW] },
  )
  for (const clip of clips) observer.observe(clip.video)

  const followTheme = (): void => {
    const theme = currentTheme()
    for (const clip of clips) {
      showTheme(clip.video, theme)
      render(clip)
    }
  }
  onThemeChange(followTheme)
  followTheme()
  renderSection()
  section.hidden = false
  for (const clip of clips) clip.button.hidden = false
}

/** Points a video at one theme's file, back on its still until that file plays. */
function showTheme(video: HTMLVideoElement, theme: 'light' | 'dark'): void {
  const src = video.dataset[theme]
  // Setting the same address again would restart a playing clip.
  if (!src || video.getAttribute('src') === src) return
  video.pause()
  delete video.dataset.started
  video.src = src
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
