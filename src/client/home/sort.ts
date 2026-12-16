import { ArrowDownUp, CalendarPlus, CaseSensitive, Clock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { refreshActions, registerActions } from '@/client/actions/registry'
import { projectLabel } from '@/client/projects/actions'
import type { ProjectRecord } from '@/shared/records/list'

export type HomeSort = 'edited' | 'created' | 'name'

export type SortDirection = 'asc' | 'desc'

/** The order the home view shows, being the key and which way it runs. */
export interface HomeOrder {
  by: HomeSort
  direction: SortDirection
}

export const SORT_KEY = 'frameboard.home.sort'
/** Its own key, so a `frameboard.home.sort` stored before directions keeps reading. */
const DIRECTION_KEY = 'frameboard.home.sortDirection'
const SORTS: readonly HomeSort[] = ['edited', 'created', 'name']

/** Each key's first direction: the dates newest first, the name from A. */
export const NATURAL: Readonly<Record<HomeSort, SortDirection>> = {
  edited: 'desc',
  created: 'desc',
  name: 'asc',
}

/**
 * Home's remembered order, registered as actions so the menu and the palette
 * choose it the same way.
 */
export function useHomeSort(): HomeOrder {
  const [order, setOrder] = useState<HomeOrder>(readOrder)
  const current = useRef(order)

  useEffect(() => {
    const choose = (next: HomeOrder) => {
      current.current = next
      setOrder(next)
      writeOrder(next)
      refreshActions()
    }
    const option = (
      id: string,
      value: HomeSort,
      label: string,
      icon: typeof Clock,
    ) => ({
      id,
      label,
      group: 'home',
      command: { label: `Sort projects by ${label.toLowerCase()}`, icon },
      run: () => choose({ by: value, direction: NATURAL[value] }),
      checked: () => current.current.by === value,
    })
    return registerActions([
      option('home.sortEdited', 'edited', 'Last edited', Clock),
      option('home.sortCreated', 'created', 'Created', CalendarPlus),
      option('home.sortName', 'name', 'Name', CaseSensitive),
      {
        id: 'home.sortReverse',
        label: 'Reverse',
        group: 'home',
        command: { label: 'Reverse project order', icon: ArrowDownUp },
        run: () => {
          const { by, direction } = current.current
          choose({ by, direction: direction === 'asc' ? 'desc' : 'asc' })
        },
        checked: () =>
          current.current.direction !== NATURAL[current.current.by],
      },
    ])
  }, [])

  return order
}

/** What an order reads off a card, a project's record or the name and time an empty folder holds. */
export type Sortable = Pick<
  ProjectRecord,
  'name' | 'title' | 'modifiedAt' | 'createdAt'
>

export type Compare = (a: Sortable, b: Sortable) => number

/** Home's order on two cards, an undated one after every dated one either way. */
export function compareIn({ by, direction }: HomeOrder): Compare {
  const compare = COMPARE[by]
  const sign = direction === 'asc' ? 1 : -1
  return (a, b) =>
    (by === 'created' ? undated(a, b) : 0) ||
    sign * compare(a, b) ||
    byName(a, b)
}

/** The projects in home's order, the pinned first. */
export function orderProjects(
  projects: readonly ProjectRecord[],
  sort: HomeSort,
  pinned: ReadonlySet<string>,
  direction: SortDirection = NATURAL[sort],
): ProjectRecord[] {
  const compare = compareIn({ by: sort, direction })
  return [...projects].sort(
    (a, b) =>
      Number(pinned.has(b.name)) - Number(pinned.has(a.name)) || compare(a, b),
  )
}

/**
 * Ordered projects split into the main list and the Archived section, each
 * keeping the order it came in.
 */
export function splitArchived(projects: readonly ProjectRecord[]): {
  shown: ProjectRecord[]
  archived: ProjectRecord[]
} {
  return {
    shown: projects.filter((project) => !project.archived),
    archived: projects.filter((project) => project.archived),
  }
}

/** By the name a person reads, then by folder, so the order never rests on the input's. */
const byName: Compare = (a, b) => {
  const [left, right] = [projectLabel(a), projectLabel(b)]
  return (
    left.localeCompare(right, 'en', { sensitivity: 'base' }) ||
    (left < right ? -1 : left > right ? 1 : 0) ||
    (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  )
}

/** Each key ascending, so a direction is a sign on it. */
const COMPARE: Readonly<Record<HomeSort, Compare>> = {
  edited: (a, b) => Date.parse(a.modifiedAt) - Date.parse(b.modifiedAt),
  created: (a, b) => madeAt(a) - madeAt(b),
  name: byName,
}

/** A project with no made day after every dated one, whichever way the dates run. */
const undated: Compare = (a, b) =>
  Number(a.createdAt === null) - Number(b.createdAt === null)

function madeAt(project: Sortable): number {
  return project.createdAt ? Date.parse(project.createdAt) : 0
}

export function readOrder(): HomeOrder {
  try {
    const stored = localStorage.getItem(SORT_KEY)
    const by = SORTS.find((sort) => sort === stored) ?? 'edited'
    const direction = localStorage.getItem(DIRECTION_KEY)
    return {
      by,
      direction:
        direction === 'asc' || direction === 'desc' ? direction : NATURAL[by],
    }
  } catch {
    return { by: 'edited', direction: NATURAL.edited }
  }
}

function writeOrder({ by, direction }: HomeOrder): void {
  try {
    localStorage.setItem(SORT_KEY, by)
    localStorage.setItem(DIRECTION_KEY, direction)
  } catch {
    // A browser refusing storage keeps the choice for this visit alone.
  }
}
