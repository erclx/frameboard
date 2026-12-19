import { shownHashOf, subscribeShown } from '../bridge/shown'
import { liveIframe } from '../frame-dom'
import { treeOf, trees } from './tree'

/** How long a question waits at most on a frame that never shows its page again. */
const RELOAD_WAIT_MS = 2000

/**
 * Whether a frame's page is up and shows the bytes its tree names, at once for
 * a tree the server refused. Its iframe is read each time, since a reload
 * shows the new page in another.
 */
function settled(ref: string): boolean {
  if (trees.store.getState().byRef[ref]?.status === 'refused') return true
  const iframe = liveIframe(ref)
  const shown = iframe && shownHashOf(iframe)
  const tree = treeOf(ref)
  return shown !== null && (tree === null || tree.hash === shown)
}

/** Resolves once the frame settles, or after the wait for one that never does. */
function onceSettled(ref: string): Promise<void> {
  if (settled(ref)) return Promise.resolve()
  return new Promise((resolve) => {
    const check = () => {
      if (settled(ref)) done()
    }
    const stops = [subscribeShown(check), trees.store.subscribe(check)]
    const timer = setTimeout(done, RELOAD_WAIT_MS)
    function done() {
      for (const stop of stops) stop()
      clearTimeout(timer)
      resolve()
    }
  })
}

/**
 * Asks a frame a question about its page through a reload an earlier edit
 * brings, which would lose the question with the page it went to. One the
 * page took with it, or answered at older bytes than the tree, is asked again.
 */
export async function askThroughReload<T>(
  ref: string | undefined,
  ask: () => Promise<T>,
): Promise<T> {
  const iframe = ref === undefined ? null : liveIframe(ref)
  if (ref === undefined || !iframe) return ask()
  let gone = false
  let stop = () => {}
  const left = new Promise<void>((resolve) => {
    stop = subscribeShown((changed) => {
      if (changed !== iframe || shownHashOf(iframe) !== null) return
      gone = true
      resolve()
    })
  })
  const answer = ask()
  await Promise.race([answer, left])
  stop()
  if (!gone && settled(ref)) return answer
  await onceSettled(ref)
  return ask()
}
