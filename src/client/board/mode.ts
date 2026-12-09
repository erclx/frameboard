import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'

/** Edit selects and arranges frames, and Play hands the clicks to them. */
export type Mode = 'edit' | 'play'

/**
 * Text, Shape, and Image place an element into a frame, Shape the one
 * `place/tool` last chose and Image the file it armed. Section draws a
 * section's box on the page.
 */
export type Tool =
  | 'move'
  | 'hand'
  | 'frame'
  | 'section'
  | 'note'
  | 'text'
  | 'shape'
  | 'image'

/**
 * The main view over the canvas and the frame Done returns to, beside `mode`
 * rather than in it, so every reader of Edit and Play keeps what it handles.
 */
export interface MainView {
  project: string
  /** The main's tag. */
  name: string
  /** The ref of the frame the main view was opened from. */
  frame: string
}

/** The panel a narrow window draws over the canvas, by the side it sits on when wide. */
export type PanelSide = 'left' | 'right'

export interface ModeState {
  mode: Mode
  /** The main open in the main view, null while the canvas shows. */
  main: MainView | null
  tool: Tool
  /** Both panels hidden, leaving the project and zoom pills and the toolbar. */
  hideUi: boolean
  /** The window is under `NARROW_WIDTH`, which draws no panel beside the canvas. */
  narrow: boolean
  /** The one panel open as a sheet, always null in a wide window. */
  sheet: PanelSide | null
  /**
   * Space held on the canvas, under which a primary drag pans whatever the
   * tool. Cleared on keyup and when the window loses focus, so it never sticks.
   */
  spacePan: boolean
}

/** Below this the board opens with its UI hidden, and the canvas keeps the screen. */
export const NARROW_WIDTH = 1024

export type ModeStore = StoreApi<ModeState>

/** A store opening hidden when the window it opens in is narrow. */
export function createModeStore(width: number): ModeStore {
  return createStore<ModeState>()(() => ({
    mode: 'edit',
    main: null,
    tool: 'move',
    hideUi: width < NARROW_WIDTH,
    narrow: width < NARROW_WIDTH,
    sheet: null,
    spacePan: false,
  }))
}

/** Whether a panel shows, as a sheet in a narrow window or a column in a wide one. */
export function panelShown(
  { narrow, sheet, hideUi }: ModeState,
  side: PanelSide,
): boolean {
  return narrow ? sheet === side : !hideUi
}

/** Brings a panel into view, for whatever is about to act inside it. */
export function showPanel(side: PanelSide, store: ModeStore = modeStore): void {
  store.setState(({ narrow }) => (narrow ? { sheet: side } : { hideUi: false }))
}

/** Hides or shows every panel, a narrow window closing its sheet or opening the left one. */
export function togglePanels(store: ModeStore = modeStore): void {
  store.setState(({ narrow, sheet, hideUi }) =>
    narrow ? { sheet: sheet ? null : 'left' } : { hideUi: !hideUi },
  )
}

/** Follows the window's width, closing an open sheet as it turns wide. */
export function followWidth(
  target: Window,
  store: ModeStore = modeStore,
): () => void {
  const read = () => {
    const narrow = target.innerWidth < NARROW_WIDTH
    if (narrow === store.getState().narrow) return
    store.setState({ narrow, sheet: null })
  }
  read()
  target.addEventListener('resize', read)
  return () => target.removeEventListener('resize', read)
}

/**
 * Holds `spacePan` while Space is down outside a field, button, menu, or
 * dialog, a gesture held while the pointer moves rather than a registry key.
 */
export function followSpacePan(
  target: Window,
  store: ModeStore = modeStore,
): () => void {
  const down = (event: KeyboardEvent) => {
    if (event.code !== 'Space' || claimsSpace(event.target)) return
    // Space would otherwise scroll the page or press what has focus.
    event.preventDefault()
    if (!store.getState().spacePan) store.setState({ spacePan: true })
  }
  const release = () => {
    if (store.getState().spacePan) store.setState({ spacePan: false })
  }
  const up = (event: KeyboardEvent) => {
    if (event.code === 'Space') release()
  }
  target.addEventListener('keydown', down)
  target.addEventListener('keyup', up)
  target.addEventListener('blur', release)
  return () => {
    target.removeEventListener('keydown', down)
    target.removeEventListener('keyup', up)
    target.removeEventListener('blur', release)
    release()
  }
}

function claimsSpace(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return (
    target.closest(
      'input, textarea, select, button, a[href], [contenteditable=""], [contenteditable="true"], [role="menu"], [role="menuitem"], [role="dialog"], [role="option"], [role="switch"], [role="tab"], [role="checkbox"], [role="radio"], [role="button"]',
    ) != null
  )
}

/**
 * The board's one mode store, kept apart from the live store since nothing
 * here comes from the server. Hide UI reads the width once, at load, so
 * resizing across 1024 later leaves it where the developer put it.
 */
export const modeStore = createModeStore(window.innerWidth)

export function useMode<T>(selector: (state: ModeState) => T): T {
  return useStore(modeStore, selector)
}
