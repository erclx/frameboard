import { ChevronDown, House, PanelLeft } from 'lucide-react'
import { Link, useLocation } from 'wouter'

import { isEnabled, useActions } from '@/client/actions/registry'
import { RenameField } from '@/client/components/rename-field'
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import { useLive } from '@/client/live/store'
import type { Structure } from '@/client/live/structure'
import {
  projectHref,
  projectLabel,
  renameProject,
  stopProjectRename,
  useRenamingProject,
} from '@/client/projects/actions'
import {
  servers,
  showBoardList,
  useRunningBoards,
} from '@/client/servers/servers'
import { boardUrl } from '@/shared/board-urls'
import { folderKey } from '@/shared/folders'
import type { ProjectRecord } from '@/shared/records/list'

import { ActionTooltip } from '../chrome/action-tooltip'
import { ActionMenuItem, ChromeMenuContent, MENU_ROW } from '../chrome/menu'
import { RulesOff } from './rules-off'

const HEADER_IDS = ['view.hideUi'] as const
const TITLE_IDS = ['project.rename', 'project.duplicate', 'nav.home'] as const

const NO_PROJECTS: readonly ProjectRecord[] = []

interface ProjectHeaderProps {
  project: ProjectRecord
  /** The page on the canvas, which a rename keeps the board on. */
  page: string
  /** The server calls a rename writes through, the board's own when absent. */
  calls?: Structure
}

/**
 * The left panel's header above the pages: the way home, the
 * project name with its menu, and Hide UI.
 */
export function ProjectHeader({ project, page, calls }: ProjectHeaderProps) {
  const [hideUi] = useActions(HEADER_IDS)
  return (
    <div className="flex h-11 shrink-0 items-center gap-1.5 border-b border-sidebar-border px-2">
      <ActionTooltip label="Home" side="bottom">
        <Link href="/" aria-label="Home" className={ICON_BUTTON}>
          <House aria-hidden className="size-[15px]" />
        </Link>
      </ActionTooltip>
      <ProjectTitle project={project} page={page} calls={calls} />
      <ActionTooltip label="Hide UI" keys={hideUi?.keys} side="bottom">
        <button
          type="button"
          aria-label="Hide UI"
          onClick={() => hideUi?.run()}
          className={ICON_BUTTON}
        >
          <PanelLeft aria-hidden className="size-[15px]" />
        </button>
      </ActionTooltip>
    </div>
  )
}

/**
 * The project name and its menu, shared by the header and the Hide UI pill so
 * the two never drift.
 */
