import { isPublishedCopy } from '@/client/live/published'
import { useLive } from '@/client/live/store'

/** True once the server has said this tab reads, and false before it answers. */
export function useViewOnly(): boolean {
  return useLive(
    (state) => state.connected && state.accessKnown && !state.canWrite,
  )
}

/** True in a tab that reads on a server started with the Edit button. */
export function useEditOffered(): boolean {
  const viewOnly = useViewOnly()
  const offered = useLive((state) => state.editButton)
  return viewOnly && offered
}

/**
 * The line a reading tab shows where it offers no Edit button, a published
 * copy saying what it is, since its visitor has no command to run.
 */
export function viewOnlyLine(): string {
  return isPublishedCopy()
    ? 'Published copy. View only'
    : 'View only. Run frameboard open to edit'
}
