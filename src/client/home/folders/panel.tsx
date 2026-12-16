import { Plus } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useStore } from 'zustand'

import { Button } from '@/client/components/ui/button'
import {
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/client/components/ui/dialog'
import { useLive } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import { unseenUnder, useUnseen } from '@/client/live/unseen'
import { addProjectIn, projectStore } from '@/client/projects/actions'

import { usePins } from '../pins'
import { type Captures, ProjectCard } from '../project-card'
import { LINK, roveFocus } from '../rove'
import { NATURAL, orderProjects } from '../sort'
import { SortControl } from '../sort-menu'
import { countOf, type HomeFolder } from './entries'
import { FolderMore } from './menu'
import { FolderName, FolderPen } from './name'
import { useFolderSort } from './sort'

export interface PanelProps {
  folder: HomeFolder
  /** The time "last edited" counts back from. */
  now: number
  /** Stands in for the server's structure routes, as a test's server does. */
  calls: Structure | undefined
  captures: Captures
}

/**
 * The open folder over home per `folder-panel-room-640`, its ⋯ focusing the
 * folder as it opens so its actions never land on a member, and its sort
 * ordering this folder's members alone, kept per folder apart from home's.
 */
export function FolderPanel({ folder, now, calls, captures }: PanelProps) {
  const unseen = useUnseen((state) => state.unseen)
  const focused = useStore(projectStore, (state) => state.focused)
  const pins = usePins()
  const canWrite = useLive((state) => state.canWrite)
  const [order, setOrder] = useFolderSort(folder.key)
  const members = orderProjects(
    folder.projects,
    order.by,
    pins,
    order.direction,
  )
  const rover = members.some((project) => project.name === focused)
    ? focused
    : members[0]?.name
  const cards = useRef<HTMLUListElement>(null)
  const newProject = useRef<HTMLButtonElement>(null)
  const empty = members.length === 0
  // The last card leaving takes its focus along, which the panel then keeps.
  useEffect(() => {
    if (empty && document.activeElement === document.body) {
      newProject.current?.focus()
    }
  }, [empty])
  return (
    // One row of 220 px cards, from 560 px up to 1180 px or 48 px in a side.
    <DialogContent
      showCloseButton={false}
      // The card the arrows rove from, so they work from the first key.
      initialFocus={() =>
        cards.current?.querySelector<HTMLElement>(`${LINK}[tabindex="0"]`) ??
        newProject.current ??
        true
      }
      style={{ '--members': members.length } as React.CSSProperties}
      className="flex flex-col gap-5 overflow-hidden p-6 sm:w-[min(1180px,calc(100vw_-_96px),max(560px,calc(var(--members)*220px_+_44px)))] sm:max-w-none"
    >
      <div className="group flex min-w-0 shrink-0 flex-wrap items-center gap-3">
        {/* The title hugs the name so the pen sits beside it, and fills the header while the field is open. */}
        <DialogTitle
          render={<div />}
          className="min-w-0 text-title font-semibold has-[input]:flex-1"
        >
          <FolderName
            folder={folder}
            calls={calls}
            type="text-title"
            unseen={0}
            hug
          />
        </DialogTitle>
        <FolderPen folder={folder} />
        <DialogDescription className="sr-only">
          {countOf(folder)}
        </DialogDescription>
        <span className="ml-auto flex items-center gap-2">
          <SortControl
            order={order}
            onPick={(by) => setOrder({ by, direction: NATURAL[by] })}
            onReverse={() =>
              setOrder({
                by: order.by,
                direction: order.direction === 'asc' ? 'desc' : 'asc',
              })
            }
          />
          <Button
            ref={newProject}
            variant="outline"
            size="sm"
            disabled={!canWrite}
            onClick={() => addProjectIn(calls, folder.name)}
          >
            <Plus aria-hidden />
            New project
          </Button>
          <FolderMore folder={folder} open={false} />
        </span>
      </div>
      {empty ? (
        <div className="grid justify-items-center gap-2.5 pt-14 pb-16 text-center">
          <p className="text-panel font-semibold">No projects in this folder</p>
          {canWrite ? (
            <p className="text-muted-foreground">
              Use New project above, or drag a project onto the folder on home.
            </p>
          ) : null}
        </div>
      ) : null}
      {/*
        Padding past the card's 2 px ring with a margin keeping the cards in
        place, the right side running to the border so the scrollbar holds a
        gutter there and the cards sit 24 px from it as from the left border.
      */}
      <ul
        ref={cards}
        onKeyDown={(event) => roveFocus(event, 'grid')}
        hidden={empty}
        className="-m-1 -mr-6 grid min-h-0 grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-5 overflow-y-auto p-1 pr-6 [scrollbar-gutter:stable]"
      >
        {members.map((project) => (
          <li key={project.name}>
            <ProjectCard
              project={project}
              tabbable={project.name === rover}
              calls={calls}
              unseen={unseenUnder(unseen, project.name)}
              pinned={pins.has(project.name)}
              now={now}
              captures={captures}
            />
          </li>
        ))}
      </ul>
    </DialogContent>
  )
}
