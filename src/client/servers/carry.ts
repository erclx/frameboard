import { z } from 'zod'

import { characterKeysOn } from '@/client/actions/character-keys'
import { readLayout } from '@/client/home/layout'
import { railStore } from '@/client/home/rail/collapse'
import { recentStore } from '@/client/home/rail/recent'
import {
  BOARDS_MAX_LENGTH,
  BOARDS_PARAM,
  CARRIED_CHOICES,
  type CarriedChoice,
} from '@/shared/switch-carry'

import type { RecentBoard } from './servers'

const CarriedBoards = z.array(
  z.strictObject({
    root: z.string().min(1),
    name: z.string(),
    folder: z.string(),
    running: z.boolean(),
    self: z.boolean(),
    missing: z.boolean(),
  }),
)

/**
 * What a switch to `target` carries: this viewer's three choices, and the
 * rail's list with the target marked open when one was read and fits the bound.
 */
export function carryFor(target: string): [string, string][] {
  const choices: Record<CarriedChoice, string> = {
    rail: railStore.getState().collapsed ? 'strip' : 'rail',
    layout: readLayout(),
    keys: characterKeysOn() ? 'on' : 'off',
  }
  const pairs: [string, string][] = Object.entries(choices)
  const boards = recentStore.getState().boards
  if (boards === null) return pairs
  const list = JSON.stringify(
    boards.map((board) => ({
      root: board.root,
      name: board.name,
      folder: board.folder,
      // The target is starting, and its own server answers the next read.
      running: board.root === target ? true : board.running,
      self: board.root === target,
      missing: board.missing,
    })),
  )
  if (list.length <= BOARDS_MAX_LENGTH) pairs.push([BOARDS_PARAM, list])
  return pairs
}

/** The rail's list a switch carried, or null for none or one that does not read as a list of boards. */
export function takeCarriedBoards(raw: string | null): RecentBoard[] | null {
  if (raw === null) return null
  try {
    const parsed = CarriedBoards.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * Seeds the rail with the list a switch carried and returns `href` without
 * the carry, or null when it carried nothing. The page's shell script already stored the choices.
 */
export function landCarry(href: string): string | null {
  const url = new URL(href)
  const boards = takeCarriedBoards(url.searchParams.get(BOARDS_PARAM))
  if (boards !== null) recentStore.setState({ boards })
  const names = [...Object.keys(CARRIED_CHOICES), BOARDS_PARAM]
  if (!names.some((name) => url.searchParams.has(name))) return null
  for (const name of names) url.searchParams.delete(name)
  return url.toString()
}
