import {
  createRef,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react'

import { request } from './bridge/channel'
import { releaseShown, shownHashOf, subscribeShown } from './bridge/shown'

/** How long a still waits on a page that announced its bytes and is still loading, such as one held by a slow image. */
const ANNOUNCED_WAIT_MS = 1000

/** How long a still stays over a page that never loads or announces itself. */
const STILL_MAX_MS = 3000

/** One iframe a view draws, its ref held with it so each page's effects follow their own. */
interface Page {
  id: number
  src: string | null
  iframe: RefObject<HTMLIFrameElement | null>
}

export interface FramePages {
  /** The page every reader asks, selects in, and types in. */
  live: Page
  /** The last painted page, a picture over `live` until that has painted. */
  still: Page | null
  /** Takes the still off at once. */
  drop: () => void
}

type Held = Omit<FramePages, 'drop'>

/** The pages once the address moved, the first shown one staying through a second move. */
function turned({ live, still }: Held, src: string | null, keeps: boolean) {
  if (!keeps || src === null || live.src === null) {
    return { live: { ...live, src }, still: null }
  }
  const next = { id: live.id + 1, src, iframe: createRef<HTMLIFrameElement>() }
  return { live: next, still: still ?? live }
}

/**
 * The page at `src`, live at once in an iframe of its own, and over it the
 * one it replaces, frozen and let go. The one iframe goes to each address
 * without `keeps`, or before its page announces itself and can be frozen.
 */
export function useFramePages(src: string | null, keeps = true): FramePages {
  const [held, setHeld] = useState<Held>(() => ({
    live: { id: 0, src, iframe: createRef() },
    still: null,
  }))
  const { live, still } = held
  const announced = useSyncExternalStore(subscribeShown, () => {
    const element = live.iframe.current
    return element !== null && shownHashOf(element) !== null
  })
  // Over a still the page between is never shown, so it needs no word of its own.
  const turns = keeps && (announced || still !== null)
  if (live.src !== src) setHeld(turned(held, src, turns))
  else if (still && !keeps) setHeld({ live, still: null })
  const drop = useCallback(
    () => setHeld((now) => (now.still ? { live: now.live, still: null } : now)),
    [],
  )

  // Before any passive effect lets go of the old page, so no close undoes what it shows.
  useLayoutEffect(() => {
    const old = still?.iframe.current
    if (!old) return
    void request(old, 'hold-still', {})
    releaseShown(old)
    if (document.activeElement === old) live.iframe.current?.focus()
  }, [live, still])

  return { live, still, drop }
}

/**
 * Takes the still off two paints after the live page loads, once `ready`, or
 * after a wait for one that loads slowly or never, so a landed edit shows.
 */
export function useStillUntilPainted(
  { live, still, drop }: FramePages,
  ready = true,
): void {
  const covered = still !== null
  const [loaded, setLoaded] = useState<Page | null>(null)
  // Ahead of the page's first task, since a passive effect could miss its load.
  useLayoutEffect(() => {
    const element = live.iframe.current
    if (!covered || !element) return
    const load = () => setLoaded(live)
    let waiting: ReturnType<typeof setTimeout> | undefined
    const stop = subscribeShown((changed) => {
      if (changed !== element || shownHashOf(element) === null) return
      waiting ??= setTimeout(load, ANNOUNCED_WAIT_MS)
    })
    element.addEventListener('load', load, { once: true })
    const limit = setTimeout(drop, STILL_MAX_MS)
    return () => {
      stop()
      element.removeEventListener('load', load)
      clearTimeout(waiting)
      clearTimeout(limit)
    }
  }, [live, covered, drop])

  const painting = covered && ready && loaded === live
  useEffect(() => {
    if (!painting) return
    let paints = 0
    let frame = requestAnimationFrame(function paint() {
      if (paints === 2) return drop()
      paints += 1
      frame = requestAnimationFrame(paint)
    })
    return () => cancelAnimationFrame(frame)
  }, [painting, drop])
}

/** The pages of a view that shows each as soon as it has painted. */
export function useFrameStill(src: string | null, keeps = true): FramePages {
  const pages = useFramePages(src, keeps)
  useStillUntilPainted(pages)
  return pages
}

/** Whether a still covers the live page of the frame `ref` names, so what shows is older than what a reader hears. */
export function useIsCovered(
  container: HTMLElement | null,
  ref: string | undefined,
): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!container) return () => {}
      const stills = new MutationObserver(changed)
      stills.observe(container, { childList: true, subtree: true })
      return () => stills.disconnect()
    },
    [container],
  )
  return useSyncExternalStore(subscribe, () => {
    if (!container || ref === undefined) return false
    const live = container.querySelector(
      `[data-frame="${CSS.escape(ref)}"] iframe`,
    )
    return live?.nextElementSibling?.matches('[data-still]') ?? false
  })
}
