import { pointer } from 'd3-selection'
import { zoomTransform } from 'd3-zoom'
import { type ReactElement, type RefObject, useRef, useState } from 'react'

import { type Action, isEnabled, useActions } from '@/client/actions/registry'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/client/components/ui/context-menu'
import { liveStore, useLive } from '@/client/live/store'
import type { FrameRecord } from '@/shared/records/list'

import { releaseReserved, reservedOn } from '../claims/reservations'
import { CREATE_ACTION } from '../components/actions'
import { UNWRAP_ACTION } from '../element/actions'
import { treeOf } from '../element/tree'
import { up } from '../element/walk'
import { sectionStripAt, selectedElementBoxAt } from '../geometry/hit'
import {
  keepOrSelectSection,
  select,
  selectedElements,
  selectionStore,
  useSelection,
} from '../selection'
import { holdPlace } from './actions'
import { DeleteRow, MenuRow, MenuTitle } from './items'
import { type MenuTarget, menuTarget } from './target'

interface CanvasMenuProps {
  /** The page the canvas shows. */
  page: string
  /** Its shown frames, bottom to top. */
  frames: () => readonly FrameRecord[]
  /** The element `d3-zoom` holds, whose transform maps the screen to the board. */
  viewport: RefObject<HTMLElement | null>
  /** The zoomed layer, which draws the selected element's outline. */
  layer: RefObject<HTMLElement | null>
  /** The hit layer the menu opens on. */
  trigger: ReactElement
}

const WIDTH: Record<MenuTarget['kind'], string> = {
  frame: 'w-55',
  element: 'w-[230px]',
  section: 'w-55',
  canvas: 'w-[210px]',
  reserved: 'w-[210px]',
}

/**
 * The right-click menu, selecting what it lands on first so every item acts
 * the way its key does, and opening nothing for a Ctrl-press the gestures took.
 */
