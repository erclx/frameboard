import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { XIcon } from 'lucide-react'
import * as React from 'react'

import { Button } from '@/client/components/ui/button'
import { cn } from '@/client/lib/cn'

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 isolate z-50 bg-black/20 duration-100 motion-reduce:animate-none! dark:bg-black/45 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
        className,
      )}
      {...props}
    />
  )
}

/**
 * Where a dialog rests: `top` for one whose height changes while open, such
 * as the palette, and `center` for a fixed-size one, per `canon/DESIGN.md`.
 */
type DialogAnchor = 'center' | 'top'

const ANCHOR: Record<DialogAnchor, string> = {
  // The top is pinned once open, so a line appearing grows the dialog down rather than moving it.
  center:
    'top-[var(--dialog-top,50%)] max-h-[calc(100dvh-var(--dialog-top,1rem)-1rem)] -translate-y-[var(--dialog-shift,50%)]',
  top: 'top-[clamp(48px,15vh,160px)] max-h-[calc(100dvh-clamp(48px,15vh,160px)-1rem)] translate-y-0',
}

/**
 * The share of the free space above a centered dialog. Under half, since a box
 * at the exact center reads low, which makes this its optical center.
 */
const FREE_SPACE_ABOVE = 0.45

/** Pins a centered dialog's top where it opened, and again on a window resize. */
function pinCenter(node: HTMLElement): () => void {
  const place = () => {
    node.style.removeProperty('--dialog-top')
    node.style.removeProperty('--dialog-shift')
    const free = window.innerHeight - node.offsetHeight
    const top = Math.max(16, free * FREE_SPACE_ABOVE)
    node.style.setProperty('--dialog-top', `${top}px`)
    node.style.setProperty('--dialog-shift', '0px')
  }
  place()
  window.addEventListener('resize', place)
  return () => window.removeEventListener('resize', place)
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  anchor = 'center',
  ref,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  anchor?: DialogAnchor
  ref?: React.Ref<HTMLDivElement>
}) {
  // Stable across renders, so React attaches it once rather than on every render.
  const attach = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
      const unpin = node && anchor === 'center' ? pinCenter(node) : undefined
      return () => {
        unpin?.()
        if (typeof ref === 'function') ref(null)
        else if (ref) ref.current = null
      }
    },
    [ref, anchor],
  )
  return (
    <DialogPortal>
      <DialogOverlay />
      {/* The transition leaves `top` out, so a pinned dialog opens in place rather than sliding there. */}
      <DialogPrimitive.Popup
        ref={attach}
        data-slot="dialog-content"
        className={cn(
          'fixed left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 gap-4 overflow-y-auto rounded-xl border border-border bg-popover p-4 text-[12px] text-popover-foreground shadow-[0_24px_64px_rgba(0,0,0,0.35)] transition-[opacity,transform] duration-100 outline-none motion-reduce:animate-none! sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          ANCHOR[anchor],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className="absolute top-2 right-2"
                size="icon-sm"
              />
            }
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // The offset matches -mb-4, since a sticky edge stops at the popup's padding.
        'sticky -bottom-4 -mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-[color-mix(in_srgb,var(--muted)_50%,var(--popover))] p-4 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        'sticky top-0 z-10 bg-popover font-heading text-base leading-none font-medium',
        className,
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        'text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
