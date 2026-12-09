import { useRoute } from 'wouter'

import { useMode } from '@/client/board/mode'
import { cn } from '@/client/lib/cn'

import {
  EditAccessButton,
  EditAccessDialog,
  type EditAccessProps,
} from './edit-access'
import { useEditOffered, useViewOnly, viewOnlyLine } from './view-only'

/**
 * The View only pill in the Reconnecting pill's slot, which waits on a connected
 * socket, below the pills in a narrow window. Play hides it on the board, where
 * its banner holds that spot, and leaves the dialog, which the inspector's button also opens.
 */
export function ViewOnlyNotice(props: EditAccessProps) {
  const viewOnly = useViewOnly()
  const editOffered = useEditOffered()
  const [onBoard] = useRoute('/p/*')
  const playing = useMode((state) => state.mode === 'play')
  const shown = viewOnly && !(onBoard && playing)
  const narrow = useMode((state) => state.narrow)
  const covered = useMode((state) => state.sheet !== null) && onBoard
  // Clear of the board's pills in a narrow window, and of home's header on a phone.
  const top = !onBoard ? 'top-3 max-sm:top-[58px]' : narrow ? 'top-16' : 'top-3'
  return (
    <>
      {shown ? (
        <p
          role="status"
          data-view-only-notice
          inert={covered}
          className={cn(
            'absolute left-1/2 -translate-x-1/2 rounded-xl border border-border bg-card text-body whitespace-nowrap text-muted-foreground',
            top,
            editOffered
              ? 'flex items-center gap-2 py-1 pr-1 pl-3'
              : 'px-3 py-1',
          )}
        >
          {editOffered ? (
            <>
              View only
              <EditAccessButton />
            </>
          ) : (
            viewOnlyLine()
          )}
        </p>
      ) : null}
      <EditAccessDialog {...props} />
    </>
  )
}