export function CanvasMenu({
  page,
  frames,
  viewport,
  layer,
  trigger,
}: CanvasMenuProps) {
  const [target, setTarget] = useState<MenuTarget | null>(null)
  const forgetPlace = useRef<() => void>(undefined)

  const land = (event: MouseEvent) => {
    const view = viewport.current
    const drawn = layer.current
    if (!view || !drawn) return null
    const transform = zoomTransform(view)
    const [x, y] = transform.invert(pointer(event, view))
    const { element } = selectionStore.getState()
    const box = element ? selectedElementBoxAt(drawn, { x, y }) : null
    const shown = frames()
    return menuTarget(
      shown,
      { x, y },
      transform.k,
      element && box ? { frame: element.frame, box } : null,
      reservedOn(liveStore.getState().claims, shown, page).map(({ claim }) => ({
        frame: claim.frame,
        box: claim.box,
      })),
      sectionStripAt(drawn, event) ?? null,
    )
  }

  return (
    <ContextMenu
      onOpenChangeComplete={(opened) => {
        if (!opened) forgetPlace.current?.()
      }}
    >
      <ContextMenuTrigger
        render={trigger}
        onContextMenu={(event) => {
          const landed = event.nativeEvent.defaultPrevented
            ? null
            : land(event.nativeEvent)
          if (!landed) {
            event.preventBaseUIHandler()
            return
          }
          if (landed.kind === 'frame') {
            const { frames: chosen, element } = selectionStore.getState()
            if (element || !chosen.includes(landed.frame.ref)) {
              select(selectionStore, page, [landed.frame.ref])
            }
          }
          if (landed.kind === 'section') {
            keepOrSelectSection(selectionStore, page, landed.section)
          }
          forgetPlace.current = holdPlace({
            at: landed.at,
            frame:
              landed.kind === 'frame' || landed.kind === 'element'
                ? landed.frame.ref
                : null,
          })
          setTarget(landed)
        }}
      />
      <ContextMenuContent className={target ? WIDTH[target.kind] : undefined}>
        {target?.kind === 'frame' ? <FrameItems /> : null}
        {target?.kind === 'element' ? <ElementItems noteable /> : null}
        {target?.kind === 'section' ? <SectionItems /> : null}
        {target?.kind === 'canvas' ? <CanvasItems /> : null}
        {target?.kind === 'reserved' ? (
          <ReservedItems frame={target.frame} />
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * A reserved box's menu, whose one row drops the reservation whichever
 * session holds it, so the box is free for the developer's own frame. A
 * read-only tab shows it disabled, as every write row is.
 */
function ReservedItems({ frame }: { frame: string }) {
  const canWrite = useLive((state) => state.canWrite)
  return (
    <ContextMenuGroup>
      <MenuTitle>Reservation</MenuTitle>
      <ContextMenuItem
        disabled={!canWrite}
        onClick={() => void releaseReserved(frame)}
      >
        Release reservation
      </ContextMenuItem>
    </ContextMenuGroup>
  )
}

const FRAME_IDS = [
  'view.zoomToSelection',
  'frame.copy',
  'frame.cut',
  'frame.copyPng',
  'frame.duplicate',
  'section.wrap',
  'frame.rename',
  'frame.fit',
  'frame.compare',
  'note.addOnFrame',
  'tool.note',
  'frame.hide',
  'frame.lock',
  'frame.flipTheme',
  'frame.delete',
] as const

/** What a layers row changes in the Frame menu. */
interface FrameRow {
  /** Whether the row's frame is selected, which a hidden one never is, greying every item acting on the selection. */
  held: boolean
  /** Opens the name field on the row, where the canvas opens the inspector's. */
  rename: Action
}

/**
 * The Frame menu's items. One opened from a layers `row` leads with Zoom to
 * frame and leaves out Add a note, which needs the point the canvas was
 * clicked at.
 */
export function FrameItems({ row }: { row?: FrameRow }) {
  const actions = useActions(FRAME_IDS)
  const [
    zoom,
    copy,
    cut,
    copyPng,
    duplicate,
    wrap,
    rename,
    fit,
    compare,
    note,
    noteTool,
    hide,
    lock,
    flip,
    remove,
  ] = !row || row.held ? actions : actions.map(() => undefined)
  // Counted as the selection's size chip counts them.
  const selected = useSelection((state) => state.frames.length)
  const count = !row || row.held ? selected : 1
  return (
    <>
      <ContextMenuGroup>
        <MenuTitle>{count > 1 ? `${count} frames` : 'Frame'}</MenuTitle>
        {row ? (
          <MenuRow action={zoom}>
            {count > 1 ? 'Zoom to frames' : 'Zoom to frame'}
          </MenuRow>
        ) : null}
        <MenuRow action={copy}>Copy</MenuRow>
        <MenuRow action={cut}>Cut</MenuRow>
        <MenuRow action={copyPng}>Copy as PNG</MenuRow>
        <MenuRow action={duplicate}>Duplicate</MenuRow>
        <MenuRow action={wrap}>Wrap in section</MenuRow>
        <MenuRow action={row?.rename ?? rename} binding={rename?.keys?.[0]}>
          Rename
        </MenuRow>
        <MenuRow action={fit}>Resize to fit</MenuRow>
        <MenuRow action={compare}>Compare with before</MenuRow>
        {row ? null : (
          <MenuRow action={note} binding={noteTool?.keys?.[0]}>
            Add a note
          </MenuRow>
        )}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <MenuRow action={hide}>Hide</MenuRow>
        <MenuRow action={lock}>{lock?.checked?.() ? 'Unlock' : 'Lock'}</MenuRow>
        <MenuRow action={flip}>{flip?.label ?? 'Flip frame theme'}</MenuRow>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <DeleteRow action={remove} />
    </>
  )
}

const SECTION_IDS = [
  'view.zoomToSelection',
  'section.copyPng',
  'section.rename',
  'section.delete',
] as const

/** The Section menu's items, the same from a section's name on the canvas and its layers row. */
export function SectionItems() {
  const [zoom, copyPng, rename, remove] = useActions(SECTION_IDS)
  const count = useSelection((state) => state.sections?.length ?? 0)
  const several = count > 1
  return (
    <>
      <ContextMenuGroup>
        <MenuTitle>{several ? `${count} sections` : 'Section'}</MenuTitle>
        <MenuRow action={zoom}>
          {several ? 'Zoom to sections' : 'Zoom to section'}
        </MenuRow>
        <MenuRow action={copyPng}>Copy as PNG</MenuRow>
        <MenuRow action={rename}>Rename</MenuRow>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <DeleteRow action={remove}>
        {several ? 'Delete sections' : 'Delete section'}
      </DeleteRow>
    </>
  )
}

const ELEMENT_IDS = [
  'note.addHere',
  'tool.note',
  'element.wrap',
  CREATE_ACTION,
  UNWRAP_ACTION,
  'element.up',
  'view.zoomToSelection',
  'element.toFront',
  'element.forward',
  'element.moveDown',
  'element.backward',
  'element.moveUp',
  'element.toBack',
  'element.hide',
  'element.lock',
  'frame.copyPng',
  'element.delete',
] as const

/**
 * The Element menu's items. A menu opened off the canvas, as a layers row's,
 * leaves out Add a note here, which needs the point the canvas was clicked at.
 */
export function ElementItems({ noteable }: { noteable: boolean }) {
  const [
    note,
    noteTool,
    wrap,
    create,
    unwrap,
    parent,
    zoom,
    toFront,
    forward,
    forwardKey,
    backward,
    backwardKey,
    toBack,
    hide,
    lock,
    copyPng,
    remove,
  ] = useActions(ELEMENT_IDS)
  const element = useSelection((state) => state.element ?? null)
  const several = useSelection((state) => selectedElements(state).length > 1)
  const tree = element ? treeOf(element.frame) : null
  // Esc from an element sitting directly in `body` selects the frame itself.
  const atTop =
    element && tree ? up(tree.elements, element.index) === null : true
  return (
    <>
      <ContextMenuGroup>
        <MenuTitle>Element</MenuTitle>
        {several && wrap && isEnabled(wrap) ? (
          <MenuRow action={wrap}>Use auto layout</MenuRow>
        ) : null}
        {noteable ? (
          <MenuRow action={note} binding={noteTool?.keys?.[0]}>
            Add a note here
          </MenuRow>
        ) : null}
        <MenuRow action={parent}>
          {atTop ? 'Select frame' : 'Select parent'}
        </MenuRow>
        <MenuRow action={zoom}>Zoom to selection</MenuRow>
        {!several && create && isEnabled(create) ? (
          <MenuRow action={create}>Create component</MenuRow>
        ) : null}
        {unwrap && isEnabled(unwrap) ? (
          <MenuRow action={unwrap}>Remove container</MenuRow>
        ) : null}
        <ContextMenuSeparator />
        <MenuRow action={toFront}>Bring to front</MenuRow>
        <MenuRow action={forward} binding={forwardKey?.keys?.[0]}>
          Bring forward
        </MenuRow>
        <MenuRow action={backward} binding={backwardKey?.keys?.[0]}>
          Send backward
        </MenuRow>
        <MenuRow action={toBack}>Send to back</MenuRow>
        <ContextMenuSeparator />
        <MenuRow action={hide}>{hide?.checked?.() ? 'Show' : 'Hide'}</MenuRow>
        <MenuRow action={lock}>{lock?.checked?.() ? 'Unlock' : 'Lock'}</MenuRow>
        <ContextMenuSeparator />
        <MenuRow action={copyPng}>Copy frame as PNG</MenuRow>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <DeleteRow action={remove} />
    </>
  )
}

const CANVAS_IDS = [
  'frame.pasteAt',
  'frame.paste',
  'frame.newAt',
  'tool.frame',
  'selection.all',
  'view.zoomToFit',
  'view.hideUi',
] as const

function CanvasItems() {
  const [pasteAt, paste, newAt, frameTool, all, fit, hideUi] =
    useActions(CANVAS_IDS)
  return (
    <ContextMenuGroup>
      <MenuTitle>Empty canvas</MenuTitle>
      <MenuRow action={pasteAt} binding={paste?.keys?.[0]}>
        Paste here
      </MenuRow>
      <MenuRow action={newAt} binding={frameTool?.keys?.[0]}>
        New frame here
      </MenuRow>
      <ContextMenuSeparator />
      <MenuRow action={all}>Select all</MenuRow>
      <MenuRow action={fit}>Zoom to fit</MenuRow>
      <MenuRow action={hideUi}>Hide UI</MenuRow>
    </ContextMenuGroup>
  )
}
