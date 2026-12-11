import { Component } from 'lucide-react'

import { isEnabled, useActions } from '@/client/actions/registry'

import { ActionTooltip } from '../chrome/action-tooltip'
import { CREATE_ACTION } from './actions'

/** The Create component button, opening the dialog its key and menu row open. */
export function CreateComponentButton() {
  const [action] = useActions([CREATE_ACTION])
  if (!action) return null
  const enabled = isEnabled(action)
  return (
    <ActionTooltip label={action.label} keys={action.keys} side="bottom">
      <button
        type="button"
        aria-label={action.label}
        disabled={!enabled}
        onClick={() => action.run()}
        className="grid size-6 place-items-center rounded-[5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
      >
        <Component aria-hidden className="size-[13px]" />
      </button>
    </ActionTooltip>
  )
}
