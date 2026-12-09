import { ChevronRight, Plus } from 'lucide-react'
import type { MouseEvent } from 'react'
import { flushSync } from 'react-dom'

import { type StepAttributes, stepOf } from '@/shared/present-steps'
import { STEP_EFFECT_LABELS } from '@/shared/present-transition'

import { inspectorTabId, inspectorTabStore } from '../tab-store'

/**
 * Opens the Slides tab and moves focus to it, since the control leaves with
 * its tab, unringed after a pointer. `stepField` also asks the step field to
 * take focus once it draws, which waits on the element's live read.
 */
function openSlides(event: MouseEvent, stepField: boolean) {
  const visible = event.detail === 0
  // Rendered now, so the tab trigger is in the document to focus.
  flushSync(() =>
    inspectorTabStore.setState({
      tab: 'slides',
      stepFocus: stepField ? { visible } : null,
    }),
  )
  document
    .getElementById(inspectorTabId('slides'))
    ?.focus({ focusVisible: visible })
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
            onClick={(event) => openSlides(event, true)}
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
          onClick={(event) => openSlides(event, false)}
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
