import { ChevronRight, Plus } from 'lucide-react'
import type { MouseEvent } from 'react'
import { flushSync } from 'react-dom'

import { type StepAttributes, stepOf } from '@/shared/present-steps'
import { STEP_EFFECT_LABELS } from '@/shared/present-transition'

import { inspectorTabId, inspectorTabStore } from '../tab-store'

/** The Slides tab's step field, which the `+` lands on so a step is one number away. */
const STEP_FIELD = 'inspector-step-field'

/**
 * Opens the Slides tab and moves focus into it, since the control leaves with
 * its tab: onto the step field where it shows, else the tab itself, unringed
 * after a pointer.
 */
function openSlides(event: MouseEvent, field: string | null) {
  // Rendered now, so the field the tab draws is in the document to focus.
  flushSync(() => inspectorTabStore.setState({ tab: 'slides' }))
  const target =
    (field ? document.getElementById(field) : null) ??
    document.getElementById(inspectorTabId('slides'))
  target?.focus({ focusVisible: event.detail === 0 })
}

/**
 * The element's step on the Design tab, which opens the Slides tab where it is
 * set. An element that is no step shows the header and a `+` alone.
 */
export function PresentRow({ step }: { step: StepAttributes }) {
  const held = stepOf('', step)
  return (
    <section
      aria-labelledby="inspector-present-row"
      className="border-b border-sidebar-border px-3 pt-2.5 pb-3"
    >
      <div className="flex items-center justify-between">
        <h2 id="inspector-present-row" className="text-xs font-semibold">
          Present
        </h2>
        {held ? null : (
          <button
            type="button"
            aria-label="Add a step, in Slides"
            onClick={(event) => openSlides(event, STEP_FIELD)}
            className="grid size-5 place-items-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Plus aria-hidden className="size-[13px]" />
          </button>
        )}
      </div>
      {held ? (
        <button
          type="button"
          aria-label={`Step ${held.number}, ${STEP_EFFECT_LABELS[held.effect]}, open in Slides`}
          onClick={(event) => openSlides(event, null)}
          className="mt-2 flex h-[26px] w-full items-center justify-between gap-2 rounded-md bg-input px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">
            Step {held.number}, {STEP_EFFECT_LABELS[held.effect]}
          </span>
          <ChevronRight
            aria-hidden
            className="size-3 shrink-0 text-muted-foreground"
          />
        </button>
      ) : null}
    </section>
  )
}
