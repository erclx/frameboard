import {
  AlignHorizontalDistributeCenter,
  AlignHorizontalSpaceBetween,
  ArrowDown,
  ArrowRight,
  CornerDownLeft,
  Group,
  LayoutGrid,
  Plus,
  Scan,
  Square,
} from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'

import { isEnabled, useActions } from '@/client/actions/registry'
import { MetaParts } from '@/client/board/meta-parts'
import { cn } from '@/client/lib/cn'
import type { Flow, LiveLayout } from '@/shared/frame-bridge/live-element'
import type { ElementFlow } from '@/shared/records/elements'

import { ActionTooltip } from '../../chrome/action-tooltip'
import { WRAP_ACTION } from '../../element/actions'
import { NumberField } from '../number-field'
import { LAYOUT_CAPTION, LAYOUT_GRID, TrailingButton } from './layout-grid'
import { SizeRow } from './size'
import { type Segment, Segmented } from './type-details'
import type { PreviewStyle, WriteElement } from './write'

const WHOLE: Intl.NumberFormatOptions = { maximumFractionDigits: 0 }

const FLOWS = [
  {
    value: 'block',
    label: 'Block',
    icon: Square,
    tip: 'Block: plain HTML flow',
  },
  { value: 'vertical', label: 'Vertical', icon: ArrowDown },
  { value: 'horizontal', label: 'Horizontal', icon: ArrowRight },
  { value: 'grid', label: 'Grid', icon: LayoutGrid },
] as const satisfies readonly (Segment & { value: Flow })[]

const GAP_MODES = [
  {
    value: 'fixed',
    label: 'Gap between: space items by the Gap value',
    icon: AlignHorizontalDistributeCenter,
  },
  {
    value: 'auto',
    label: 'Auto gap: spread items with space between',
    icon: AlignHorizontalSpaceBetween,
  },
] as const

type Place = 'start' | 'center' | 'end'

const PLACES: readonly Place[] = ['start', 'center', 'end']

const PLACE_VALUE: Record<Place, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
}

/** A computed `justify-content` or `align-items` as the cell it lights, start for a value no cell names. */
function placeOf(value: string): Place {
  if (value === 'center') return 'center'
  if (['flex-end', 'end', 'right', 'last baseline'].includes(value))
    return 'end'
  return 'start'
}

type Declarations = { property: string; value: string }[]

/**
 * The declarations a flow pick writes on the element alone, each only where
 * the computed value differs. Vertical drops the wrap, which only a row
 * toggles, and Grid writes `display` alone, never tracks.
 */
function flowDeclarations(layout: LiveLayout, to: Flow): Declarations {
  const declarations: Declarations = []
  const set = (property: string, value: string, current: string) => {
    if (value !== current) declarations.push({ property, value })
  }
  const display =
    to === 'block'
      ? layout.inline
        ? 'inline-block'
        : 'block'
      : to === 'grid'
        ? layout.inline
          ? 'inline-grid'
          : 'grid'
        : layout.inline
          ? 'inline-flex'
          : 'flex'
  const was = flowDisplay(layout)
  set('display', display, was)
  if (to === 'block' && isFlex(layout.flow)) {
    // Inert on a block, so they would only come back on the next flow pick.
    for (const property of FLEX_ONLY) declarations.push({ property, value: '' })
  }
  if (isFlex(to)) {
    set(
      'flex-direction',
      to === 'vertical' ? 'column' : 'row',
      layout.direction,
    )
  }
  if (to === 'vertical') set('flex-wrap', 'nowrap', layout.wrap)
  return declarations
}

/** The declarations a flex flow sets that Block drops. */
const FLEX_ONLY = [
  'flex-direction',
  'flex-wrap',
  'gap',
  'justify-content',
  'align-items',
] as const

function isFlex(flow: Flow): boolean {
  return flow === 'vertical' || flow === 'horizontal'
}

function flowDisplay({ flow, inline }: LiveLayout): string {
  if (flow === 'grid') return inline ? 'inline-grid' : 'grid'
  if (flow === 'block') return inline ? 'inline-block' : 'block'
  return inline ? 'inline-flex' : 'flex'
}

/** Why Use auto layout stands disabled on a selection it cannot wrap. */
export const WRAP_SIBLINGS_ONLY =
  'Use auto layout wraps elements that share one parent'

/**
 * The Use auto layout button, which stays focusable while disabled so its
 * tooltip's reason reaches a keyboard too.
 */
