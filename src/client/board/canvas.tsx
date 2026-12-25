import { pointer, select } from 'd3-selection'
import { zoom, type ZoomBehavior, zoomIdentity, zoomTransform } from 'd3-zoom'
import {
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useShallow } from 'zustand/react/shallow'

import { useCharacterKeysOn } from '@/client/actions/character-keys'
import { modHeld } from '@/client/actions/keys'
import { findAction, isEnabled } from '@/client/actions/registry'
import { cn } from '@/client/lib/cn'
import { TAB_ID } from '@/client/live/socket'
import { identityOf, liveStore, under, useLive } from '@/client/live/store'
import { type Structure, structure } from '@/client/live/structure'
import { useUnseen } from '@/client/live/unseen'
import { writeBoard } from '@/client/live/write'
import type { FramePoint } from '@/shared/frame-bridge/messages'
import { drawnExtent } from '@/shared/frame-widths'
import type { Finding } from '@/shared/records/check'
import type { Claim } from '@/shared/records/claims'
import type { FrameRecord, PageRecord } from '@/shared/records/list'

import { useDwell } from './changes/dwell'
import { ChangeGlow } from './changes/glow'
import { reservedOn, useReservedBoxes } from './claims/reservations'
import { ReservedBoxes } from './claims/reserved'
import { WaitingCards, WaitingDock } from './claims/waiting-card'
import { useComponentActions } from './components/actions'
import { CreateComponentDialog } from './components/create-dialog'
import {
  byCenter,
  mountedRefs,
  type Size,
  useStagedLive,
  type View,
} from './cull'
import { POSE_BAR_ROOM } from './device/poses'
import { showsDeviceBar } from './device/turn'
import { useElementActions } from './element/actions'
import { BindingLinks } from './element/binding-links'
import { DragPictures } from './element/drag-picture'
import { ElementGhosts, ElementOverlay } from './element/overlay'
import { pickAtDepth, pickBelow } from './element/pick'
import { followReports } from './element/report'
import {
  editTextInPlace,
  editTextWhenShown,
  framePoint,
  pressInEdit,
  type TextEditing,
  type WriteText,
} from './element/text-in-place'
import { readTree } from './element/tree'
import { turnInPlace } from './element/turn'
import { writeText } from './element/write-text'
import { Frame, LabelRename } from './frame'
import { useGeometryActions } from './geometry/actions'
import { attachGestures } from './geometry/gestures'
import {
  drawnAt,
  frameAt,
  labelUnderStrip,
  sectionStripAt,
} from './geometry/hit'
import { SelectionOverlay } from './geometry/overlay'
import { followPending, withDrawn } from './geometry/write'
import { GuideCard } from './guide/card'
import { useShowsGuide } from './guide/state'
import { trackHover } from './hover'
import {
  foldRooms,
  labelRoom,
  markCrowded,
  markFolded,
  markHovered,
} from './label-room'
import { reportRefusal } from './left-panel/page-actions'
import { useMenuActions } from './menus/actions'
import { CanvasMenu } from './menus/canvas'
import { followSpacePan, modeStore, useMode } from './mode'
import { NotesLayer } from './notes/markers'
import { type BoardPoint, pickAt } from './notes/pick'
import { closeNote, notesUi, useNoteTool } from './notes/tool'
import { type ClientPoint, useAssetDrop } from './place/asset-drop'
import { DropGhost } from './place/drop-ghost'
import { DropLine } from './place/drop-line'
import { ShapeDraft } from './place/shape-draft'
import {
  armedStore,
  placedKind,
  placesElement,
  usePlaceTools,
} from './place/tool'
import { takeDraft } from './place/tool'
import {
  deleteElement,
  deleteOnLeave,
  placeElement,
  placeFile,
  type Unused,
} from './place/write'
import { enteredStore } from './play/entered'
import { KeepBar } from './play/keep-bar'
import { PlayShield } from './play/shield'
import { pressRail, railReach } from './scroll/page'
import { placeSection } from './sections/actions'
import { SectionBoxes } from './sections/box'
import { publishFolds } from './sections/folds'
import {
  type ElementKey,
  followSelection,
  selectElement,
  selectionStore,
} from './selection'
import { SpeakerNotesStrip } from './speaker-notes/strip'
import { startFrameRename } from './structure/actions'
import { DRAWN_FRAME_MIN, placeFrame } from './structure/tool'
import {
  attachCanvas,
  type CanvasControls,
  reportHandMove,
  reportZoom,
  reportZoomWritten,
} from './view'
import {
  createWheelRun,
  isNotch,
  PAN_EASE_MS,
  panEase,
  wheelPixels,
  wheelZoom,
} from './wheel'
import { LinkedBoxes } from './widths/linked-box'

const SCALE_EXTENT: [number, number] = [0.02, 4]

const FIT_PADDING = 64

/** The screen pixels a fit keeps clear under a device at the bottom, for its bar and the size chip below it. */
const FOLD_CHROME_ROOM = POSE_BAR_ROOM + 24
/** Screen pixels a press may move and still count as a click. */
const PLAY_CLICK_SLOP = 3
/** How long a gesture has to rest before the view counts as settled and the cull runs. */
const SETTLE_MS = 150
/**
 * How long a zoom holds `--zoom` after writing it. Every step writing it
 * restyled each label, outline, and device body on the page, so the steps
 * after a write scale the chrome with the canvas until this passes.
 */
const ZOOM_WRITE_MS = 100
/** The ratio a held `--zoom` may trail the canvas by before it is written early, past which a trackpad zoom seldom steps. */
const ZOOM_DRIFT = 1.5
/** How long the view takes to travel to a shown frame. */
const FOCUS_MS = 400

/** Each page's view for the session by its identity, so leaving a page and coming back keeps it, and so does a rename. */
const pageViews = new Map<string, View>()
/**
 * Each page whose view is still the empty start nobody has moved, so its
 * first frames fit on arrival. A press is no move, since the guide card sits
 * on the canvas and a click on it reports one.
 */
const untouchedEmpty = new Set<string>()

const NONE_KEPT: Readonly<Record<string, number>> = {}

