import { ChevronDown, ChevronRight, PanelTop } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'

import { RenameField } from '@/client/components/rename-field'
import { cn } from '@/client/lib/cn'
import type { Structure } from '@/client/live/structure'
import type { SectionRecord } from '@/shared/records/list'

import { SectionRowMenu } from '../menus/layers'
import { modeStore } from '../mode'
import {
  startSectionRename,
  stopSectionRename,
  useRenamingSection,
} from '../sections/actions'
import {
  sectionsOn,
  selectionStore,
  selectSection,
  selectSections,
  toggleSection,
} from '../selection'
import { canvasView } from '../view'
import { reportRefusal } from './page-actions'
import { addsOne, spanTo } from './row-pick'

interface SectionRowProps {
  section: SectionRecord
  page: string
  /** Every section the list shows, in its order, which a Shift range spans. */
  listed: readonly string[]
  open: boolean
  onToggle: () => void
  selected: boolean
  canWrite: boolean
  calls: Structure
  /** Its frames' rows, top of the stack first, shown while open. */
  children: ReactNode
}

/**
 * A section's row in Layers, holding
 * its frames' rows indented under it.
 */
export function SectionRow({
  section,
  page,
  listed,
  open,
  onToggle,
  selected,
  canWrite,
  calls,
  children,
}: SectionRowProps) {
  const renaming = useRenamingSection() === section.name
  const count = section.frames.length
  const choose = (event: MouseEvent<HTMLButtonElement>) => {
    if (modeStore.getState().mode !== 'edit') return
    const { name, box } = section
    // Read at the click, since a click just before may not have rendered yet.
    const anchor = sectionsOn(selectionStore.getState(), page).at(-1)
    const span = event.shiftKey ? spanTo(listed, anchor, name) : null
    if (span) selectSections(selectionStore, page, span)
    else if (!event.shiftKey && addsOne(event)) {
      toggleSection(selectionStore, page, name)
    } else selectSection(selectionStore, page, name)
    if (sectionsOn(selectionStore.getState(), page).includes(name)) {
      canvasView.reveal(box)
    }
  }
  const icon = (
    <PanelTop
      aria-hidden
      className="size-[13px] shrink-0 text-muted-foreground"
    />
  )
  return (
    <li aria-label={`Section ${section.name}`} className="flex flex-col">
      <div className="mx-1.5 overflow-hidden rounded-md">
        <SectionRowMenu
          section={section}
          page={page}
          trigger={
            <div
              className={cn(
                'group flex h-[26px] items-center gap-1.5 pr-1 pl-2 text-foreground',
                selected ? 'bg-primary/26' : 'hover:bg-accent',
              )}
            >
              <button
                type="button"
                aria-label={`${open ? 'Hide' : 'Show'} the frames of ${section.name}`}
                aria-expanded={open}
                onClick={onToggle}
                className="-mr-1.5 -ml-[7px] grid size-6 shrink-0 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {open ? (
                  <ChevronDown aria-hidden className="size-2.5" />
                ) : (
                  <ChevronRight aria-hidden className="size-2.5" />
                )}
              </button>
              {renaming ? (
                <>
                  {icon}
                  <span className="flex min-w-0 flex-1">
                    <RenameField
                      hug
                      name={section.name}
                      label={`Rename section ${section.name}`}
                      onCommit={(name) => {
                        stopSectionRename()
                        if (name === section.name) return
                        calls
                          .renameSection(page, section.name, name)
                          .then((renamed) =>
                            selectSection(selectionStore, page, renamed.name),
                          )
                          .catch(
                            reportRefusal(`Couldn't rename ${section.name}`),
                          )
                      }}
                      onCancel={stopSectionRename}
                    />
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  aria-label={`Select section ${section.name}`}
                  onClick={choose}
                  onDoubleClick={() => {
                    if (canWrite) startSectionRename(section.name)
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'F2' || !canWrite) return
                    event.preventDefault()
                    event.stopPropagation()
                    startSectionRename(section.name)
                  }}
                  className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[5px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  {icon}
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {section.name}
                  </span>
                  <span
                    aria-label={`${count} frame${count === 1 ? '' : 's'}`}
                    className="shrink-0 pr-1.5 text-[color-mix(in_srgb,var(--muted-foreground)_70%,var(--foreground))] tabular-nums"
                  >
                    {count}
                  </span>
                </button>
              )}
            </div>
          }
        />
      </div>
      {open && count > 0 ? (
        <ul
          aria-label={`Frames of ${section.name}`}
          className="flex flex-col pl-3.5"
        >
          {children}
        </ul>
      ) : null}
    </li>
  )
}
