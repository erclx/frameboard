import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useFrameOrigin } from '@/client/live/frame-url'
import { useLive } from '@/client/live/store'
import { useShownTheme } from '@/client/theme/store'
import type {
  BoardComponent,
  BoardComponentList,
} from '@/shared/records/components'

import { fetchComponents, mainSurfaceUrl, placeCopy } from './calls'
import { tileCaption } from './describe'

const CODE = 'font-mono text-label font-normal text-foreground'

export interface ComponentsSectionProps {
  project: string
  /** Reads the project's components, the API in the app. */
  load?: (project: string) => Promise<BoardComponentList | null>
  /** Places a copy in the selected frame, `placeCopy` in the app. */
  place?: (name: string) => void
}

/**
 * The Components section leading the Assets tab, a tile per main with its
 * live variants, its variant and copy counts, and a click placing a copy in
 * the selected frame. It reads the list again whenever the board or one of
 * the project's frames reloads, so a main an agent wrote shows at once.
 */
export function ComponentsSection({
  project,
  load = fetchComponents,
  place = (name) => void placeCopy(name),
}: ComponentsSectionProps) {
  const canWrite = useLive((state) => state.canWrite)
  const version = useProjectReloads(project)
  const list = useComponentList(project, load, version)
  const [open, setOpen] = useState(true)
  if (list === undefined) return null
  const mains = list?.components.filter((entry) => !entry.orphaned) ?? []
  const Caret = open ? ChevronDown : ChevronRight
  return (
    <section aria-label="Components" className="shrink-0 pb-1">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className="mx-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-label font-semibold outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Caret aria-hidden className="size-3 text-muted-foreground" />
          Components
          <span className="font-normal text-muted-foreground">
            · {mains.length}
          </span>
        </button>
      </h3>
      {!open ? null : list === null ? (
        <p className="mx-3 my-1 text-muted-foreground">
          The components did not load. Reload the board to try again.
        </p>
      ) : mains.length === 0 ? (
        <p className="mx-3 my-1 leading-[1.45] text-muted-foreground">
          No components yet. Right-click an element in a frame and choose{' '}
          <span className="text-foreground">Create component</span>, and it
          lands in <code className={CODE}>assets/components/</code>.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 px-2 pt-0.5 pb-1">
          {mains.map((entry) => (
            <ComponentTile
              key={entry.name}
              project={project}
              entry={entry}
              version={version}
              disabled={!canWrite}
              onPlace={() => place(entry.name)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

interface ComponentTileProps {
  project: string
  entry: BoardComponent
  version: number
  disabled: boolean
  onPlace: () => void
}

/** One main's tile, its live variants above its tag and counts, a press placing a copy. */
function ComponentTile({
  project,
  entry,
  version,
  disabled,
  onPlace,
}: ComponentTileProps) {
  const origin = useFrameOrigin()
  const theme = useShownTheme()
  const url = mainSurfaceUrl(origin, project, entry.name, theme, version)
  const caption = tileCaption(entry)
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onPlace}
        aria-label={`Place a copy of ${entry.name}, ${caption}`}
        className="group relative block w-full overflow-hidden rounded-lg bg-muted text-left outline-none hover:ring-[1.5px] hover:ring-primary focus-visible:ring-[1.5px] focus-visible:ring-primary disabled:hover:ring-0"
      >
        <span className="relative block h-14 overflow-hidden bg-background">
          {url === null ? null : (
            <iframe
              src={url}
              title={`${entry.name} variants`}
              aria-hidden
              tabIndex={-1}
              loading="lazy"
              className="pointer-events-none absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50 border-0"
            />
          )}
        </span>
        <span className="block px-[7px] py-[5px] text-label font-normal">
          <span className="block truncate font-mono">{entry.name}</span>
          <span className="block truncate text-[10px] text-muted-foreground">
            {caption}
          </span>
        </span>
      </button>
    </li>
  )
}

/** The highest reload count among a project's frames, which moves whenever a main is written. */
function useProjectReloads(project: string): number {
  return useLive((state) =>
    Object.entries(state.reloads).reduce(
      (most, [ref, count]) =>
        ref.startsWith(`${project}/`) ? Math.max(most, count) : most,
      0,
    ),
  )
}

/**
 * The project's components, read again on every board message and reload.
 * Undefined while the first read runs and null when it fails, and a slower
 * earlier read never replaces a later one.
 */
function useComponentList(
  project: string,
  load: (project: string) => Promise<BoardComponentList | null>,
  version: number,
): BoardComponentList | null | undefined {
  const board = useLive((state) => state.board)
  const [list, setList] = useState<BoardComponentList | null | undefined>()

  useEffect(() => {
    let current = true
    void load(project)
      .catch(() => null)
      .then((next) => {
        if (current) setList(next)
      })
    return () => {
      current = false
    }
  }, [project, board, load, version])

  return list
}
