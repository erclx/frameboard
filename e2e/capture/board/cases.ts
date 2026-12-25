import { existsSync, readdirSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'

import {
  parseShard,
  type ShardGroups,
  splitShards,
} from '../../../scripts/lib/capture-shards.ts'
import type { CaptureCase } from '../types'
import { accessCases } from './access'
import { agentCases } from './agent'
import { canvasCases } from './canvas'
import { chromeCases } from './chrome'
import { componentsCases } from './components'
import { editingCases } from './editing'
import { HOME_BUNDLE_CASES, homeCases } from './home'
import { inspectorCases } from './inspector'
import { menusCases } from './menus'
import { sectionsCases } from './sections'
import { serversCases } from './servers'
import { settingsCases } from './settings'
import { SERVED_BOARD } from './setup'

/** Every case in run order, before the writing sections are pulled to the end. */
const CASES: CaptureCase[] = [
  ...homeCases(),
  ...(['light', 'dark'] as const).flatMap((theme): CaptureCase[] => [
    ...chromeCases(theme),
    ...accessCases(theme),
    ...canvasCases(theme),
    ...editingCases(theme),
    ...sectionsCases(theme),
    ...agentCases(theme),
    ...inspectorCases(theme),
    ...menusCases(theme),
    ...componentsCases(theme),
    ...serversCases(theme),
    ...settingsCases(theme),
  ]),
  ...HOME_BUNDLE_CASES,
]

/**
 * Each section marked `writes`, once in run order, so its two themes run
 * together after every pristine case, since a write leaks into the next case.
 */
function writingSections(writes: CaptureCase['writes']): string[] {
  return [
    ...new Set(
      CASES.filter((captureCase) => captureCase.writes === writes).map(
        ({ section }) => section,
      ),
    ),
  ]
}

const CHANGE_LOG = join(SERVED_BOARD, '.run/changes/log.json')

let previousSection = 'the start of the run'

/**
 * Throws when a non-writing case finds a change log, naming the case before it,
 * since the log lands after a write and the next setup is the first to see it.
 */
function onPristineServer({
  section,
  setup,
  ...rest
}: CaptureCase): CaptureCase {
  return {
    ...rest,
    section,
    setup: async (page) => {
      if (existsSync(CHANGE_LOG)) {
        throw new Error(
          `${section} found a change log on the served board, so a case at or before ${previousSection} wrote it. Mark that case with writes: 'board'.`,
        )
      }
      previousSection = section
      await setup?.(page)
    },
  }
}

/**
 * How long after a write to the served board its watch batch can still reach
 * a page. A batch closes 250 ms after its first event at the latest, and the
 * rescan and the reload broadcast follow it.
 */
const WATCH_SETTLE_MS = 1000

/** The newest modification time under `folder`, skipping dot-named entries as the board's watch does. */
function newestWrite(folder: string): number {
  let newest = statSync(folder).mtimeMs
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = join(folder, entry.name)
    newest = Math.max(
      newest,
      entry.isDirectory() ? newestWrite(path) : statSync(path).mtimeMs,
    )
  }
  return newest
}

/**
 * Holds a page load until the board's last write is through the watch, since a
 * late write reloads the page and strands a case waiting on its state.
 */
function onWatchSettled(captureCase: CaptureCase): CaptureCase {
  const { setup } = captureCase
  return {
    ...captureCase,
    setup: async (page) => {
      await setup?.(page)
      const wait = newestWrite(SERVED_BOARD) + WATCH_SETTLE_MS - Date.now()
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    },
  }
}

/** The local time `scripts/evidence-capture.sh` touches the copy's files to. */
const COPY_TIME = new Date(2026, 0, 1, 0, 0)

/** Sets each non-dot entry under `folder` back to the copy's time, returning whether any had moved. */
function resetFileTimes(folder: string): boolean {
  let moved = false
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = join(folder, entry.name)
    if (entry.isDirectory()) moved = resetFileTimes(path) || moved
    if (statSync(path).mtimeMs !== COPY_TIME.getTime()) {
      utimesSync(path, COPY_TIME, COPY_TIME)
      moved = true
    }
  }
  return moved
}

/**
 * Puts the board's file times back before a home view case, since an earlier
 * case's restored write moves them and the cards read them.
 */
function onCopyFileTimes(captureCase: CaptureCase): CaptureCase {
  const { setup } = captureCase
  return {
    ...captureCase,
    setup: async (page) => {
      if (resetFileTimes(SERVED_BOARD)) {
        await new Promise((resolve) => setTimeout(resolve, WATCH_SETTLE_MS))
      }
      await setup?.(page)
    },
  }
}

/** Every writing section's cases, board writers ahead of asset writers, each section's themes together. */
const WRITERS: CaptureCase[] = [
  ...writingSections('board'),
  ...writingSections('assets'),
].flatMap((writing) => CASES.filter(({ section }) => section === writing))

/**
 * The cases in full-run order, split where a drift run may split them. The
 * home bundle ends the pristine cases, so it leads the tail into the writers.
 */
export const SHARD_GROUPS: ShardGroups<CaptureCase> = {
  pristine: CASES.filter(
    (captureCase) =>
      captureCase.writes === undefined &&
      !HOME_BUNDLE_CASES.includes(captureCase),
  ),
  tail: [
    ...HOME_BUNDLE_CASES.filter(({ writes }) => writes === undefined).map(
      (captureCase) =>
        captureCase.route === '/' ? onCopyFileTimes(captureCase) : captureCase,
    ),
    ...WRITERS,
  ],
}

/**
 * The cases this run captures. `CAPTURE_SHARD` set to `<index>/<total>` takes
 * one shard of the cases `SCREENSHOT_FILTER` matches, and unset takes them all.
 */
function selectedCases(): CaptureCase[] {
  const shard = process.env.CAPTURE_SHARD?.trim()
  if (!shard) return [...SHARD_GROUPS.pristine, ...SHARD_GROUPS.tail]
  const { index, total } = parseShard(shard)
  return (
    splitShards(
      SHARD_GROUPS,
      process.env.SCREENSHOT_FILTER?.trim() ?? '',
      total,
    )[index - 1] ?? []
  )
}

export const BOARD_CASES: CaptureCase[] = selectedCases()
  .map((captureCase) =>
    captureCase.writes === undefined
      ? onPristineServer(captureCase)
      : captureCase,
  )
  .map(onWatchSettled)
