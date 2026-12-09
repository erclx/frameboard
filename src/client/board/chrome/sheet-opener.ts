import type { PanelSide } from '../mode'

/** What a panel is called on the buttons that open and close its sheet. */
export const PANEL_NAMES: Record<PanelSide, string> = {
  left: 'Pages and layers',
  right: 'Inspector',
}

/** The attribute a sheet's opening button carries, so the sheet finds it. */
const OPENER = 'data-opens-sheet'

export function opensSheet(side: PanelSide) {
  return { [OPENER]: side }
}

/** The mounted button that opens a sheet, which takes focus back as it closes. */
export function sheetOpener(side: PanelSide): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${OPENER}="${side}"]`)
}
