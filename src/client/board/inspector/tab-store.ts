import { createStore } from 'zustand/vanilla'

export const INSPECTOR_TABS = ['design', 'slides', 'export'] as const

export type InspectorTab = (typeof INSPECTOR_TABS)[number]

/** The id of a tab's trigger, which takes focus from a control leaving with the tab it opened from. */
export function inspectorTabId(tab: InspectorTab): string {
  return `inspector-tab-${tab}`
}

/** A focus the Slides tab's step field owes once it draws, ringed only after a key press. */
interface StepFocus {
  visible: boolean
}

/**
 * The tab the inspector shows, held across selections for the life of the
 * page and never saved, so a reload opens on Design. `stepFocus` carries a
 * focus request to a step field that draws only once its element is read.
 */
export const inspectorTabStore = createStore<{
  tab: InspectorTab
  stepFocus: StepFocus | null
}>()(() => ({
  tab: 'design',
  stepFocus: null,
}))

/** Takes the pending step focus, clearing it, so one request focuses one field. */
export function takeStepFocus(): StepFocus | null {
  const { stepFocus } = inspectorTabStore.getState()
  if (stepFocus) inspectorTabStore.setState({ stepFocus: null })
  return stepFocus
}