export function WrapButton({ disabled }: { disabled: boolean }) {
  const [action] = useActions([WRAP_ACTION])
  if (!action) return null
  const enabled = !disabled && isEnabled(action)
  return (
    <ActionTooltip
      label={enabled || disabled ? action.label : WRAP_SIBLINGS_ONLY}
      keys={enabled ? action.keys : undefined}
    >
      <button
        type="button"
        aria-label={action.label}
        aria-disabled={!enabled}
        onClick={() => {
          if (enabled) action.run()
        }}
        className="grid size-5 place-items-center rounded-[5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-disabled:opacity-50 aria-disabled:hover:text-muted-foreground"
      >
        <Group aria-hidden className="size-[13px]" />
      </button>
    </ActionTooltip>
  )
}

interface LayoutSectionProps {
  layout: LiveLayout
  /** The static read, absent until the styles answer or from an older server. */
  flow: ElementFlow | undefined
  /** Whether it holds text alone, which takes size and padding but no flow. */
  textOnly: boolean
  disabled: boolean
  write: WriteElement
  preview?: PreviewStyle
  /**
   * Writes Block on a flex container with its in-flow children placed where
   * they render, in place of `write`, so a pick off flex moves nothing.
   */
  flowOff?: (declarations: Declarations) => void
}

/**
 * The Layout section. Every control writes the element's own `style`, so a
 * shared rule's flow is overridden here alone, as the caption's match count
 * says, and a grid keeps its tracks.
 */
export function LayoutSection({
  layout,
  flow,
  textOnly,
  disabled,
  write,
  preview,
  flowOff,
}: LayoutSectionProps) {
  const rule = flow?.rule ?? null
  const flex = isFlex(layout.flow)
  const row = layout.flow === 'horizontal'
  // A file can wrap a column, which the toggle turns off and never on.
  const wraps = flex && layout.wrap !== 'nowrap'
  const pick = (to: Flow) => {
    const declarations = flowDeclarations(layout, to)
    if (declarations.length === 0) return
    if (to === 'block' && flex && flowOff) flowOff(declarations)
    else void write({ kind: 'styles', declarations })
  }
  return (
    <section
      aria-labelledby="inspector-layout"
      className="border-b border-sidebar-border px-3 pt-2.5 pb-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="inspector-layout" className="text-xs font-semibold">
          Layout
        </h2>
        {rule && rule.count > 1 ? (
          <ActionTooltip label="The flow comes from a rule these elements share. An edit writes this element alone.">
            <span
              tabIndex={0}
              className="min-w-0 truncate text-caption text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <MetaParts
                parts={[
                  <code key="rule" className="font-sans text-foreground">
                    {rule.selector}
                  </code>,
                  `shared by ${rule.count} elements`,
                ]}
              />
            </span>
          </ActionTooltip>
        ) : null}
        {!textOnly && layout.flow === 'block' ? (
          <ActionTooltip label="Add flow">
            <button
              type="button"
              aria-label="Add flow"
              disabled={disabled}
              onClick={() => pick('vertical')}
              className="grid size-5 place-items-center rounded-[5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <Plus aria-hidden className="size-[13px]" />
            </button>
          </ActionTooltip>
        ) : null}
      </div>
      {textOnly ? null : (
        <>
          <p id="inspector-flow" className={cn(LAYOUT_CAPTION, 'mt-0')}>
            Flow
          </p>
          <div className={LAYOUT_GRID}>
            <div className="col-span-2">
              <Segmented
                labelledBy="inspector-flow"
                options={FLOWS}
                current={layout.flow}
                disabled={disabled}
                fill
                onPick={(value) => pick(value as Flow)}
              />
            </div>
            <TrailingButton
              label="Wrap"
              icon={CornerDownLeft}
              pressed={wraps}
              locked={row || wraps ? null : 'only a horizontal flow wraps'}
              disabled={disabled}
              onPress={() =>
                void write({
                  kind: 'styles',
                  declarations: [
                    { property: 'flex-wrap', value: wraps ? 'nowrap' : 'wrap' },
                  ],
                })
              }
            />
          </div>
        </>
      )}
      <SizeRow
        layout={layout}
        size={flow?.size ?? null}
        disabled={disabled}
        write={write}
        preview={preview}
      />
      {flex || layout.flow === 'grid' ? (
        <GapRow
          layout={layout}
          flex={flex}
          disabled={disabled}
          write={write}
          preview={preview}
        />
      ) : null}
      <PaddingRow
        padding={layout.padding}
        disabled={disabled}
        write={write}
        preview={preview}
      />
    </section>
  )
}

interface GapRowProps {
  layout: LiveLayout
  /** False for a grid, which takes a gap and no alignment or Auto gap. */
  flex: boolean
  disabled: boolean
  write: WriteElement
  preview?: PreviewStyle
}

