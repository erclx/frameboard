import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'
import { cn } from '@/client/lib/cn'
import type { StyleValue } from '@/shared/records/elements'
import type { TokenRow } from '@/shared/records/tokens'
import type { Theme } from '@/shared/theme'

import { ChromeMenuContent, MENU_ROW } from '../../chrome/menu'
import { ColorSection } from './fill'
import {
  chipName,
  COLOR_ROW,
  SWATCH_RING,
  TOKEN_CHIP,
  tokenValue,
} from './values'
import type { WriteElement } from './write'

interface ShadowSectionProps {
  boxShadow: StyleValue | null
  /** True where the selected elements' shadows differ, which reads `Mixed`. */
  mixed?: boolean
  /** Set beside the title, as the count of members holding it. */
  note?: ReactNode
  /** The project's `--shadow*` tokens. */
  shadows: readonly TokenRow[]
  theme: Theme
  disabled: boolean
  write: WriteElement
}

/**
 * The shadow the `+` writes where the project names no `--shadow*` token: a
 * soft drop reading on a light and a dark frame alike.
 */
const TOKENLESS_SHADOW = '0 1px 3px rgb(0 0 0 / 0.2)'

/**
 * Shadow. While none is set it shows the header and a `+` alone, which writes
 * the first `--shadow*` token, else a raw soft shadow. None writes
 * `box-shadow: none`, which also covers a rule's shadow.
 */
export function ShadowSection({
  boxShadow,
  mixed = false,
  note,
  shadows,
  theme,
  disabled,
  write,
}: ShadowSectionProps) {
  const none = !boxShadow || boxShadow.value.trim().toLowerCase() === 'none'
  const shown = none
    ? null
    : boxShadow.token
      ? tokenValue(shadows, boxShadow.token, theme)
      : boxShadow.value
  const set = (value: string) =>
    void write({ kind: 'style', property: 'box-shadow', value })
  const first = shadows[0]?.name
  return (
    <ColorSection
      title="Shadow"
      note={note}
      add={{
        label: 'Add shadow',
        disabled: disabled || mixed || !none,
        onAdd: () =>
          set(first === undefined ? TOKENLESS_SHADOW : `var(${first})`),
      }}
    >
      {none && !mixed ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Shadow"
            disabled={disabled}
            className={`${COLOR_ROW} w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50`}
          >
            <ShadowSwatch shadow={mixed ? null : shown} />
            {mixed ? (
              <span className="flex-1 text-muted-foreground italic">Mixed</span>
            ) : boxShadow?.token ? (
              <span className={TOKEN_CHIP}>{chipName(boxShadow.token)}</span>
            ) : (
              <span className="flex-1 truncate">{boxShadow?.value}</span>
            )}
            <ChevronDown
              aria-hidden
              className="ml-auto size-2.5 shrink-0 text-muted-foreground"
            />
          </DropdownMenuTrigger>
          <ChromeMenuContent
            align="start"
            sideOffset={6}
            className="w-(--anchor-width)"
          >
            {shadows.map((row) => (
              <DropdownMenuItem
                key={row.name}
                className={MENU_ROW}
                onClick={() => set(`var(${row.name})`)}
              >
                <ShadowSwatch shadow={row[theme]} />
                {chipName(row.name)}
              </DropdownMenuItem>
            ))}
            {shadows.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem className={MENU_ROW} onClick={() => set('none')}>
              None
            </DropdownMenuItem>
          </ChromeMenuContent>
        </DropdownMenu>
      )}
    </ColorSection>
  )
}

function ShadowSwatch({ shadow }: { shadow: string | null }) {
  return (
    <span
      aria-hidden
      className={cn('size-3.5 shrink-0 rounded-[3px] bg-sidebar', SWATCH_RING)}
      style={shadow ? { boxShadow: shadow } : undefined}
    />
  )
}
