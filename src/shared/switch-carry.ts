/**
 * What a rail switch carries beside `theme`, written by the leaving board and
 * forwarded by the redeem route. Each value is optional, since another version sends none.
 */

/** The viewer's choices a switch carries, each with the values it may hold. */
export const CARRIED_CHOICES = {
  rail: ['rail', 'strip'],
  layout: ['grid', 'list'],
  keys: ['on', 'off'],
} as const

export type CarriedChoice = keyof typeof CARRIED_CHOICES

/** The query carrying the rail's list as JSON. */
export const BOARDS_PARAM = 'boards'

/**
 * The longest board list a link carries, room for the 20 boards the machine
 * remembers with long folder paths, and far under what a browser accepts in
 * an address.
 */
export const BOARDS_MAX_LENGTH = 16_384

/**
 * The carried values `read` holds that a landing may take, in a fixed order,
 * dropping a choice outside its values and a list past its bound.
 */
export function carriedPairs(
  read: (name: string) => string | null | undefined,
): [string, string][] {
  const pairs: [string, string][] = []
  for (const [name, values] of Object.entries(CARRIED_CHOICES)) {
    const value = read(name)
    if (value && (values as readonly string[]).includes(value))
      pairs.push([name, value])
  }
  const boards = read(BOARDS_PARAM)
  if (boards && boards.length <= BOARDS_MAX_LENGTH)
    pairs.push([BOARDS_PARAM, boards])
  return pairs
}
