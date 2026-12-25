import { type ReactElement, type ReactNode, useRef } from 'react'

import { liveKey, useCharacterKeysOn } from '@/client/actions/character-keys'
import { keyParts } from '@/client/actions/keys'
import { type Action, isEnabled } from '@/client/actions/registry'
import {
  ContextMenuItem,
  ContextMenuLabel,
} from '@/client/components/ui/context-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/client/components/ui/tooltip'
import { cn } from '@/client/lib/cn'

interface MenuRowProps {
  /** Undefined until its row registers it, which shows the item disabled. */
  action: Action | undefined
  /** The row's text, the action's label when absent. */
  children?: ReactNode
  /**
   * The binding whose chips the row shows, the action's first key when
   * absent. A menu-only action shows the key of the action it stands in for,
   * as Paste here shows Paste's.
   */
  binding?: string
  /** Chips drawn as given, for a key no binding names the way the menu draws it, as Delete's ⌫. */
  chips?: readonly string[]
  /** The key a screen reader announces for `chips`. */
  keyName?: string
  variant?: 'default' | 'destructive'
}

/**
 * One context menu row running an action, greyed while the action is
 * disabled, saying why on hover where the action gives a reason, with its key
 * drawn as one chip per part.
 */
export function MenuRow({
  action,
  children,
  binding,
  chips,
  keyName,
  variant,
}: MenuRowProps) {
  const key = liveKey(
    binding === undefined ? action?.keys : [binding],
    useCharacterKeysOn(),
  )
  const parts = chips ?? (key ? keyParts(key) : [])
  const disabled = !action || !isEnabled(action)
  const reason = disabled ? (action?.disabledReason?.() ?? null) : null
  const row = (
    <ContextMenuItem
      variant={variant}
      disabled={disabled}
      aria-keyshortcuts={keyName}
      aria-description={reason ?? undefined}
      // A greyed row takes no pointer, which its reason needs to show on hover.
      className={cn(reason && 'data-disabled:pointer-events-auto')}
      onClick={() => action?.run()}
    >
      {children ?? action?.label}
      {parts.length > 0 ? (
        <span aria-hidden className="ml-auto flex gap-[3px]">
          {parts.map((part, index) => (
            <kbd
              // oxlint-disable-next-line react/no-array-index-key -- a binding's parts are fixed in order
              key={index}
              className="grid h-5 min-w-5 place-items-center rounded-[5px] bg-muted px-[5px] font-sans text-[11px] font-normal text-muted-foreground"
            >
              {part}
            </kbd>
          ))}
        </span>
      ) : null}
    </ContextMenuItem>
  )
  return reason === null ? row : <Reason text={reason}>{row}</Reason>
}

/**
 * Why a greyed row is greyed, shown on hover or on the keys' focus. A menu
 * focuses the row under the pointer and takes that focus itself as the pointer
 * leaves, so both are ignored and the text stays under a pointer moving onto it.
 */
function Reason({ text, children }: { text: string; children: ReactElement }) {
  const hovered = useRef(false)
  const byPointer = useRef(false)
  return (
    <Tooltip
      onOpenChange={(open, { reason, event, cancel }) => {
        const byFocus = reason === 'trigger-focus'
        if (open) {
          if (byFocus && hovered.current) cancel()
          else byPointer.current = !byFocus
        } else if (byFocus && byPointer.current && leftForMenu(event)) cancel()
      }}
    >
      <TooltipTrigger
        render={children}
        onPointerEnter={() => {
          hovered.current = true
        }}
        onPointerLeave={() => {
          hovered.current = false
        }}
      />
      <TooltipContent side="right" sideOffset={6}>
        {text}
      </TooltipContent>
    </Tooltip>
  )
}

function leftForMenu(event: Event): boolean {
  const to = event instanceof FocusEvent ? event.relatedTarget : null
  return !(to instanceof Element && to.matches('[role^="menuitem"]'))
}

/** The destructive row closing a menu, Delete unless `children` words it, its key drawn as the ⌫ chip. */
export function DeleteRow({
  action,
  children = 'Delete',
}: Pick<MenuRowProps, 'action' | 'children'>) {
  return (
    <MenuRow
      action={action}
      chips={['⌫']}
      keyName="Delete"
      variant="destructive"
    >
      {children}
    </MenuRow>
  )
}

/** The muted label naming what a menu opened on, as Page or Empty canvas. */
export function MenuTitle({ children }: { children: string }) {
  return <ContextMenuLabel>{children}</ContextMenuLabel>
}
