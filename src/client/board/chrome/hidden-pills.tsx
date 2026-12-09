import { House, PanelLeft, PanelRight } from 'lucide-react'
import { Link } from 'wouter'

import { useActions } from '@/client/actions/registry'
import { cn } from '@/client/lib/cn'
import type { Structure } from '@/client/live/structure'
import type { ProjectRecord } from '@/shared/records/list'

import { ProjectTitle } from '../left-panel/project-header'
import { modeStore, type PanelSide, useMode } from '../mode'
import { ActionTooltip } from './action-tooltip'
import { useAuthor, useAuthorSource } from './author'
import { AvatarMenu } from './avatar-menu'
import { opensSheet, PANEL_NAMES } from './sheet-opener'
import { ZoomControl } from './zoom-control'

interface HiddenPillsProps {
  project: ProjectRecord
  /** The page on the canvas, which a rename keeps the board on. */
  page: string
  /** The server calls a rename writes through, the board's own when absent. */
  calls?: Structure
}

/**
 * What Hide UI keeps of the panels as pills, reusing
 * the header's own project menu. A narrow window, which fits one panel at a
 * time, trades Show UI for a button per panel.
 */
export function HiddenPills({ project, page, calls }: HiddenPillsProps) {
  const [hideUi] = useActions(['view.hideUi'])
  const narrow = useMode((state) => state.narrow)
  const name = useAuthor()
  const source = useAuthorSource()
  return (
    <>
      <div className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-10rem)] items-center gap-2 rounded-[10px] border border-border bg-card py-1.5 pr-2 pl-1.5 shadow-[0_2px_8px_rgba(0,0,0,.12)]">
        <ActionTooltip label="Home" side="bottom">
          <Link href="/" aria-label="Home" className={ICON_BUTTON}>
            <House aria-hidden className="size-[15px]" />
          </Link>
        </ActionTooltip>
        <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
        <ProjectTitle project={project} page={page} calls={calls} />
        {narrow ? (
          <SheetButton side="left" />
        ) : (
          <ActionTooltip label="Show UI" keys={hideUi?.keys} side="bottom">
            <button
              type="button"
              aria-label="Show UI"
              onClick={() => hideUi?.run()}
              className={ICON_BUTTON}
            >
              <PanelLeft aria-hidden className="size-[15px]" />
            </button>
          </ActionTooltip>
        )}
      </div>
      <div className="absolute top-3 right-3 z-10 flex h-[34px] items-center gap-1.5 rounded-lg border border-border bg-card pr-2.5 pl-1.5">
        <AvatarMenu name={name} source={source} align="end" />
        <ZoomControl className="text-foreground" />
        {narrow ? <SheetButton side="right" /> : null}
      </div>
    </>
  )
}

const PANEL_ICONS = { left: PanelLeft, right: PanelRight }

function SheetButton({ side }: { side: PanelSide }) {
  const Icon = PANEL_ICONS[side]
  return (
    <ActionTooltip label={PANEL_NAMES[side]} side="bottom">
      <button
        type="button"
        aria-label={PANEL_NAMES[side]}
        {...opensSheet(side)}
        onClick={() => modeStore.setState({ sheet: side })}
        // A touch reaches 44px through the padding, so the pill stays its size.
        className={cn(
          ICON_BUTTON,
          'relative focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-2',
        )}
      >
        <Icon aria-hidden className="size-[15px]" />
      </button>
    </ActionTooltip>
  )
}

const ICON_BUTTON =
  'grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50'
