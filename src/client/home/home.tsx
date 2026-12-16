import { useEffect, useMemo, useState } from 'react'
import { useStore } from 'zustand'

import { registerActions } from '@/client/actions/registry'
import { useGuideLanding } from '@/client/board/guide/state'
import { liveStore } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import {
  clearSelection,
  focusedProject,
  projectStore,
  selectCards,
  useFolderActions,
  useNewProjectAction,
  useProjectActions,
} from '@/client/projects/actions'
import type { Servers } from '@/client/servers/servers'
import { listedFolders } from '@/shared/folders'
import type { FolderRecord, ProjectRecord } from '@/shared/records/list'

import { EmptyHome } from './empty'
import { useFilterAction, useHomeFilter } from './filter'
import { NewFolderDialog } from './folders/new-folder-dialog'
import { HomeHeader } from './header'
import { useHomeLayout } from './layout'
import { usePins } from './pins'
import { Projects } from './projects'
import { expectsRail } from './rail/expect'
import { BoardRail } from './rail/rail'
import { shownCards } from './rove'
import { orderProjects, splitArchived, useHomeSort } from './sort'
import { useThumbnails } from './thumbnails'

interface HomeProps {
  projects: readonly ProjectRecord[]
  /** The board's folders, the empty ones among them, read off the projects when absent. */
  folders?: readonly FolderRecord[]
  /** Stands in for the server's structure routes, as a test's server does. */
  calls?: Structure
  /** Stands in for the server's board routes the rail reads, as a test's server does. */
  boards?: Servers
}

/**
 * The home view under its header, counting "last edited" back from when it
 * opened. The projects are ordered once here, so the cards, the arrow keys,
 * and the tab stop all follow the order shown.
 */
export function Home({ projects, folders, calls, boards }: HomeProps) {
  const [now] = useState(Date.now)
  const holding = useGuideLanding()
  const layout = useHomeLayout()
  const sort = useHomeSort()
  const pins = usePins()
  const filter = useHomeFilter()
  useFilterAction()
  useNewProjectAction(calls)
  useProjectActions(focusedProject, { calls })
  useFolderActions(calls)
  useCardKeys()
  useSelectionKeys()
  useThumbnails()
  // A selection holds only what is shown, so a new filter or layout starts it over.
  useEffect(() => clearSelection(), [filter, layout])
  // A reading tab goes without the rail, which until access answers follows the loading shell's guess.
  const rail = useStore(
    liveStore,
    (state) => state.canWrite || (!state.accessKnown && expectsRail()),
  )
  const listed = useMemo(
    () => folders ?? listedFolders({ projects: [...projects] }),
    [folders, projects],
  )
  const empty = projects.length === 0 && listed.length === 0
  if (holding) return null
  return (
    <div className="flex min-h-full text-body">
      {rail ? <BoardRail calls={boards} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <HomeHeader hasProjects={!empty} rail={rail} />
        {empty ? (
          <EmptyHome />
        ) : (
          <Projects
            {...splitShown(
              orderProjects(projects, sort.by, pins, sort.direction),
            )}
            folders={listed}
            order={sort}
            layout={layout}
            now={now}
            calls={calls}
            filter={filter}
          />
        )}
      </div>
      <NewFolderDialog projects={projects} folders={listed} calls={calls} />
    </div>
  )
}

/** The ordered projects as the main list and the Archived section take them. */
function splitShown(ordered: ProjectRecord[]) {
  const { shown, archived } = splitArchived(ordered)
  return { projects: shown, archived }
}

/**
 * Registers keys bringing focus to the cards while nothing holds it, so the
 * first press lands, standing down once a card holds focus.
 */
function useCardKeys(): void {
  const projectLinks = () => [
    ...document.querySelectorAll<HTMLElement>('[data-project-link]'),
  ]
  useEffect(() => {
    const idle = () =>
      (document.activeElement ?? document.body) === document.body &&
      projectLinks().length > 0
    const land =
      (pick: (links: HTMLElement[]) => HTMLElement | undefined) => () =>
        pick(projectLinks())?.focus()
    return registerActions([
      {
        id: 'home.focusCards',
        label: 'Focus the projects',
        group: 'project',
        palette: false,
        keys: [
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'h',
          'j',
          'k',
          'l',
        ],
        enabled: idle,
        run: land((links) => links.find((link) => link.tabIndex === 0)),
      },
      {
        id: 'home.focusFirst',
        label: 'Focus the first project',
        group: 'project',
        palette: false,
        keys: ['Home'],
        enabled: idle,
        run: land((links) => links[0]),
      },
      {
        id: 'home.focusLast',
        label: 'Focus the last project',
        group: 'project',
        palette: false,
        keys: ['End'],
        enabled: idle,
        run: land((links) => links.at(-1)),
      },
    ])
  }, [])
}

/** Whether a key or press lands in text entry, where Ctrl+A selects the text. */
function inField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches('input, select, textarea, [contenteditable]'))
  )
}

/**
 * Ctrl+A selects every card shown, and Escape or a plain press clears them,
 * on the document since the action registry stands down inside a folder panel.
 */
function useSelectionKeys(): void {
  useEffect(() => {
    const selecting = () => {
      const state = projectStore.getState()
      return state.selected.length + state.selectedFolders.length > 0
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || inField(event.target)) return
      if (event.key === 'Escape') {
        // A menu's Escape closes the menu alone, one layer per press.
        const inMenu =
          event.target instanceof Element &&
          event.target.closest('[role="menu"]') !== null
        if (selecting() && !inMenu) clearSelection()
        return
      }
      const all =
        event.code === 'KeyA' &&
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey
      if (!all || !liveStore.getState().canWrite) return
      const panel = document.querySelector(
        '[data-slot="dialog-content"][data-open]',
      )
      const link = (panel ?? document.querySelector('main'))?.querySelector(
        '[data-project-link]',
      )
      if (!link) return
      event.preventDefault()
      selectCards(shownCards(link))
    }
    const onPress = (event: PointerEvent) => {
      if (event.button !== 0 || !selecting()) return
      if (event.shiftKey || event.ctrlKey || event.metaKey) return
      const target = event.target
      if (
        target instanceof Element &&
        target.closest(
          '[data-project-link], [data-project-corner], [role="menu"]',
        )
      )
        return
      clearSelection()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPress)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPress)
    }
  }, [])
}
