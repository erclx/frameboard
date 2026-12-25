import type {
  CarriedAs,
  ResizeRead,
  ShownMeasure,
} from '@/shared/frame-bridge/live-element'
import type { FrameRecord, SectionRecord } from '@/shared/records/list'

import type { GroupMember, MemberEdit } from '../element/group'
import type { Ground, Touching } from '../element/pick'
import type {
  DragSize,
  ElementResize,
  GroupEdit,
  PlacedMove,
  PlacedOffsets,
} from '../element/resize'
import type { ElementRotate } from '../element/rotate'
import type { ElementKey } from '../selection'
import type { Box, Point } from './box'
import type { Corner, Handle } from './resize'

/** What a frame answers for a press on its body: the element picked, and what lies there when none is. */
export interface BodyRead {
  key: Promise<ElementKey | null>
  ground: Promise<Ground>
}

/** A press or drag in progress, by what it acts on, and what its release reads. */
export type Gesture =
  | {
      kind: 'press'
      frame: FrameRecord
      shift: boolean
      /** Whether it landed on the selected frame's bare body, where a drag marquees its elements, null until the frame answers. */
      inner: boolean | null
      /** Whether the press selected the frame, which was not selected before it. */
      fresh: boolean
    }
  /**
   * A press on a frame's body outside the selection, or any body past an
   * inspector field, which picks the element under it: a click selects it or
   * clears on white space, and a drag carries it once the selection measures it.
   */
  | {
      kind: 'pick'
      frame: FrameRecord
      /** The pick, undefined until the frame answers. */
      picked: ElementKey | null | undefined
      lands: BodyRead
      /** Whether the frame or an element of it was selected, where a bare-body drag marquees. */
      marquees: boolean
      /** Whether the press found the frame unselected, which a click reveals. */
      fresh: boolean
    }
  /** A marquee inside one selected frame, selecting the elements it touches. */
  | {
      kind: 'inner-marquee'
      frame: FrameRecord
      base: readonly ElementKey[]
      /** Which elements a rectangle touches, null until the frame's boxes answer. */
      touching: Touching | null
      boxes: Promise<Touching>
    }
  /** A press on a frame's findings badge, which opens its list on release and selects nothing. */
  | { kind: 'badge'; ref: string }
  /** A press on a button in a frame's label, clicked on release, selecting nothing. */
  | { kind: 'control'; element: HTMLElement }
  /** A drag on a compared frame's split divider, which moves it and selects nothing. */
  | { kind: 'divider' }
  | { kind: 'marquee'; shift: boolean; base: readonly string[] }
  | { kind: 'resize'; corner: Corner; boxes: Record<string, Box>; bounds: Box }
  | { kind: 'move'; boxes: Record<string, Box>; bounds: Box }
  /**
   * A press on the selected element, which a drag turns into a move of it
   * and a plain click keeps. `frame` holds a press inside its box, which a
   * Shift-click toggles, and is null on its outline.
   */
  | {
      kind: 'element'
      key: ElementKey
      frame: FrameRecord | null
      shift: boolean
      /** The offsets a placed element holds, whose drag moves them rather than carrying it. */
      placed: PlacedOffsets | null
      /** Where it draws, null while nothing has measured it. */
      box: Box | null
    }
  /** A drag of the selected placed element, written as its offsets on release inside a frame. */
  | {
      kind: 'placed'
      key: ElementKey
      box: Box | null
      from: PlacedOffsets
      move: PlacedMove
      to: PlacedOffsets | null
      /** Whether Alt is down, so the drag draws a copy and the element holds. */
      copying: boolean
    }
  /**
   * A drag carrying the selected element in the flow, dropped where it draws in
   * a plain container, into the gap under release in flex or grid, or over
   * bare canvas into a frame of its own.
   */
  | {
      kind: 'carry'
      key: ElementKey
      box: Box | null
      /** Whether it follows the pointer, never moves as words of a run do, or moves among its siblings when null. */
      as: CarriedAs | null
      /** How far the drag carried it, in its frame's whole pixels, which the drop lands it by. */
      by: Point
      /** Where the frame draws the last step, so the outline holds there after a release. */
      drawn: Promise<ShownMeasure | null>
    }
  /** A press on a corner of several selected elements' box, which a drag turns into a scale of them. */
  | { kind: 'group-corner'; corner: Corner }
  /** A drag of several selected elements, each free one moved as far, written as one step on release. */
  | {
      kind: 'group'
      keys: readonly ElementKey[]
      members: readonly GroupMember[]
      /** Where each member drew on the canvas at the press, by its index. */
      boxes: ReadonlyMap<number, Box>
      edit: GroupEdit
      edits: readonly MemberEdit[]
      moved: boolean
      /** Whether Alt is down, so the drag draws copies and the members hold. */
      copying: boolean
    }
  /** A corner drag of several selected elements' box, scaling each, written as one step on release. */
  | {
      kind: 'group-resize'
      corner: Corner
      members: readonly GroupMember[]
      bounds: Box
      edit: GroupEdit
      edits: readonly MemberEdit[]
      moved: boolean
    }
  /** A press on a corner or an edge of an element that takes a resize, which a drag turns into one. */
  | {
      kind: 'corner'
      key: ElementKey
      corner: Handle
      box: Box
      read: ResizeRead
      /** The offsets a placed element holds, which a drag pinning another side moves too. */
      placed: PlacedOffsets | null
    }
  /** A corner or edge drag of the selected element, written as its size on release. */
  | {
      kind: 'element-resize'
      corner: Handle
      box: Box
      read: ResizeRead
      placed: PlacedOffsets | null
      resize: ElementResize
      size: DragSize | null
      offsets: PlacedOffsets | null
    }
  /** A press in the turn zone outside a corner of the selected element, which a drag turns into a turn of it. */
  | { kind: 'turn-press'; key: ElementKey; box: Box }
  /** A turn of the selected element about its center, written as its `rotate` on release. */
  | {
      kind: 'rotate'
      center: Point
      rotate: ElementRotate
      /** The degrees the pointer swept clockwise since the press. */
      delta: number
    }
  /** A press on a section's name, which selects it, Shift adding it or taking it out, and a drag moves every selected one. */
  | { kind: 'section'; section: SectionRecord; shift: boolean }
  /** A drag carrying the selected sections and every frame they hold, written as one step. */
  | {
      kind: 'section-move'
      sections: readonly SectionRecord[]
      /** The frames' boxes the drag started from, by ref. */
      boxes: Record<string, Box>
      /** Each section's box as last drawn, by name. */
      drawn: Readonly<Record<string, Box>>
    }
  /** A corner drag of the selected sections' box, scaling each and leaving their frames. */
  | {
      kind: 'section-resize'
      sections: readonly SectionRecord[]
      corner: Corner
      drawn: Readonly<Record<string, Box>>
    }
  /** A drag that may not change anything, such as one on a locked frame. */
  | { kind: 'none' }

/** A corner mark that takes a press, and what the press needs from it. */
export type Mark =
  | {
      kind: 'element'
      key: ElementKey
      corner: Handle
      box: Box
      read: ResizeRead
    }
  | { kind: 'rotate'; key: ElementKey; corner: Corner; box: Box }
  | { kind: 'section'; sections: readonly SectionRecord[]; corner: Corner }
  | { kind: 'group'; corner: Corner }
  | { kind: 'frame'; corner: Corner }