/** Alignment as a 3×3 grid beside the gap and Auto gap for a flex container, and the gap alone for a grid. */
function GapRow({ layout, flex, disabled, write, preview }: GapRowProps) {
  const vertical = layout.flow === 'vertical'
  const auto = layout.justify === 'space-between'
  const gap = vertical ? layout.rowGap : layout.columnGap
  const gapField = (
    <NumberField
      label="Gap"
      prefix={<GapIcon />}
      inset="pl-[28px]"
      value={gap}
      min={0}
      format={WHOLE}
      disabled={disabled}
      onPreview={(change) =>
        preview?.('gap', change ? `${change(gap)}px` : null)
      }
      onCommit={(change) =>
        write({ kind: 'style', property: 'gap', value: `${change(gap)}px` })
      }
    />
  )
  if (!flex) {
    return (
      <>
        <p className={LAYOUT_CAPTION}>Gap</p>
        <div className={LAYOUT_GRID}>{gapField}</div>
      </>
    )
  }
  const main = placeOf(layout.justify)
  const cross = placeOf(layout.alignItems)
  return (
    <div className={cn(LAYOUT_GRID, 'items-start gap-y-0')}>
      <p className={LAYOUT_CAPTION}>Alignment</p>
      <p id="inspector-gap" className={cn(LAYOUT_CAPTION, 'col-span-2')}>
        Gap
      </p>
      <AlignmentGrid
        vertical={vertical}
        main={auto ? null : main}
        cross={cross}
        disabled={disabled}
        onPick={(mainAt, crossAt) =>
          void write({
            kind: 'styles',
            declarations: [
              { property: 'justify-content', value: PLACE_VALUE[mainAt] },
              { property: 'align-items', value: PLACE_VALUE[crossAt] },
            ],
          })
        }
      />
      <div className="flex flex-col gap-1.5">
        {gapField}
        <Segmented
          labelledBy="inspector-gap"
          options={GAP_MODES}
          current={auto ? 'auto' : 'fixed'}
          disabled={disabled}
          onPick={(value) =>
            void write({
              kind: 'style',
              property: 'justify-content',
              // Off drops the element's own value, or names the start over a rule's.
              value:
                value === 'auto'
                  ? 'space-between'
                  : layout.ownJustify
                    ? ''
                    : 'flex-start',
            })
          }
        />
      </div>
    </div>
  )
}

interface AlignmentGridProps {
  vertical: boolean
  /** The main axis's place, null under Auto gap, where every row lights its cross place. */
  main: Place | null
  cross: Place
  disabled: boolean
  onPick: (main: Place, cross: Place) => void
}

/** Arrow keys move focus across the 3×3 cells, stopping at each edge, without writing. */
const GRID_STEPS: Record<string, (at: number) => number> = {
  ArrowRight: (at) => (at % 3 === 2 ? at : at + 1),
  ArrowLeft: (at) => (at % 3 === 0 ? at : at - 1),
  ArrowDown: (at) => (at >= 6 ? at : at + 3),
  ArrowUp: (at) => (at < 3 ? at : at - 3),
}

const NAMES: Record<Place, [string, string]> = {
  start: ['top', 'left'],
  center: ['center', 'center'],
  end: ['bottom', 'right'],
}

/** Nine cells, each writing the main and cross place it stands for in one edit. */
function AlignmentGrid({
  vertical,
  main,
  cross,
  disabled,
  onPick,
}: AlignmentGridProps) {
  const cells = useRef<(HTMLButtonElement | null)[]>([])
  const litAt = (row: number, column: number) => {
    const mainAt = PLACES[vertical ? row : column]
    const crossAt = PLACES[vertical ? column : row]
    return crossAt === cross && (main === null || mainAt === main)
  }
  // The focused cell while focus is inside the grid, null once it leaves.
  const [focused, setFocused] = useState<number | null>(null)
  const lit = Array.from({ length: 9 }, (_, at) =>
    litAt(Math.floor(at / 3), at % 3),
  ).indexOf(true)
  // One tab stop, so Tab leaves the grid in one press from any cell.
  const stop = focused ?? (lit === -1 ? 0 : lit)
  const onKeyDown = (event: KeyboardEvent, at: number) => {
    const step = GRID_STEPS[event.key]
    if (!step) return
    event.preventDefault()
    cells.current[step(at)]?.focus()
  }
  return (
    <div
      role="group"
      aria-label="Alignment"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocused(null)
        }
      }}
      className="grid h-[72px] grid-cols-3 grid-rows-3 rounded-md bg-input p-1"
    >
      {PLACES.flatMap((row, rowAt) =>
        PLACES.map((column, columnAt) => {
          // A row runs its main axis across the columns, a column down the rows.
          const mainAt = vertical ? row : column
          const crossAt = vertical ? column : row
          const at = rowAt * 3 + columnAt
          const lit = litAt(rowAt, columnAt)
          const label = `Align ${NAMES[row][0]} ${NAMES[column][1]}`
          return (
            <button
              key={`${row}-${column}`}
              ref={(cell) => {
                cells.current[at] = cell
              }}
              type="button"
              aria-label={label}
              aria-pressed={lit}
              tabIndex={at === stop ? 0 : -1}
              disabled={disabled}
              onFocus={() => setFocused(at)}
              onKeyDown={(event) => onKeyDown(event, at)}
              onClick={() => onPick(mainAt, crossAt)}
              className="group/cell grid place-items-center rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <span
                aria-hidden
                className={cn(
                  'rounded-full',
                  lit
                    ? 'h-0.5 w-2.5 bg-primary'
                    : 'size-[3px] bg-muted-foreground/50 group-hover/cell:bg-foreground',
                )}
              />
            </button>
          )
        }),
      )}
    </div>
  )
}

