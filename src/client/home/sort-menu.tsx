import { ArrowUpDown, ChevronDown } from 'lucide-react'

import { useActions } from '@/client/actions/registry'
import { ChromeMenuContent } from '@/client/board/chrome/menu'
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/client/components/ui/dropdown-menu'

import { type HomeOrder, type HomeSort, NATURAL } from './sort'

const IDS = ['home.sortEdited', 'home.sortCreated', 'home.sortName'] as const

const REVERSE = ['home.sortReverse'] as const

/** Each key's action and label, in the order the menu lists them. */
const SORTS: readonly {
  by: HomeSort
  id: (typeof IDS)[number]
  label: string
}[] = [
  { by: 'edited', id: 'home.sortEdited', label: 'Last edited' },
  { by: 'created', id: 'home.sortCreated', label: 'Created' },
  { by: 'name', id: 'home.sortName', label: 'Name' },
]

/** Each direction named after the key it runs, the natural one first. */
const DIRECTIONS = {
  dates: ['Newest first', 'Oldest first'],
  name: ['A to Z', 'Z to A'],
} as const

const ITEM = 'h-7 px-2 py-0 text-xs'

/**
 * Home's sort button per `canon/design/menus/home-sort`, choosing through the
 * `home.sort*` actions so the palette picks the same order.
 */
export function SortMenu() {
  const sorts = useActions(IDS)
  const [reverse] = useActions(REVERSE)
  const current = SORTS.find((_, index) => sorts[index]?.checked?.())
  const by = current?.by ?? 'edited'
  const reversed = reverse?.checked?.() ?? false
  return (
    <SortControl
      order={{ by, direction: flip(NATURAL[by], reversed) }}
      onPick={(next) =>
        sorts[SORTS.findIndex((sort) => sort.by === next)]?.run()
      }
      onReverse={reverse ? () => reverse.run() : undefined}
    />
  )
}

interface SortControlProps {
  order: HomeOrder
  onPick: (by: HomeSort) => void
  /** Flips the direction, and leaves the direction rows off when absent. */
  onReverse: (() => void) | undefined
}

/** The sort button and its menu, for home's order or a folder's own. */
export function SortControl({ order, onPick, onReverse }: SortControlProps) {
  const label = SORTS.find((sort) => sort.by === order.by)?.label
  const reversed = order.direction !== NATURAL[order.by]
  const [natural, flipped] =
    order.by === 'name' ? DIRECTIONS.name : DIRECTIONS.dates
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-7 items-center gap-1.5 rounded-lg pr-2 pl-2.5 font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted">
        <ArrowUpDown aria-hidden className="size-3.5 text-muted-foreground" />
        Sort: {label}
        <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
      </DropdownMenuTrigger>
      <ChromeMenuContent align="end" className="w-45">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-[11px] font-semibold text-muted-foreground">
            Sort by
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={order.by}>
            {SORTS.map((sort) => (
              <DropdownMenuRadioItem
                key={sort.by}
                value={sort.by}
                closeOnClick
                onClick={() => onPick(sort.by)}
                className={ITEM}
              >
                {sort.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {onReverse ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={reversed ? flipped : natural}>
              {[natural, flipped].map((direction) => (
                <DropdownMenuRadioItem
                  key={direction}
                  value={direction}
                  closeOnClick
                  // Picking the direction already shown leaves it.
                  onClick={() => {
                    if ((direction === flipped) !== reversed) onReverse()
                  }}
                  className={ITEM}
                >
                  {direction}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </ChromeMenuContent>
    </DropdownMenu>
  )
}

function flip(direction: HomeOrder['direction'], reversed: boolean) {
  if (!reversed) return direction
  return direction === 'asc' ? 'desc' : 'asc'
}
