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
import type { Theme } from '@/shared/theme'

import {
  clipboardBackend,
  copySectionImage,
  copySectionsToClipboard,
} from '../copy-image'
import { NUDGE_REST_MS } from '../geometry/actions'
import type { Box } from '../geometry/box'
import {
  holdBoxes,
  withPending,
  withPendingSections,
  writeBoxes,
} from '../geometry/write'
import { reportRefusal } from '../left-panel/page-actions'
import { type ModeStore, modeStore } from '../mode'
import {
  clear,
  sectionsOn,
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

/** What a toast calls the sections acted on, one by its name and several by their count. */
function nameOf(sections: readonly SectionRecord[]): string {
  const [only, ...more] = sections
  return only && more.length === 0 ? only.name : `${sections.length} sections`
}

function sameNames(
  a: readonly SectionRecord[],
  b: readonly SectionRecord[],
): boolean {
  return a.length === b.length && a.every(({ name }, i) => name === b[i]?.name)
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
  /** Draws the boxes a run of nudges has not sent yet. */
  hold?: typeof holdBoxes
  /** Sends a section move with its frames, as a drag of it does. */
  write?: typeof writeBoxes
  theme?: ThemeStore
  copyImage?: typeof copySectionImage
  /** Puts several sections on the OS clipboard, one image each. */
  copyImages?: typeof copySectionsToClipboard
  clipboardBackend?: typeof clipboardBackend
}

/**
 * The section actions, each taking every selected section but Rename. Rename
 * and Delete share keys with the frame's, and the selection holds frames or
 * sections, so one of each pair is enabled.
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
  const chosenSections = () => {
    const page = context.page()
    const names = sectionsOn(selection.getState(), page)
    return withPendingSections(page, context.sections()).filter(({ name }) =>
      names.includes(name),
    )
  }
  /** The one selected section, for an action that takes no more than one. */
  const chosenSection = () => {
    const [section, ...more] = chosenSections()
    return more.length === 0 ? section : undefined
  }
  const membersOf = (sections: readonly SectionRecord[]) =>
    withPending(context.frames()).filter((frame) =>
      sections.some((section) => section.frames.includes(frame.name)),
    )
  const movable = () => {
    const sections = chosenSections()
    return (
      writable() &&
      sections.length > 0 &&
      membersOf(sections).every((frame) => !frame.locked)
    )
  }
  /** The selected sections an image can draw, one with no visible frame having none. */
  const drawable = () =>
    chosenSections().filter(
      (section) => shownMembers(section, context.frames()).length > 0,
    )
  const backend = context.clipboardBackend ?? clipboardBackend
  /** Why several sections cannot go on the clipboard here, since a browser writes it one image alone. */
  const severalRefused = () => {
    if (drawable().length < 2) return null
    if (backend() === null) return 'This system copies one section at a time'
    return live.getState().canWrite
      ? null
      : 'A read-only tab copies one section at a time'
  }
  const copySections = (sections: readonly SectionRecord[]) => {
    const [first, ...more] = sections
    if (!first) return
    const store = context.theme ?? themeStore
    const theme = shownTheme(store.getState())
    const flips: Record<string, Theme> = {}
    for (const section of sections) {
      for (const { ref } of shownMembers(section, context.frames())) {
        const own = frameTheme(ref, store)
        if (own !== theme) flips[ref] = own
      }
    }
    const mixed = Object.keys(flips).length > 0
    const page = context.page()
    const several = more.length > 0
    const named = nameOf(sections)
    const copied = several
      ? (context.copyImages ?? copySectionsToClipboard)(
          page,
          sections.map(({ name }) => name),
          theme,
          flips,
        )
      : (context.copyImage ?? copySectionImage)(
          { page, name: first.name, flipped: Object.keys(flips) },
          theme,
        )
    const files = several
      ? `${sections.length} PNG files on the clipboard`
      : 'One PNG on the clipboard'
    // Several frames take seconds to draw, so the wait toasts too.
    toast.promise<unknown>(copied, {
      loading: { title: `Copying ${named}`, type: 'loading' },
      success: {
        title: `Copied ${named}`,
        description: mixed
          ? `${files}, each frame in the theme it shows.`
          : `${files}, in the ${theme} theme.`,
        type: 'success',
      },
      error: (error: unknown) => ({
        title: `Couldn't copy ${named}`,
        description: error instanceof Error ? error.message : String(error),
        type: 'error',
      }),
    })
  }
  // A run keeps where it started, so its one write and one undo step cover every press.
  let run: {
    page: string
    sections: readonly SectionRecord[]
    members: readonly FrameRecord[]
    dx: number
    dy: number
  } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const moved = ({ sections, members, dx, dy }: NonNullable<typeof run>) => {
    const shift = (box: Box) => ({ ...box, x: box.x + dx, y: box.y + dy })
    return {
      frames: Object.fromEntries(
        members.map(({ ref, box }) => [ref, shift(box)]),
      ),
      sections: Object.fromEntries(
        sections.map(({ name, box }) => [name, shift(box)]),
      ),
    }
  }
  const flush = () => {
    clearTimeout(timer)
    const done = run
    run = null
    if (!done) return
    const to = moved(done)
    void (context.write ?? writeBoxes)(
      done.page,
      to.frames,
      Object.fromEntries(done.members.map(({ ref, box }) => [ref, box])),
      undefined,
      {
        boxes: to.sections,
        expected: Object.fromEntries(
          done.sections.map(({ name, box }) => [name, box]),
        ),
      },
    )
  }
  const nudge = (dx: number, dy: number) => {
    const page = context.page()
    const sections = chosenSections()
    if (run && (run.page !== page || !sameNames(run.sections, sections))) {
      flush()
    }
    run ??= { page, sections, members: membersOf(sections), dx: 0, dy: 0 }
    run.dx += dx
    run.dy += dy
    const to = moved(run)
    ;(context.hold ?? holdBoxes)(to.frames, { page, boxes: to.sections })
    clearTimeout(timer)
    timer = setTimeout(flush, NUDGE_REST_MS)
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
      enabled: () => writable() && chosenSection() !== undefined,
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
      enabled: () => writable() && chosenSections().length > 0,
      run: () => {
        const sections = chosenSections()
        if (sections.length === 0) return
        calls
          .deleteSections(
            context.page(),
            sections.map(({ name }) => name),
          )
          .then(() => clear(selection))
          .catch(reportRefusal(`Couldn't delete ${nameOf(sections)}`))
      },
    },
    {
      id: 'section.copyPng',
      label: 'Copy as PNG',
      group: 'section',
      command: { label: 'Copy section as PNG', icon: Copy },
      // The frame's key, which stands aside with no frame selected.
      keys: ['$mod+Shift+KeyC'],
      enabled: () =>
        mode.getState().mode === 'edit' &&
        drawable().length > 0 &&
        severalRefused() === null,
      disabledReason: severalRefused,
      run: () => copySections(drawable()),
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