interface PaddingRowProps {
  padding: LiveLayout['padding']
  disabled: boolean
  write: WriteElement
  preview?: PreviewStyle
}

type Side = 'top' | 'right' | 'bottom' | 'left'

/**
 * Horizontal and vertical padding, each writing its two sides as one edit,
 * with a toggle opening a field per side. A pair whose sides differ reads
 * `Mixed`, and a step moves each side by the step from its own.
 */
function PaddingRow({ padding, disabled, write, preview }: PaddingRowProps) {
  const [sides, setSides] = useState(
    padding.left !== padding.right || padding.top !== padding.bottom,
  )
  const field = (label: string, icon: ReactNode, at: readonly Side[]) => {
    const values = at.map((side) => padding[side])
    const [first = 0] = values
    const same = values.every((value) => value === first)
    return (
      <NumberField
        key={label}
        label={label}
        prefix={icon}
        inset="pl-[28px]"
        value={same ? first : null}
        min={0}
        format={WHOLE}
        disabled={disabled}
        onPreview={(change) => {
          for (const side of at) {
            preview?.(
              `padding-${side}`,
              change ? `${Math.max(0, change(padding[side]))}px` : null,
            )
          }
        }}
        onCommit={(change) =>
          write({
            kind: 'styles',
            declarations: at.map((side) => ({
              property: `padding-${side}`,
              value: `${Math.max(0, change(padding[side]))}px`,
            })),
          })
        }
      />
    )
  }
  const toggle = (
    <TrailingButton
      label="Padding per side"
      icon={Scan}
      pressed={sides}
      disabled={disabled}
      onPress={() => setSides(!sides)}
    />
  )
  return (
    <>
      <p className={LAYOUT_CAPTION}>Padding</p>
      <div className={LAYOUT_GRID}>
        {sides ? (
          <>
            {field('Left padding', <SideIcon side="left" />, ['left'])}
            {field('Top padding', <SideIcon side="top" />, ['top'])}
            {toggle}
            {field('Right padding', <SideIcon side="right" />, ['right'])}
            {field('Bottom padding', <SideIcon side="bottom" />, ['bottom'])}
          </>
        ) : (
          <>
            {field('Horizontal padding', <PadIcon vertical={false} />, [
              'left',
              'right',
            ])}
            {field('Vertical padding', <PadIcon vertical />, ['top', 'bottom'])}
            {toggle}
          </>
        )}
      </div>
    </>
  )
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-3"
    >
      {children}
    </svg>
  )
}

function GapIcon() {
  return (
    <Icon>
      <path d="M4 5v14M20 5v14M10 9v6M14 9v6" />
    </Icon>
  )
}

function PadIcon({ vertical }: { vertical: boolean }) {
  return vertical ? (
    <Icon>
      <path d="M5 4h14M5 20h14" />
      <rect x="9" y="8" width="6" height="8" rx="1" />
    </Icon>
  ) : (
    <Icon>
      <path d="M4 5v14M20 5v14" />
      <rect x="8" y="9" width="8" height="6" rx="1" />
    </Icon>
  )
}

const SIDE_PATH: Record<Side, string> = {
  top: 'M5 4h14',
  right: 'M20 5v14',
  bottom: 'M5 20h14',
  left: 'M4 5v14',
}

function SideIcon({ side }: { side: Side }) {
  return (
    <Icon>
      <path d={SIDE_PATH[side]} />
      <rect x="8" y="8" width="8" height="8" rx="1" opacity={0.5} />
    </Icon>
  )
}