interface CanvasProps {
  page: PageRecord
  /** Per-frame reload counters by ref, absent meaning zero. */
  reloads: Readonly<Record<string, number>>
  /** How many of each frame's reloads its own iframe kept its page through, by ref, absent meaning zero. */
  kept?: Readonly<Record<string, number>>
  /** Check findings by frame ref, absent meaning none. */
  findings?: Readonly<Record<string, readonly Finding[]>>
  /** The live claims by frame ref, absent meaning nobody holds the frame. */
  claims?: Readonly<Record<string, Claim>>
  /** A frame to bring into view, as `show` asks, once it is on this page. */
  focus?: string | null
  /** The server calls the empty page's Show writes and the Section tool go through, the board's own when absent. */
  calls?: Structure
  /** Called once the view has started toward `focus`. */
  onFocused?: () => void
  /**
   * Called once the first staging finishes and every culled frame is live,
   * and again each time a hidden `Activity` reveals the canvas once live.
   */
  onLive?: () => void
}

/**
 * One page's frames on a pannable layer. Pan and zoom write the transform from
 * the `d3-zoom` handler and never touch React state, so a gesture renders
 * nothing until the view settles.
 */
export function Canvas({
  page,
  reloads,
  kept = NONE_KEPT,
  findings,
  claims,
  focus,
  onFocused,
  onLive,
  calls = structure,
}: CanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const hitRef = useRef<HTMLDivElement>(null)
  const notesLayerRef = useRef<HTMLDivElement>(null)
  const cursorAtRef = useRef<
    ReturnType<typeof attachGestures>['cursorAt'] | null
  >(null)
  const dropPicksRef = useRef<(() => void) | null>(null)
  // The markers read the live frames, so they render again once the layer exists.
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const moveToRef = useRef<((view: View) => void) | null>(null)
  const controlsRef = useRef<CanvasControls | null>(null)
  // The page as first known, so a rename keeps the view and every frame.
  const aliases = useLive((state) => state.aliases)
  const identity = identityOf(aliases, page.ref)
  const picks = useRef(0)
  // Kept, since a double-click's first press selects the frame before it arrives.
  const pressedOn = useRef<ElementKey | null>(null)
  // The in-place text edit open or waiting, on a frame's reload or with a placed Text on the inspector, which a press inside keeps.
  const editing = useRef<{ key: ElementKey; edit: TextEditing } | null>(null)
  useEffect(
    () => () => {
      editing.current?.edit.cancel()
      editing.current = null
    },
    [page.ref],
  )
  /** Where a Move press lands in the text open for typing, null for a press anywhere else. */
  const caretPointOf = (
    event: MouseEvent,
    viewport: HTMLElement,
    layer: HTMLElement,
  ): { edit: TextEditing; at: FramePoint } | null => {
    const open = editing.current
    const { tool, spacePan } = modeStore.getState()
    if (!open?.edit.isOpen() || tool !== 'move' || spacePan) return null
    // The press is read off the selection's outline, which draws another element once one is picked.
    const { element } = selectionStore.getState()
    if (element?.frame !== open.key.frame || element.index !== open.key.index) {
      return null
    }
    const [x, y] = zoomTransform(viewport).invert(pointer(event, viewport))
    const at = pressInEdit(layer, withDrawn(framesRef.current), open.key, {
      x,
      y,
    })
    return at ? { edit: open.edit, at } : null
  }
  const playing = useMode((state) => state.mode === 'play')
  const hand = useMode((state) => state.tool === 'hand')
  const noting = useMode((state) => state.tool === 'note')
  const framing = useMode((state) => state.tool === 'frame')
  const sectioning = useMode((state) => state.tool === 'section')
  const placing = useMode((state) => placesElement(state.tool))
  const spacePan = useMode((state) => state.spacePan)
  useEffect(() => followSpacePan(window), [])
  useNoteTool()
  usePlaceTools()
  const unseen = useUnseen(useShallow((state) => under(state.unseen, page.ref)))
  const [settled, setSettled] = useState<{ view: View; size: Size } | null>(
    null,
  )
  const frames = useMemo(
    () => page.frames.filter((frame) => !frame.hidden),
    [page.frames],
  )
  // Refs, so a frame change rebinds neither the zoom effect nor the gestures.
  const framesRef = useRef(frames)
  const sectionsRef = useRef(page.sections)
  const pageFramesRef = useRef(page.frames)
  const pageRefRef = useRef(page.ref)
  useLayoutEffect(() => {
    framesRef.current = frames
    sectionsRef.current = page.sections
    pageFramesRef.current = page.frames
    pageRefRef.current = page.ref
  }, [frames, page.sections, page.frames, page.ref])
  // Read by the zoom handler, which marks crowded labels with no render.
  const rooms = useMemo(() => labelRoom(frames), [frames])
  const roomsRef = useRef(rooms)
  useLayoutEffect(() => {
    roomsRef.current = rooms
    const viewport = viewportRef.current
    const layer = layerRef.current
    if (viewport && layer) markCrowded(layer, rooms, zoomTransform(viewport).k)
  }, [rooms])
  // Read the same way, folding a label that would cross its section's edge into the strip.
  const folds = useMemo(
    () => foldRooms(frames, page.sections),
    [frames, page.sections],
  )
  const foldsRef = useRef(folds)
  useLayoutEffect(() => {
    foldsRef.current = folds
    const viewport = viewportRef.current
    const layer = layerRef.current
    if (viewport && layer) {
      publishFolds(markFolded(layer, folds, zoomTransform(viewport).k))
    }
  }, [folds])
  // Set once the in-place edit below is defined, for Enter on a selected text.
  const openTextRef = useRef<((key: ElementKey) => void) | null>(null)
  // Ahead of the geometry keys, so Esc goes up from an element before it clears.
  useElementActions(page.ref, openTextRef)
  useComponentActions()
  useGeometryActions(page.ref, frames)
  useMenuActions(
    page.ref,
    page.frames,
    (ref) =>
      layerRef.current?.querySelector<HTMLIFrameElement>(
        `[data-frame="${CSS.escape(ref)}"] iframe`,
      )?.dataset.renderedAt ?? null,
  )

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const layer = layerRef.current
    if (!viewport || !layer) return
    const selection = select(viewport)
    let timer: ReturnType<typeof setTimeout> | undefined
    // Marks the canvas's own moves, since `sourceEvent` is absent on wheel and key pans.
    let travelling = false

    // Open while a write holds the steps after it, and closed once a hold passes unchanged.
    let zoomHold: ReturnType<typeof setTimeout> | undefined
    let written = 0
    const writeZoom = () => {
      const { k } = zoomTransform(viewport)
      if (k === written) return false
      written = k
      for (const moved of [layer, notesLayerRef.current]) {
        moved?.style.setProperty('--zoom', String(k))
      }
      reportZoomWritten()
      return true
    }
    const endHold = () => {
      zoomHold = writeZoom() ? setTimeout(endHold, ZOOM_WRITE_MS) : undefined
    }
    const stepZoom = (k: number) => {
      if (k === written) return
      if (zoomHold === undefined) {
        writeZoom()
        zoomHold = setTimeout(endHold, ZOOM_WRITE_MS)
      } else if (Math.max(k / written, written / k) > ZOOM_DRIFT) {
        writeZoom()
      }
    }

    const settle = (view: View) => {
      clearTimeout(zoomHold)
      zoomHold = undefined
      writeZoom()
      setSettled({ view, size: sizeOf(viewport) })
    }

    const zoomer: ZoomBehavior<HTMLDivElement, unknown> = zoom<
      HTMLDivElement,
      unknown
    >()
      .scaleExtent(SCALE_EXTENT)
      // Slack, so a jittered trackpad press still enters a frame in Play.
      .clickDistance(PLAY_CLICK_SLOP)
      // A primary drag pans only under Hand, in Play, or with Space, since Move selects.
      .filter((event: MouseEvent | WheelEvent | TouchEvent) => {
        if (event.type === 'wheel' || event.type.startsWith('touch')) {
          return true
        }
        const { button, ctrlKey } = event as MouseEvent
        if (ctrlKey) return false
        const { mode, tool, spacePan } = modeStore.getState()
        return (
          button === 1 ||
          (button === 0 && (tool === 'hand' || mode === 'play' || spacePan))
        )
      })
      .on('zoom', ({ transform: { x, y, k } }) => {
        clearTimeout(timer)
        for (const moved of [layer, notesLayerRef.current]) {
          if (!moved) continue
          moved.style.transform = `translate(${x}px, ${y}px) scale(${k})`
        }
        stepZoom(k)
        markCrowded(layer, roomsRef.current, k)
        publishFolds(markFolded(layer, foldsRef.current, k))
        pageViews.set(identity, { x, y, k })
        reportZoom(k)
        if (!travelling) {
          untouchedEmpty.delete(identity)
          reportHandMove()
        }
      })
      .on('end', ({ transform: { x, y, k } }) => {
        clearTimeout(timer)
        timer = setTimeout(() => settle({ x, y, k }), SETTLE_MS)
      })

    const zoomBy: CanvasControls['zoomBy'] = (factor, at) =>
      zoomer.scaleBy(
        selection,
        factor,
        at && pointer({ clientX: at.x, clientY: at.y }, viewport),
      )

    const takesWheel = createWheelRun()
    selection
      .call(zoomer)
      .on('dblclick.zoom', null)
      // A plain wheel pans and a pinch, a wheel with ctrlKey, zooms, as design tools do.
      .on(
        'wheel.zoom',
        (event: WheelEvent) => {
          if (!takesWheel(event)) {
            // No note scrolls sideways, so a swipe over one would turn the browser back a page.
            if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
              event.preventDefault()
            }
            return
          }
          event.preventDefault()
          if (event.ctrlKey || event.metaKey) {
            const { clientX: x, clientY: y, deltaY, deltaMode } = event
            zoomBy(wheelZoom(deltaY, deltaMode), { x, y })
            return
          }
          // Shift turns a wheel sideways, which Chromium on Linux leaves on deltaY.
          const sideways = event.shiftKey && event.deltaX === 0
          const deltaX = sideways ? event.deltaY : event.deltaX
          const deltaY = sideways ? 0 : event.deltaY
          const { deltaMode } = event
          const dx = -wheelPixels(deltaX, deltaMode)
          const dy = -wheelPixels(deltaY, deltaMode)
          const notchX = isNotch(deltaX, deltaMode)
          const notchY = isNotch(deltaY, deltaMode)
          panScreen(notchX ? 0 : dx, notchY ? 0 : dy)
          if (notchX || notchY) glideBy(notchX ? dx : 0, notchY ? dy : 0)
        },
        { passive: false },
      )

    let animation = 0
    /** Where the travel under way ends, null with none. */
    let heading: View | null = null
    const stopTravel = () => {
      cancelAnimationFrame(animation)
      heading = null
    }
    const panScreen = (dx: number, dy: number) => {
      if (dx === 0 && dy === 0) return
      const k = zoomTransform(viewport).k
      zoomer.translateBy(selection, dx / k, dy / k)
    }

    // In screen pixels, so a zoom mid-glide moves nothing.
    let glide = 0
    let left = { x: 0, y: 0 }
    const stopGlide = () => {
      cancelAnimationFrame(glide)
      left = { x: 0, y: 0 }
    }
    const glideBy = (dx: number, dy: number) => {
      // The developer took the view from any travel under way.
      stopTravel()
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        panScreen(dx, dy)
        return
      }
      cancelAnimationFrame(glide)
      const total = { x: left.x + dx, y: left.y + dy }
      left = total
      const began = performance.now()
      let covered = 0
      const step = (now: number) => {
        const share = panEase(
          Math.min(1, Math.max(0, now - began) / PAN_EASE_MS),
        )
        panScreen(total.x * (share - covered), total.y * (share - covered))
        covered = share
        left = { x: total.x * (1 - share), y: total.y * (1 - share) }
        if (share < 1) glide = requestAnimationFrame(step)
      }
      glide = requestAnimationFrame(step)
    }
    const apply = ({ x, y, k }: View) => {
      travelling = true
      try {
        zoomer.transform(selection, zoomIdentity.translate(x, y).scale(k))
      } finally {
        travelling = false
      }
    }

    // Read by both fits, and none in Play, which draws no box.
    const reservedBoxes = () =>
      modeStore.getState().mode === 'play'
        ? []
        : reservedOn(
            liveStore.getState().claims,
            pageFramesRef.current,
            pageRefRef.current,
          ).map(({ claim }) => ({ box: claim.box }))

    // A page drawn on or reserved since it was left empty opens fitted.
    const stored = pageViews.get(identity)
    const untouched = !stored || untouchedEmpty.has(identity)
    const opening = [...framesRef.current, ...reservedBoxes()]
    const empty = opening.length === 0
    if (empty && untouched) untouchedEmpty.add(identity)
    else untouchedEmpty.delete(identity)
    const start =
      stored && (empty || !untouched)
        ? stored
        : fitView(opening, sizeOf(viewport))
    apply(start)
    clearTimeout(timer)
    settle(start)

    // A reload paints the board ahead of its claims, so a page left empty fits once they land.
    const stopAwaiting = liveStore.getState().claimsRead
      ? undefined
      : liveStore.subscribe(({ claimsRead }) => {
          if (!claimsRead) return
          stopAwaiting?.()
          const reserved = reservedBoxes()
          if (reserved.length === 0 || !untouchedEmpty.delete(identity)) return
          apply(fitView(reserved, sizeOf(viewport)))
        })

    const resize = new ResizeObserver(() =>
      settle(pageViews.get(identity) ?? start),
    )
    resize.observe(viewport)

    moveToRef.current = (target) => {
      stopTravel()
      stopGlide()
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        apply(target)
        return
      }
      heading = target
      const from = zoomTransform(viewport)
      const began = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, (now - began) / FOCUS_MS)
        if (t === 1) {
          heading = null
          apply(target)
          return
        }
        const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
        apply({
          x: from.x + (target.x - from.x) * eased,
          y: from.y + (target.y - from.y) * eased,
          // Scale travels evenly in ratio, so zooming in and out read alike.
          k: from.k * (target.k / from.k) ** eased,
        })
        animation = requestAnimationFrame(step)
      }
      animation = requestAnimationFrame(step)
    }

    // A press anywhere on the canvas is the developer taking the view.
    const press = () => {
      stopGlide()
      reportHandMove()
    }
    viewport.addEventListener('pointerdown', press, { capture: true })

    // Found by geometry, since the hit layer covers every frame.
    let hovered: string | null = null
    const hover = (ref: string | null) => {
      if (ref === hovered) return
      hovered = ref
      markHovered(layer, ref)
    }
    // What a click there would select, outlined on the canvas and tinted in Layers.
    const pointing = trackHover((at, deep) =>
      pickAtDepth(
        layer,
        withDrawn(framesRef.current),
        at,
        selectionStore.getState().element ?? null,
        readTree,
        { deep },
      ),
    )
    const pointAt = (
      event: PointerEvent,
      at: { x: number; y: number },
      onStrip: boolean,
    ) => {
      const { mode, tool, spacePan } = modeStore.getState()
      const picks =
        mode === 'edit' &&
        tool === 'move' &&
        !spacePan &&
        event.buttons === 0 &&
        event.pointerType !== 'touch'
      // A label, a section's strip, and the canvas pick no element, so they mark none.
      const body = withDrawn(framesRef.current).some(
        ({ box, hidden }) =>
          !hidden &&
          at.x >= box.x &&
          at.x <= box.x + box.width &&
          at.y >= box.y &&
          at.y <= box.y + box.height,
      )
      resting = picks && body && !onStrip ? { at, deep: modHeld(event) } : null
      if (resting) pointing.move(resting.at, resting.deep)
      else pointing.clear()
    }
    // A click changes the held depth under a resting pointer, so the hover picks again.
    let resting: { at: { x: number; y: number }; deep: boolean } | null = null
    const stopRepick = selectionStore.subscribe((state, prior) => {
      if (resting && state.element !== prior.element) {
        pointing.move(resting.at, resting.deep)
      }
    })
    const track = (event: PointerEvent) => {
      // A held button in Play pans, so no frame reads as enterable until release.
      if (event.buttons !== 0 && modeStore.getState().mode === 'play') {
        hover(null)
        resting = null
        pointing.clear()
        viewport.style.cursor = ''
        return
      }
      // A rail sits 8px past its frame, so that gap keeps the frame marked.
      const hoveredFrame =
        hovered === null
          ? null
          : layer.querySelector(`[data-frame="${CSS.escape(hovered)}"]`)
      if (hoveredFrame && railReach(hoveredFrame, event)) return
      const transform = zoomTransform(viewport)
      const [x, y] = transform.invert(pointer(event, viewport))
      // A section's strip takes a press in Edit, and in Play one enters the frame under it.
      const onStrip =
        modeStore.getState().mode === 'edit' &&
        sectionStripAt(layer, event) !== undefined
      pointAt(event, { x, y }, onStrip)
      const hit = onStrip ? labelUnderStrip : frameAt
      // A label folded into a strip hovers its frame from there.
      hover(
        hit(withDrawn(framesRef.current), { x, y }, transform.k)?.ref ??
          drawnAt(layer, '[data-ribbon-fold]', event)?.dataset.ribbonFold ??
          null,
      )
      // Set here, since the marks' layer takes no pointer and cannot carry a cursor.
      viewport.style.cursor = caretPointOf(event, viewport, layer)
        ? 'text'
        : (cursorAtRef.current?.(event) ??
          (hovered !== null &&
          modeStore.getState().mode === 'play' &&
          enteredStore.getState().ref !== hovered
            ? 'pointer'
            : ''))
    }
    const leave = () => {
      hover(null)
      resting = null
      pointing.clear()
      viewport.style.cursor = ''
    }
    viewport.addEventListener('pointermove', track)
    viewport.addEventListener('pointerleave', leave)

    controlsRef.current = {
      zoomBy,
      zoomTo: (scale) => zoomer.scaleTo(selection, scale),
      // The toolbar's fit counts as the developer's move.
      fit: () => {
        reportHandMove()
        moveToRef.current?.(
          fitView([...framesRef.current, ...reservedBoxes()], sizeOf(viewport)),
        )
      },
      fitTo: (boxes) => {
        reportHandMove()
        moveToRef.current?.(
          fitView(
            boxes.map((box) => ({ box })),
            sizeOf(viewport),
          ),
        )
      },
      panBy: (dx, dy, { hand = true } = {}) => {
        const k = zoomTransform(viewport).k
        travelling = !hand
        try {
          zoomer.translateBy(selection, -dx / k, -dy / k)
        } finally {
          travelling = false
        }
      },
      centerOn: (box, scale) =>
        moveToRef.current?.(
          centerView(box, scale ?? zoomTransform(viewport).k, sizeOf(viewport)),
        ),
      visible: ({ landed = false } = {}) => {
        const { x, y, k } = (landed && heading) || zoomTransform(viewport)
        const { width, height } = sizeOf(viewport)
        return { x: -x / k, y: -y / k, width: width / k, height: height / k }
      },
    }

    return () => {
      viewport.removeEventListener('pointerdown', press, { capture: true })
      viewport.removeEventListener('pointermove', track)
      viewport.removeEventListener('pointerleave', leave)
      stopRepick()
      pointing.clear()
      controlsRef.current = null
      clearTimeout(timer)
      clearTimeout(zoomHold)
      cancelAnimationFrame(animation)
      cancelAnimationFrame(glide)
      moveToRef.current = null
      resize.disconnect()
      stopAwaiting?.()
      selection.on('.zoom', null)
    }
  }, [identity])

  // Apart from the view, so a rename reaches the controller without a new zoom.
  useLayoutEffect(() => {
    const controls = controlsRef.current
    return controls ? attachCanvas(controls, page.ref) : undefined
  }, [identity, page.ref])

  useEffect(() => {
    const stopSelection = followSelection(
      selectionStore,
      page.ref,
      liveStore,
      modeStore,
    )
    const stopPending = followPending(liveStore)
    const stopReports = followReports(
      selectionStore,
      liveStore,
      TAB_ID,
      (report) => writeBoard('/api/selection', report),
    )
    return () => {
      stopReports()
      stopPending()
      stopSelection()
    }
  }, [page.ref])

  // Play lifts the hit layer, so the gestures bind again each time it returns.
  useEffect(() => {
    const viewport = viewportRef.current
    const layer = layerRef.current
    const hit = hitRef.current
    if (!viewport || !layer || !hit) return
    // A rail press scrolls its page and never reaches the hit layer's gestures.
    const railPress = (event: PointerEvent) => {
      if (pressRail(layer, event)) event.stopPropagation()
    }
    viewport.addEventListener('pointerdown', railPress, { capture: true })
    // Cancelling a press in the open text sends no mousedown, so the frame keeps focus.
    let kept = false
    const keepPress = (event: PointerEvent) => {
      const press =
        event.button === 0 ? caretPointOf(event, viewport, layer) : null
      kept = press !== null
      if (!press) return
      event.preventDefault()
      event.stopPropagation()
      void press.edit.caretAt(press.at)
    }
    // Its click and double-click follow. A keyboard click has a detail of 0 and no press of its own.
    const keepFollowing = (event: MouseEvent) => {
      if (!kept || event.detail === 0) return
      event.preventDefault()
      event.stopPropagation()
    }
    viewport.addEventListener('pointerdown', keepPress, { capture: true })
    for (const type of ['mousedown', 'click', 'dblclick'] as const) {
      viewport.addEventListener(type, keepFollowing, { capture: true })
    }
    const { detach, cursorAt, dropPicks } = attachGestures(hit, {
      viewport,
      layer,
      page: page.ref,
      frames: () => framesRef.current,
      sections: () => sectionsRef.current,
      pageFrames: () => pageFramesRef.current,
    })
    cursorAtRef.current = cursorAt
    dropPicksRef.current = dropPicks
    // Cleared, since an inline cursor would beat a newly armed tool's class.
    const stopMode = modeStore.subscribe(() => {
      viewport.style.cursor = ''
    })
    return () => {
      viewport.removeEventListener('pointerdown', railPress, { capture: true })
      viewport.removeEventListener('pointerdown', keepPress, { capture: true })
      for (const type of ['mousedown', 'click', 'dblclick'] as const) {
        viewport.removeEventListener(type, keepFollowing, { capture: true })
      }
      stopMode()
      detach()
      cursorAtRef.current = null
      dropPicksRef.current = null
      viewport.style.cursor = ''
    }
  }, [page.ref, playing])

  useEffect(() => {
    const viewport = viewportRef.current
    if (frames.length === 0 || !viewport || !moveToRef.current) return
    if (!untouchedEmpty.delete(identity)) return
    // No fit, which would slide a Frame tool click's frame from under the pointer.
    const transform = zoomTransform(viewport)
    const size = sizeOf(viewport)
    const [left, top] = transform.invert([0, 0])
    const [right, bottom] = transform.invert([size.width, size.height])
    const inView = frames.every(
      ({ box }) =>
        box.x >= left &&
        box.y >= top &&
        box.x + box.width <= right &&
        box.y + box.height <= bottom,
    )
    if (!inView) moveToRef.current(fitView(frames, size))
  }, [frames, identity])

  // Waits, since a shown frame can arrive a batch ahead of the board holding it.
  useEffect(() => {
    const frame = frames.find((candidate) => candidate.ref === focus)
    const viewport = viewportRef.current
    if (!frame || !viewport || !moveToRef.current) return
    moveToRef.current(fitView([frame], sizeOf(viewport)))
    onFocused?.()
  }, [focus, frames, onFocused])

  const toBoard = useCallback((event: ClientPoint) => {
    const viewport = viewportRef.current
    if (!viewport) return { x: 0, y: 0 }
    const [x, y] = zoomTransform(viewport).invert(pointer(event, viewport))
    return { x, y }
  }, [])
  const drawnFrames = useCallback(() => withDrawn(framesRef.current), [])
  // Hidden frames too, since a drop over one makes no frame and its name is taken.
  const dropFrames = useCallback(() => withDrawn(pageFramesRef.current), [])
  useAssetDrop(hitRef, {
    enabled: !playing,
    container: layer,
    page: page.ref,
    frames: dropFrames,
    toBoard,
  })

  const commitText: WriteText = (changes, at) =>
    writeText(page.ref, at, changes)

  /** Opens an element's text for typing, at the run `at` picks, answering false for one holding more than text. */
  const editText = (key: ElementKey, at?: FramePoint): Promise<boolean> => {
    editing.current?.edit.cancel()
    editing.current = null
    if (!layer) return Promise.resolve(false)
    const edit = editTextInPlace(layer, key, commitText, { at })
    editing.current = { key, edit }
    return edit.opened
  }

  /** Opens a placed Text for typing once its frame shows it, `unused` being what its insert answered. */
  const editPlaced = (key: ElementKey, unused: Unused) => {
    editing.current?.edit.cancel()
    editing.current = null
    if (!layer) return
    const edit = editTextWhenShown(
      layer,
      key,
      commitText,
      selectionStore,
      (leaving, at) => {
        if (leaving) deleteOnLeave(at, unused)
        else void deleteElement(page.ref, at, { unused })
      },
    )
    editing.current = { key, edit }
  }

  /** Opens the text under a press of the Text tool, false where there is none and true once a later click took over. */
  const openTextAt = async (at: BoardPoint): Promise<boolean> => {
    const turn = ++picks.current
    const drawn = withDrawn(frames)
    const key = layer
      ? await pickAtDepth(layer, drawn, at, null, readTree, { deep: true })
      : null
    if (turn !== picks.current) return true
    if (!key) return false
    const opened = await editText(
      key,
      framePoint(drawn, key.frame, at) ?? undefined,
    )
    if (!opened) return false
    selectElement(selectionStore, page.ref, key)
    modeStore.setState({ tool: 'move' })
    return true
  }

  useLayoutEffect(() => {
    openTextRef.current = (key) => {
      selectElement(selectionStore, page.ref, key)
      void editText(key)
    }
  })

  // One level below what the click picks under the pointer, else edits the held text or turns the model.
  const doubleClick = (event: MouseEvent) => {
    const viewport = viewportRef.current
    if (
      noting ||
      hand ||
      framing ||
      sectioning ||
      placing ||
      !viewport ||
      !layer
    )
      return
    // A handle's double-click is the gesture's, as an edge's hugs its axis.
    if (cursorAtRef.current?.(event)) return
    // A section's strip covers what lies under it, so nothing there is stepped into.
    if (sectionStripAt(layer, event) !== undefined) return
    const held = pressedOn.current
    // Its own clicks' picks yield to the step, so they never land after it.
    dropPicksRef.current?.()
    const [x, y] = zoomTransform(viewport).invert(pointer(event, viewport))
    // A step waiting on its frame's tree yields to any click made after it.
    const turn = ++picks.current
    const drawn = withDrawn(frames)
    // One level below what its first click picks, as that click lands at the held depth.
    const stepped = pickAtDepth(layer, drawn, { x, y }, held, readTree).then(
      (clicked) =>
        clicked && pickBelow(layer, drawn, { x, y }, clicked, readTree),
    )
    void stepped.then(async (below) => {
      if (!below || turn !== picks.current) return
      const stays =
        held !== null &&
        below.frame === held.frame &&
        below.index === held.index
      if (!stays) {
        selectElement(selectionStore, page.ref, below)
        return
      }
      const at = framePoint(drawn, below.frame, { x, y }) ?? undefined
      selectElement(selectionStore, page.ref, below)
      const opened =
        (await editText(below, at)) || (await turnInPlace(layer, below))
      if (!opened) selectElement(selectionStore, page.ref, below)
    })
  }

  // Off the label's controls, which click on release and would click twice.
  const onLabel = (event: MouseEvent): boolean => {
    const viewport = viewportRef.current
    if (
      noting ||
      hand ||
      framing ||
      sectioning ||
      placing ||
      !viewport ||
      !layer
    ) {
      return false
    }
    if (drawnAt(layer, '[data-label-control]', event)) return false
    const transform = zoomTransform(viewport)
    const [x, y] = transform.invert(pointer(event, viewport))
    const frame = frameAt(withDrawn(frames), { x, y }, transform.k)
    const chosen = selectionStore.getState()
    return (
      frame !== null &&
      y < frame.box.y &&
      chosen.page === page.ref &&
      chosen.frames.length === 1 &&
      chosen.frames[0] === frame.ref
    )
  }

  const culled = useMemo(
    () => (settled ? mountedRefs(frames, settled.view, settled.size) : null),
    [frames, settled],
  )
  // Keyed on identity, nearest first, so a rename moving every ref keeps each frame live.
  const order = useMemo(
    () =>
      settled && culled
        ? byCenter(
            frames.filter((frame) => culled.has(frame.ref)),
            settled.view,
            settled.size,
          ).map((ref) => identityOf(aliases, ref))
        : null,
    [frames, settled, culled, aliases],
  )
  const { live: liveIdentities, staging } = useStagedLive(order)
  const isLive = liveIdentities !== null && !staging
  // Reset only when a hidden `Activity` destroys the effects, so a reveal reports again.
  const reportedLiveRef = useRef(false)
  useEffect(
    () => () => {
      reportedLiveRef.current = false
    },
    [],
  )
  const reportLive = useEffectEvent(() => onLive?.())
  useEffect(() => {
    if (!isLive || reportedLiveRef.current) return
    reportedLiveRef.current = true
    reportLive()
  }, [isLive])
  // The dwell reads what is on screen each time the cull runs.
  useDwell(
    useMemo(() => (settled ? { frames, ...settled } : null), [frames, settled]),
  )

  return (
    <div
      ref={viewportRef}
      data-canvas
      className={cn(
        'relative size-full touch-none overflow-hidden bg-background',
        (noting || framing || sectioning || placing) &&
          !playing &&
          'cursor-crosshair',
        (spacePan || (hand && !playing)) &&
          'cursor-grab active:cursor-grabbing',
      )}
    >
      {playing ? (
        <PlayShield
          viewport={viewportRef}
          frames={drawnFrames}
          page={page.ref}
          live={culled}
        />
      ) : null}
      <div
        ref={(element) => {
          layerRef.current = element
          setLayer(element)
        }}
        data-layer
        data-staging={staging || undefined}
        className={cn(
          'absolute top-0 left-0 origin-top-left',
          // The pointer passes to the shield under every frame but the entered one.
          playing && 'pointer-events-none',
        )}
      >
        {page.layoutError ? null : (
          <>
            <SectionBoxes
              page={page.ref}
              sections={page.sections}
              frames={frames}
              findings={findings}
            />
            <ReservedBoxes page={page.ref} frames={page.frames} />
            <ElementGhosts frames={frames} container={layer} />
            {frames.map((frame) => {
              const identity = identityOf(aliases, frame.ref)
              const muted = page.sections.some(
                (section) =>
                  section.tone === 'muted' &&
                  section.frames.includes(frame.name),
              )
              const live = liveIdentities?.has(identity) ?? false
              const version = reloads[frame.ref] ?? 0
              return (
                <Fragment key={identity}>
                  <Frame
                    frame={frame}
                    live={live}
                    // A kept reload leaves the iframe, while linked widths still reload.
                    version={version - (kept[frame.ref] ?? 0)}
                    findings={findings?.[frame.ref]}
                    claim={claims?.[frame.ref]}
                    unseen={frame.ref in unseen}
                    muted={muted}
                    sectionRoom={folds.get(frame.ref)?.room}
                  />
                  <LinkedBoxes
                    frame={frame}
                    live={live}
                    version={version}
                    findings={findings?.[frame.ref]}
                  />
                </Fragment>
              )
            })}
            <SelectionOverlay frames={page.frames} />
            <ElementOverlay frames={frames} container={layer} />
            <BindingLinks frames={frames} container={layer} />
            {/* Under the drop line, which a shape placed in the flow lands at. */}
            <ShapeDraft
              viewport={viewportRef}
              toBoard={toBoard}
              container={layer}
              frames={drawnFrames}
              project={page.project}
            />
            <DropLine
              viewport={viewportRef}
              container={layer}
              frames={drawnFrames}
              toBoard={toBoard}
            />
            <DropGhost />
            <DragPictures frames={frames} />
            <ChangeGlow frames={frames} container={layer} />
            <WaitingCards page={page.ref} frames={frames} />
          </>
        )}
      </div>
      {/* Covers every frame in Edit, so a press over one reaches the
          gestures rather than its page. Play draws the shield under the
          frames in its place, which a click enters a frame through. */}
      {playing ? null : (
        <CanvasMenu
          page={page.ref}
          // A right-click hits the frames where they draw, as a press does.
          frames={() => withDrawn(framesRef.current)}
          viewport={viewportRef}
          layer={layerRef}
          trigger={
            <div
              ref={hitRef}
              data-hit-layer
              className="absolute inset-0"
              // A tool click goes no further, since selection gestures bind only under Move.
              onClickCapture={(event) => {
                const viewport = viewportRef.current
                if (
                  !(noting || framing || sectioning || placing) ||
                  !viewport ||
                  !layer
                ) {
                  return
                }
                event.stopPropagation()
                const transform = zoomTransform(viewport)
                const [x, y] = transform.invert(
                  pointer(event.nativeEvent, viewport),
                )
                const kind = placedKind()
                const file = armedStore.getState().file
                if (kind === 'asset' && file) {
                  // A drag lands the file where it started, at the size drawn.
                  const draft = takeDraft()
                  void placeFile(
                    layer,
                    page.ref,
                    withDrawn(frames),
                    draft?.from ?? { x, y },
                    file,
                    { size: draft?.size, corner: draft?.at },
                  )
                  return
                }
                if (kind === 'text') {
                  void openTextAt({ x, y }).then(async (opened) => {
                    if (opened) return
                    const placed = await placeElement(
                      layer,
                      page.ref,
                      withDrawn(frames),
                      { x, y },
                      kind,
                    )
                    if (!placed) return
                    const { centered, step, ...key } = placed
                    editPlaced(key, { centered, step })
                  })
                  return
                }
                if (kind) {
                  // A shape drag reads its gap where it started, at the size drawn.
                  const draft = takeDraft()
                  void placeElement(
                    layer,
                    page.ref,
                    withDrawn(frames),
                    draft?.from ?? { x, y },
                    kind,
                    { size: draft?.size, corner: draft?.at },
                  )
                  return
                }
                if (sectioning) {
                  // A drag too small to use draws the clicked size, as the Frame tool does.
                  const draft = takeDraft()
                  const drawn =
                    draft &&
                    draft.size.width * transform.k >= DRAWN_FRAME_MIN &&
                    draft.size.height * transform.k >= DRAWN_FRAME_MIN
                      ? { ...draft.at, ...draft.size }
                      : null
                  void placeSection(page.ref, drawn ?? { x, y }, { calls })
                  return
                }
                if (framing) {
                  // The floor reads on screen, so a short drag stays a click at any zoom.
                  const draft = takeDraft()
                  const drawn =
                    draft &&
                    draft.size.width * transform.k >= DRAWN_FRAME_MIN &&
                    draft.size.height * transform.k >= DRAWN_FRAME_MIN
                      ? { ...draft.at, ...draft.size }
                      : null
                  const size = sizeOf(viewport)
                  const [left, top] = transform.invert([0, 0])
                  void placeFrame(drawn ?? { x, y }, {
                    page: page.ref,
                    frames: page.frames,
                    visible: {
                      x: left,
                      y: top,
                      width: size.width / transform.k,
                      height: size.height / transform.k,
                    },
                  })
                  return
                }
                // The frame answers what is under the click, which a later click overrules.
                const turn = ++picks.current
                void pickAt(layer, withDrawn(frames), { x, y }).then((pick) => {
                  if (turn !== picks.current) return
                  if (pick) notesUi.setState({ open: { kind: 'new', pick } })
                  else closeNote()
                })
              }}
              onMouseDownCapture={(event) => {
                if (event.detail <= 1) {
                  pressedOn.current = selectionStore.getState().element ?? null
                }
              }}
              // The label strip renames through F2's gates, elsewhere a double-click edits or picks.
              onDoubleClick={(event) => {
                if (onLabel(event.nativeEvent)) {
                  const rename = findAction('frame.rename')
                  const [ref] = selectionStore.getState().frames
                  if (rename && isEnabled(rename) && ref) {
                    startFrameRename(ref, 'canvas')
                  }
                  return
                }
                doubleClick(event.nativeEvent)
              }}
            />
          }
        />
      )}
      <div
        ref={notesLayerRef}
        data-notes-layer
        className="pointer-events-none absolute top-0 left-0 origin-top-left"
      >
        <NotesLayer page={page.ref} frames={frames} container={layer} />
        {playing ? <KeepBar page={page.ref} frames={frames} /> : null}
        {/* Here rather than on the label, since the hit layer covers the frames' layer. */}
        <LabelRename frames={frames} />
        <CreateComponentDialog />
        <SpeakerNotesStrip frames={frames} claims={claims} calls={calls} />
      </div>
      <WaitingDock frames={frames} />
      {page.layoutError ? (
        <LayoutErrorNotice error={page.layoutError} />
      ) : frames.length === 0 ? (
        <EmptyState page={page} calls={calls} />
      ) : null}
    </div>
  )
}