export function ProjectTitle({ project, page, calls }: ProjectHeaderProps) {
  const [rename, duplicate, home] = useActions(TITLE_IDS)
  const renaming = useRenamingProject(project.name)
  const projects = useLive((state) => state.board?.projects ?? NO_PROJECTS)
  const canWrite = useLive((state) => state.canWrite)
  const [, navigate] = useLocation()
  const switchTo = switchGroups(projects)
  const canRename = rename !== undefined && isEnabled(rename)
  if (renaming) {
    return (
      <span className="flex min-w-0 flex-1 text-panel">
        <RenameField
          key={renaming.attempt}
          name={renaming.draft}
          label={`Rename project ${projectLabel(project)}`}
          onCommit={(title) => {
            void renameProject(project.name, title, calls).then((landed) => {
              if (landed && landed !== project.name) {
                navigate(boardUrl(landed, page), { replace: true })
              }
            })
          }}
          onCancel={stopProjectRename}
        />
      </span>
    )
  }
  return (
    <span className="flex min-w-0 flex-1 items-center">
      <button
        type="button"
        disabled={!canRename}
        title={
          canRename ? `Rename ${projectLabel(project)}` : projectLabel(project)
        }
        onClick={() => rename?.run()}
        className="min-w-0 truncate rounded-[5px] px-1 -ml-1 text-left text-panel outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:hover:bg-transparent"
      >
        {projectLabel(project)}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Project menu"
          className="grid size-6 shrink-0 place-items-center rounded-[5px] text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-sidebar-accent"
        >
          <ChevronDown aria-hidden className="size-3" />
        </DropdownMenuTrigger>
        <ChromeMenuContent align="start" sideOffset={6} className="w-56">
          <ActionMenuItem action={rename} label="Rename" />
          <ActionMenuItem action={duplicate} label="Duplicate" />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              disabled={projects.length < 2}
              className={MENU_ROW}
            >
              Switch project
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className={SUBMENU}>
              {switchTo.folders.map((folder) => {
                const holdsOpen = folder.projects.some(
                  (member) => member.name === project.name,
                )
                return (
                  <DropdownMenuSub key={folder.key}>
                    <DropdownMenuSubTrigger className={MENU_ROW}>
                      <span className="flex-1 truncate">{folder.name}</span>
                      {holdsOpen ? <CurrentMark /> : null}
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {folder.projects.length}
                      </span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className={SUBMENU}>
                      {folder.projects.map((member) => (
                        <SwitchItem
                          key={member.name}
                          project={member}
                          current={member.name === project.name}
                          onPick={() => navigate(projectHref(member))}
                        />
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )
              })}
              {switchTo.loose.map((other) => (
                <SwitchItem
                  key={other.name}
                  project={other}
                  current={other.name === project.name}
                  onPick={() => navigate(projectHref(other))}
                />
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {/* Opening or stopping another board is a write, so a reading tab has neither. */}
          {canWrite ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className={MENU_ROW}>
                Running boards
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className={SUBMENU}>
                <RunningBoardItems />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
          <RulesOff project={project} calls={calls} />
          <DropdownMenuSeparator />
          <ActionMenuItem action={home} label="All projects" />
        </ChromeMenuContent>
      </DropdownMenu>
    </span>
  )
}

/** The projects Switch project offers, those in a home folder apart from those in none. */
interface SwitchGroups {
  /** By name, each holding its projects in the board's order. */
  folders: { key: string; name: string; projects: ProjectRecord[] }[]
  /** In the board's order. */
  loose: ProjectRecord[]
}

/**
 * Sorts the board's projects into the folders home shows, one per group
 * whatever its case, spelled as its first member spells it.
 */
function switchGroups(projects: readonly ProjectRecord[]): SwitchGroups {
  const folders = new Map<string, SwitchGroups['folders'][number]>()
  const loose: ProjectRecord[] = []
  for (const project of projects) {
    if (project.group === null) {
      loose.push(project)
      continue
    }
    const key = folderKey(project.group)
    const folder = folders.get(key)
    if (folder) folder.projects.push(project)
    else folders.set(key, { key, name: project.group, projects: [project] })
  }
  return {
    folders: [...folders.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
    ),
    loose,
  }
}

/** One project to switch to, the open one marked current. */
function SwitchItem({
  project,
  current,
  onPick,
}: {
  project: ProjectRecord
  current: boolean
  onPick: () => void
}) {
  return (
    <DropdownMenuItem
      onClick={onPick}
      aria-current={current ? 'true' : undefined}
      className={MENU_ROW}
    >
      <span className="flex-1 truncate">{projectLabel(project)}</span>
      {current ? <CurrentMark /> : null}
    </DropdownMenuItem>
  )
}

function CurrentMark() {
  return <span className="text-[11px] text-muted-foreground">current</span>
}

/**
 * The other running boards to open, read as the submenu opens, Cmd or Ctrl
 * with a click opening one in a new tab, and Stop a board at the foot.
 */
function RunningBoardItems() {
  const others = useRunningBoards(true)
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel className="px-2 text-[11px]">Open</DropdownMenuLabel>
        {others?.length === 0 ? (
          <DropdownMenuItem disabled className={MENU_ROW}>
            No other boards running
          </DropdownMenuItem>
        ) : null}
        {others?.map((board) => (
          <DropdownMenuItem
            key={board.root}
            onClick={(event) =>
              void servers.open(board, {
                newTab: event.metaKey || event.ctrlKey,
              })
            }
            className={MENU_ROW}
          >
            <span className="flex-1 truncate">{board.name}</span>
            <span className="text-[11px] text-muted-foreground">
              :{board.port}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onClick={() => showBoardList('stop')}
        className={MENU_ROW}
      >
        Stop a board…
      </DropdownMenuItem>
    </>
  )
}

const SUBMENU =
  'w-56 rounded-[10px] p-1 text-xs shadow-[0_12px_40px_rgba(0,0,0,.3)] ring-border'

const ICON_BUTTON =
  'grid size-[26px] shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50'
