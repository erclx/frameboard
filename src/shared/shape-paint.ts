import type { TokenRow } from '@/shared/records/tokens'
import { TOKENLESS_COLOR } from '@/shared/theme'

/** The colors a shape is painted in, each a `var()` of a token or a raw hex. */
export interface ShapePaint {
  readonly fill: string
  readonly line: string
}

const FILL_TOKENS = ['--muted', '--secondary', '--accent']
const LINE_TOKEN = '--border'

/**
 * A shape's fill and line from the project's tokens, shared so the server's
 * placed shape and the board's drag preview match.
 */
export function shapePaint(tokens: readonly TokenRow[]): ShapePaint {
  const names = new Set(tokens.map((row) => row.name))
  const firstColor = tokens.find((row) => row.group === 'color')?.name
  const paint = (name: string | undefined) =>
    name === undefined ? TOKENLESS_COLOR : `var(${name})`
  return {
    fill: paint(FILL_TOKENS.find((name) => names.has(name)) ?? firstColor),
    line: paint(names.has(LINE_TOKEN) ? LINE_TOKEN : firstColor),
  }
}
