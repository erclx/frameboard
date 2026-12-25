/** The space the Close button and the bar need above an open film. */
const ROOM_ABOVE = 124

/**
 * Swaps the hero picture for an inline film player with sound, the press on
 * Watch the film being the gesture that allows audio. The picture's nodes stay
 * hidden rather than leaving, so the theme switch still reaches their sources.
 */
export function wireFilmPlayer(root: ParentNode = document): void {
  const shot = root.querySelector<HTMLElement>('[data-film]')
  const play = root.querySelector<HTMLElement>('[data-play]')
  const close = shot?.querySelector<HTMLButtonElement>('[data-close]')
  if (!shot || !play || !close) return

  let hero: { element: HTMLElement; hidden: HTMLElement['hidden'] }[] = []
  let video: HTMLVideoElement | null = null

  const backToHero = (): void => {
    if (!video) return
    document.removeEventListener('keydown', onKeydown)
    video.remove()
    video = null
    close.hidden = true
    shot.removeAttribute('data-open')
    for (const { element, hidden } of hero) element.hidden = hidden
    play.focus({ preventScroll: true })
  }

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !document.fullscreenElement) backToHero()
  }

  const open = (): HTMLVideoElement => {
    hero = [...shot.children]
      .filter((child): child is HTMLElement => child instanceof HTMLElement)
      .filter((child) => child !== close)
      .map((element) => ({ element, hidden: element.hidden }))
    for (const { element } of hero) element.hidden = true
    const player = document.createElement('video')
    player.className = 'aspect-video rounded-control bg-black'
    player.src = '/film.mp4'
    player.controls = true
    player.playsInline = true
    player.setAttribute('aria-label', 'The Frameboard launch film')
    player.addEventListener('ended', backToHero)
    shot.prepend(player)
    shot.setAttribute('data-open', '')
    close.hidden = false
    document.addEventListener('keydown', onKeydown)
    return player
  }

  close.addEventListener('click', backToHero)
  play.addEventListener('click', (event) => {
    event.preventDefault()
    video ??= open()
    const { top, bottom } = shot.getBoundingClientRect()
    if (bottom > window.innerHeight) {
      window.scrollTo({ top: window.scrollY + top - ROOM_ABOVE })
    }
    video.focus({ preventScroll: true })
    // Closing the film before it starts rejects this, with nothing left to show.
    video.play().catch(() => undefined)
  })
}