function LayoutErrorNotice({
  error,
}: {
  error: NonNullable<PageRecord['layoutError']>
}) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
      <div
        role="alert"
        className="max-w-md rounded-lg border border-border bg-card p-4 text-body text-card-foreground"
      >
        <p className="text-panel">This page's layout does not read</p>
        <p className="mt-1 break-all text-muted-foreground">{error.path}</p>
        <p className="mt-2">{error.message}</p>
      </div>
    </div>
  )
}

/**
 * A new board's guide on its untouched start page, else the empty page
 * notice, which yields to an agent's reserved boxes so it never sits under
 * them. The guide stays, since it waits on the developer's answers.
 */
function EmptyState({ page, calls }: { page: PageRecord; calls: Structure }) {
  const guides = useShowsGuide(page)
  const reserved = useReservedBoxes(page.ref, page.frames).length > 0
  if (guides) return <GuideCard page={page} calls={calls} />
  return reserved ? null : <EmptyNotice hidden={page.frames} calls={calls} />
}

/**
 * The notice on a page drawing no frame, its body mixing muted text toward the
 * foreground, since the muted token alone reads 4.3:1 on the light canvas.
 */
function EmptyNotice({
  hidden,
  calls,
}: {
  /** The page's frames, every one hidden when there are any. */
  hidden: readonly FrameRecord[]
  calls: Structure
}) {
  const keysOn = useCharacterKeysOn()
  const canWrite = useLive((state) => state.canWrite)
  if (hidden.length > 0) {
    const counted =
      hidden.length === 1
        ? '1 hidden frame stays'
        : `${hidden.length} hidden frames stay`
    const show = `Show ${hidden.length} frame${hidden.length === 1 ? '' : 's'}`
    return (
      <div
        role="status"
        className="pointer-events-none absolute top-1/2 left-1/2 w-105 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-[55%] text-center text-body leading-[1.6] text-[color-mix(in_srgb,var(--muted-foreground)_85%,var(--foreground))]"
      >
        <div
          aria-hidden
          className="mx-auto mb-3.5 h-12 w-16 rounded-lg border-[1.5px] border-dashed border-faint"
        />
        <p className="mb-1 text-sm font-semibold text-foreground">
          Every frame on this page is hidden
        </p>
        <p>{counted} listed under Layers.</p>
        {canWrite ? (
          <button
            type="button"
            onClick={() =>
              void calls
                .flagFrames(
                  hidden.map((frame) => frame.ref),
                  'hidden',
                  false,
                )
                .catch(reportRefusal("Couldn't show the hidden frames"))
            }
            className="pointer-events-auto mt-3.5 h-[30px] rounded-lg bg-muted px-3 font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {show}
          </button>
        ) : null}
      </div>
    )
  }
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-1/2 left-1/2 w-105 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-[55%] text-center text-body leading-[1.6] text-[color-mix(in_srgb,var(--muted-foreground)_85%,var(--foreground))]"
    >
      <div
        aria-hidden
        className="mx-auto mb-3.5 h-12 w-16 rounded-lg border-[1.5px] border-dashed border-faint"
      />
      <p className="mb-1 text-sm font-semibold text-foreground">
        This page has no frames
      </p>
      <p>
        Pick the Frame tool{' '}
        {keysOn ? (
          <>
            <kbd className="rounded-[5px] bg-muted px-1.5 py-0.5 font-mono text-label font-normal text-foreground">
              F
            </kbd>{' '}
          </>
        ) : null}
        and click on the canvas,
        <br />
        or ask your agent to draw one.
      </p>
    </div>
  )
}

