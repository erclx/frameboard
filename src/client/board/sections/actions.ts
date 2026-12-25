import { Copy, PanelTop, PencilLine, Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import {
  type Action,
  refreshActions,
  registerActions,
} from '@/client/actions/registry'
import { toast } from '@/client/components/ui/toast'
import { type LiveStore, liveStore } from '@/client/live/store'
import { type Structure, structure } from '@/client/live/structure'
import {
  frameTheme,
  shownTheme,
  type ThemeStore,
  themeStore,
} from '@/client/theme/store'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'
import { wrapBox } from '@/shared/sections'

import { copySectionImage } from '../copy-image'
import type { Box } from '../geometry/box'
import { withPending, writeBoxes } from '../geometry/write'
import { reportRefusal } from '../left-panel/page-actions'
import { type ModeStore, modeStore } from '../mode'
import {
  clear,
  type SelectionStore,
  selectionStore,
  selectSection,
} from '../selection'

/** The box a click of the Section tool draws, in board pixels, as a Frame click places a preset. */
export const CLICKED_SECTION = { width: 800, height: 600 } as const

/** Whether the toolbar's box slot shows Frame or Section, being the one chosen last. */
export const boxToolStore = createStore<{ tool: 'frame' | 'section' }>()(
  () => ({ tool: 'frame' }),
)

export function useBoxTool(): 'frame' | 'section' {
  return useStore(boxToolStore, (state) => state.tool)
}

/** The section shown as a rename field in Layers, null when none is. */
const renamingStore = createStore<{ name: string | null }>()(() => ({
  name: null,
}))

export function useRenamingSection(): string | null {
  return useStore(renamingStore, (state) => state.name)
}

export function startSectionRename(name: string): void {
  renamingStore.setState({ name })
}

export function stopSectionRename(): void {
  renamingStore.setState({ name: null })
}

/** The frames a section holds that are not hidden, which its image draws and its zoom frames. */
export function shownMembers(
  section: SectionRecord,
  frames: readonly FrameRecord[],
): FrameRecord[] {
  return frames.filter(
    (frame) => !frame.hidden && section.frames.includes(frame.name),
  )
}

const NUDGES = [
  { name: 'Left', key: 'ArrowLeft', dx: -1, dy: 0 },
  { name: 'Right', key: 'ArrowRight', dx: 1, dy: 0 },
  { name: 'Up', key: 'ArrowUp', dx: 0, dy: -1 },
  { name: 'Down', key: 'ArrowDown', dx: 0, dy: 1 },
] as const

export interface SectionContext {
  /** The page the canvas shows. */
  page: () => string
  /** Every frame on it, hidden ones included. */
  frames: () => readonly FrameRecord[]
  sections: () => readonly SectionRecord[]
  selection: SelectionStore
  mode: ModeStore
  live: LiveStore
  calls: Structure
  /** Sends a section move with its frames, as a drag of it does. */
  write?: typeof writeBoxes
  theme?: ThemeStore
  copyImage?: typeof copySectionImage
}

/**
 * The section actions. Rename and Delete share keys with the frame's, and the
 * selection holds frames or a section, so one of each pair is enabled.
 */
export function sectionActions(context: SectionContext): Action[] {
  const { selection, mode, live, calls } = context
  const writable = () =>
    mode.getState().mode === 'edit' &&
    live.getState().canWrite &&
    !selection.getState().element
  const chosenFrames = () => {
    const { page, frames } = selection.getState()
    if (page !== context.page()) return []
    return context.frames().filter((frame) => frames.includes(frame.ref))
  }
  const chosenSection = () => {
    const { page, section } = selection.getState()
    if (page !== context.page() || section === undefined) return undefined
    return context.sections().find((held) => held.name === section)
  }
  const onSection = () => writable() && chosenSection() !== undefined
  const membersOf = (section: SectionRecord) =>
    withPending(context.frames()).filter((frame) =>
      section.frames.includes(frame.name),
    )
  const movable = () => {
    const section = chosenSection()
    return (
      writable() &&
      section !== undefined &&
      membersOf(section).every((frame) => !frame.locked)
    )
  }
  const copySection = (section: SectionRecord) => {
    const { name } = section
    const store = context.theme ?? themeStore
    const theme = shownTheme(store.getState())
    const flipped = shownMembers(section, context.frames())
      .map((frame) => frame.ref)
      .filter((ref) => frameTheme(ref, store) !== theme)
    const copied = (context.copyImage ?? copySectionImage)(
      { page: context.page(), name, flipped },
      theme,
    )
    // Several frames take seconds to draw, so the wait toasts too.
    toast.promise(copied, {
      loading: { title: `Copying ${name}`, type: 'loading' },
      success: {
        title: `Copied ${name}`,
        description:
          flipped.length > 0
            ? 'One PNG on the clipboard, each frame in the theme it shows.'
            : `One PNG on the clipboard, in the ${theme} theme.`,
        type: 'success',
      },
      error: (error: unknown) => ({
        title: `Couldn't copy ${name}`,
        description: error instanceof Error ? error.message : String(error),
        type: 'error',
      }),
    })
  }
  // One nudge at a time, since the next starts from the box the board carries back.
  let nudging = false
  const nudge = (dx: number, dy: number) => {
    const section = chosenSection()
    if (!section || nudging) return
    const members = membersOf(section)
    const shift = (box: Box) => ({ ...box, x: box.x + dx, y: box.y + dy })
    nudging = true
    void (context.write ?? writeBoxes)(
      context.page(),
      Object.fromEntries(members.map((frame) => [frame.ref, shift(frame.box)])),
      Object.fromEntries(members.map((frame) => [frame.ref, frame.box])),
      undefined,
      {
        boxes: { [section.name]: shift(section.box) },
        expected: { [section.name]: section.box },
      },
    ).finally(() => {
      nudging = false
    })
  }

  return [
    {
      id: 'section.wrap',
      label: 'Wrap in section',
      group: 'frame',
      command: {
        label: 'Wrap frames in a section',
        icon: PanelTop,
        keywords: ['group'],
      },
      keys: ['$mod+Alt+KeyG'],
      enabled: () => writable() && chosenFrames().length > 0,
      run: () => {
        const box = wrapBox(chosenFrames())
        if (!box) return
        const page = context.page()
        calls
          .addSection(page, box)
          .then((added) => selectSection(selection, page, added.name))
          .catch(reportRefusal("Couldn't wrap in a section"))
      },
    },
    {
      id: 'section.rename',
      label: 'Rename section',
      group: 'section',
      command: { label: 'Rename section', icon: PencilLine },
      keys: ['F2'],
      enabled: onSection,
      run: () => {
        const section = chosenSection()
        if (section) startSectionRename(section.name)
      },
    },
    {
      id: 'section.delete',
      label: 'Delete section',
      group: 'section',
      command: { label: 'Delete section, keeping its frames', icon: Trash2 },
      keys: ['Backspace', 'Delete'],
      enabled: onSection,
      run: () => {
        const section = chosenSection()
        if (!section) return
        calls
          .deleteSection(context.page(), section.name)
          .then(() => clear(selection))
          .catch(reportRefusal(`Couldn't delete ${section.name}`))
      },
    },
    {
      id: 'section.copyPng',
      label: 'Copy as PNG',
      group: 'section',
      command: { label: 'Copy section as PNG', icon: Copy },
      // The frame's key, which stands aside with no frame selected.
      keys: ['$mod+Shift+KeyC'],
      enabled: () => {
        const section = chosenSection()
        return (
          mode.getState().mode === 'edit' &&
          section !== undefined &&
          shownMembers(section, context.frames()).length > 0
        )
      },
      run: () => {
        const section = chosenSection()
        if (section) copySection(section)
      },
    },
    // The keyboard path a section's drag needs.
    ...NUDGES.flatMap(({ name, key, dx, dy }): Action[] => [
      {
        id: `section.nudge${name}`,
        label: `Nudge section ${name.toLowerCase()}`,
        group: 'section',
        palette: false,
        keys: [key],
        repeat: true,
        enabled: movable,
        run: () => nudge(dx, dy),
      },
      {
        id: `section.nudge${name}Far`,
        label: `Nudge section ${name.toLowerCase()} 10 px`,
        group: 'section',
        palette: false,
        keys: [`Shift+${key}`],
        repeat: true,
        enabled: movable,
        run: () => nudge(dx * 10, dy * 10),
      },
    ]),
    {
      id: 'tool.section',
      label: 'Section',
      group: 'tool',
      command: { label: 'Draw a section', icon: PanelTop },
      keys: ['Shift+KeyS'],
      enabled: () => live.getState().canWrite,
      // Picking a tool returns to Edit, since a tool only works there.
      run: () => {
        boxToolStore.setState({ tool: 'section' })
        mode.setState({ tool: 'section', mode: 'edit' })
      },
      checked: () =>
        mode.getState().mode === 'edit' && mode.getState().tool === 'section',
    },
  ]
}

/**
 * Adds a section at a drawn box, or at the clicked size with its top left on
 * the point, then selects it and returns to Move, as one click or drag of the
 * Section tool.
 */
export async function placeSection(
  page: string,
  box: { x: number; y: number; width?: number; height?: number },
  {
    calls = structure,
    selection = selectionStore,
    mode = modeStore,
  }: { calls?: Structure; selection?: SelectionStore; mode?: ModeStore } = {},
): Promise<SectionRecord | null> {
  try {
    const added = await calls.addSection(page, {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.width ?? CLICKED_SECTION.width),
      height: Math.round(box.height ?? CLICKED_SECTION.height),
    })
    selectSection(selection, page, added.name)
    mode.setState({ tool: 'move' })
    return added
  } catch (error) {
    reportRefusal("Couldn't add a section")(error)
    return null
  }
}

/** Registers the section actions for the page the board shows, following its frames and sections. */
export function useSectionActions(
  page: string,
  frames: readonly FrameRecord[],
  sections: readonly SectionRecord[],
): void {
  const held = useRef({ page, frames, sections })
  useEffect(() => {
    held.current = { page, frames, sections }
  }, [page, frames, sections])
  useEffect(() => {
    const unregister = registerActions(
      sectionActions({
        page: () => held.current.page,
        frames: () => held.current.frames,
        sections: () => held.current.sections,
        selection: selectionStore,
        mode: modeStore,
        live: liveStore,
        calls: structure,
      }),
    )
    const unsubscribe = [
      selectionStore.subscribe(refreshActions),
      modeStore.subscribe(refreshActions),
      liveStore.subscribe((state, previous) => {
        refreshActions()
        if (state.canWrite === previous.canWrite) return
        if (!state.canWrite && modeStore.getState().tool === 'section') {
          modeStore.setState({ tool: 'move' })
        }
      }),
    ]
    return () => {
      for (const stop of unsubscribe) stop()
      unregister()
    }
  }, [])
}
