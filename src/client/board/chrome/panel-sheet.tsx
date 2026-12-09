import { X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react'

import { cn } from '@/client/lib/cn'

import { modeStore, type PanelSide } from '../mode'
import { focusWithoutTooltip } from './quiet-focus'
import { PANEL_NAMES, sheetOpener } from './sheet-opener'

function closeSheet(): void {
  modeStore.setState({ sheet: null })
}

function takesText(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select'))
  )
}

interface PanelSheetProps {
  side: PanelSide
  /** The panel itself, drawn at the sheet's full height. */
  children: ReactNode
}

/**
 * One panel over the canvas in a narrow window, with a strip left beside it
 * that closes it. The screen makes the canvas inert beneath, so focus stays
 * here without a dialog role, which would switch off the board's keys.
 */
export function PanelSheet({ side, children }: PanelSheetProps) {
  const sheet = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    // Find's field may hold focus already, its own effect having run first.
    if (!sheet.current?.contains(document.activeElement)) close.current?.focus()
    return () => {
      const { activeElement } = document
      if (activeElement && activeElement !== document.body) return
      const opener = sheetOpener(side)
      if (opener) focusWithoutTooltip(opener)
    }
  }, [side])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    // A menu's press bubbles here through React, and closes that menu alone.
    if (!event.currentTarget.contains(event.target as Node)) return
    if (takesText(event.target)) return
    // Or the board's own Escape would clear the selection under the sheet.
    event.stopPropagation()
    closeSheet()
  }

  return (
    <div
      ref={sheet}
      // Focusable, so a press on bare panel keeps Escape here.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={cn(
        'fixed inset-0 z-20 flex outline-none',
        side === 'right' && 'flex-row-reverse',
      )}
    >
      <div
        aria-hidden
        onClick={closeSheet}
        className="absolute inset-0 bg-black/20 dark:bg-black/45"
      />
      <div
        data-panel-sheet={side}
        className={cn(
          'relative order-1 h-full w-[min(20rem,calc(100%-3.75rem))] shrink-0 border-border shadow-[0_24px_64px_rgba(0,0,0,0.35)]',
          side === 'left' ? 'border-r' : 'border-l',
        )}
      >
        {children}
      </div>
      <button
        ref={close}
        type="button"
        aria-label={`Close ${PANEL_NAMES[side].toLowerCase()}`}
        onClick={closeSheet}
        className="relative order-2 m-2 grid size-11 shrink-0 place-items-center rounded-lg border border-border bg-card text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  )
}