/**
 * The view centering a box at scale `k`, or fitting it when it does not fit
 * the viewport at that scale, so following an agent keeps the developer's zoom.
 */
function centerView(box: FrameRecord['box'], k: number, size: Size): View {
  if (
    box.width * k > size.width - 2 * FIT_PADDING ||
    box.height * k > size.height - 2 * FIT_PADDING
  ) {
    return fitView([{ box }], size)
  }
  return {
    x: size.width / 2 - (box.x + box.width / 2) * k,
    y: size.height / 2 - (box.y + box.height / 2) * k,
    k,
  }
}

function sizeOf(element: HTMLElement): Size {
  return { width: element.clientWidth, height: element.clientHeight }
}

/** The view that shows every frame and the linked widths it draws, never zoomed past 100 percent. */
function fitView(
  frames: readonly (Pick<FrameRecord, 'box'> &
    Partial<Pick<FrameRecord, 'widths' | 'device' | 'showDevice'>>)[],
  size: Size,
): View {
  if (frames.length === 0 || size.width === 0 || size.height === 0) {
    return { x: FIT_PADDING, y: FIT_PADDING, k: 1 }
  }
  const boxes = frames.map((frame) => ({
    ...drawnExtent(frame.box, frame.widths ?? [], frame),
    device: frame.device,
  }))
  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  // The floating toolbar sits in the bottom padding, where a foldable's buttons would land.
  const room = boxes.some(
    (box) => showsDeviceBar(box.device) && box.y + box.height === bottom,
  )
    ? FOLD_CHROME_ROOM
    : 0
  const k = Math.min(
    (size.width - 2 * FIT_PADDING) / (right - left),
    (size.height - 2 * FIT_PADDING - room) / (bottom - top),
    1,
  )
  const scale = Math.max(SCALE_EXTENT[0], k)
  return {
    x: (size.width - (right - left) * scale) / 2 - left * scale,
    y: (size.height - room - (bottom - top) * scale) / 2 - top * scale,
    k: scale,
  }
}
