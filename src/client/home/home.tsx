import { useEffect, useState } from 'react'
import { useStore } from 'zustand'

import { registerActions } from '@/client/actions/registry'
import { useGuideLanding } from '@/client/board/guide/state'
import { liveStore } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import {
  focusedProject,
  useFolderActions,
  useNewProjectAction,
  useProjectActions,
} from '@/client/projects/actions'
import type { Servers } from '@/client/servers/servers'
import type { ProjectRecord } from '@/shared/records/list'

import { EmptyHome } from './empty'
import { useFilterAction, useHomeFilter } from './filter'
import { NewFolderDialog } from './folders/new-folder-dialog'
import { HomeHeader } from './header'
import { useHomeLayout } from './layout'
import { usePins } from './pins'
import { Projects } from './projects'
import { BoardRail } from './rail/rail'
import { orderProjects, splitArchived, useHomeSort } from './sort'
import { useThumbnails } from './thumbnails'

interface HomeProps {
  projects: readonly ProjectRecord[]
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
export function Home({ projects, calls, boards }: HomeProps) {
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
  useThumbnails()
  // The rail lists folders on disk and starts servers, so a reading tab goes without.
  const canWrite = useStore(liveStore, (state) => state.canWrite)
  if (holding) return null
  return (
    <div className="flex min-h-full text-body">
      {canWrite ? <BoardRail calls={boards} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <HomeHeader hasProjects={projects.length > 0} rail={canWrite} />
        {projects.length === 0 ? (
          <EmptyHome />
        ) : (
          <Projects
            {...splitShown(
              orderProjects(projects, sort.by, pins, sort.direction),
            )}
            layout={layout}
            now={now}
            calls={calls}
            filter={filter}
          />
        )}
      </div>
      <NewFolderDialog projects={projects} calls={calls} />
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
