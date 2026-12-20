---
title: Capture scripts
description: The scripts that capture and measure what the board renders, and the preview served from a drive copy
---

# Capture scripts

## Overview

Owns the commands that capture screenshots, drift, and design references, the one that measures the canvas and its frames' processes, the comparison CI runs on two commits, and the preview a drive reads from its copy.

The scripts that gate a change and serve the board are in `canon/context/development/local.md`, and the capture harness is in `canon/context/development/testing.md`.

## Layout

These capture and measure what the board renders.

| Command                    | Purpose                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `bun run measure:canvas`   | Runs every `e2e/perf/` spec in headed Chrome, such as a traced pan and zoom's dropped frames on a 108-frame page |
| `bun run screenshot`       | Builds, serves a board copy, and captures every case into `screenshots/` and `e2e/evidence/`                     |
| `bun run screenshot:drift` | Captures twice into `screenshots/drift/` and sorts evidence into noise, stale, equal, and failed                 |
| `bun run evidence:pull`    | Copies a CI drift run's stale images into `e2e/evidence/`, given its run id                                      |
| `bun run smoke:prod`       | Captures against `SCREENSHOT_BASE_URL`, failing on any console error                                             |
| `bun run design:sync`      | Builds, then runs `references sync canon/design` over the main root's `.canon/board`                             |

The capture scripts each carry a condition the table leaves out.

- `screenshot` leaves a committed image alone when at most 200 pixels differ and no channel moves past 64, which absorbs antialiased corners no mask can hold, so a smaller real change stays uncaptured
- `FRAMEBOARD_EVIDENCE_ROOT` sends `screenshot` evidence to that folder as captured, with no tolerance, and the committed set stays unread
- A painted change writes its images from `gh workflow run evidence-drift.yml --ref <branch> -f cases=<case>`, then `bun run evidence:pull <run-id>`
- The home cases pin the browser clock two weeks past the copy's file times, so a card's edited line reads alike on every run and needs no mask
- `measure:canvas` sits outside the gate, because its number describes the developer's own browser and screen and a CI runner's says nothing about either

`screenshot:drift` runs on a runner through `evidence-drift.yml`, so evidence stops being measured on a developer machine.

- Start it with `gh workflow run evidence-drift.yml`, adding `-f cases=<labels>` to pass a comma-separated `SCREENSHOT_FILTER`, and read the lists on the run's summary page
- The run uploads `screenshots/drift/` as a 7-day artifact, whose `run-1/` and `run-2/` each mirror `e2e/evidence/`
- The run writes `report.json` beside them, naming its filter and failed cases, and the workflow itself commits nothing
- Under a filter, a committed image neither run wrote is left out rather than read as stale

A run estimated past 100 captures splits across four capture jobs and a merge job, and a full run took 23 minutes against about 48 on one job, missing the 20 planned because the tail alone captures for about 22.

- A plan job counts each case the filter matches at 1280 through `scripts/lib/capture-shards.ts`, and `-f split=never` keeps a run on one job
- Three jobs split the pristine cases in order, the first starting with the home cases, since a pristine case restores each file it writes
- The last job runs the home bundle and every `writes` case in full-run order, since only those carry state, so it sets the wait

Each capture job sets `CAPTURE_SHARD=<i>/<n>`, which `e2e/capture/board/cases.ts` reads, and a job a filter leaves empty captures nothing.

- The merge job joins the shard trees, refusing an image two shards wrote, and alone uploads the `evidence-drift` artifact `evidence:pull` reads
- A shard that never finished fails each of its cases, so its committed images sort failed and a pull deletes none of them
- A filter term naming `1536` alone reads short in the estimate, which keeps the run on one job

Committed baselines come from a run's images through `evidence:pull`, and a local `screenshot` is for looking rather than committing.

- It downloads the artifact into `screenshots/drift-ci/<id>/`, copies each stale image from `run-1/`, and leaves noise and failed images as committed
- An unfiltered pull deletes a committed image neither run wrote, since its case is gone
- It refuses a run of any branch but the current one, since that run rendered the other branch's look
- The home bundle's `/` cases set the board's file times back to the copy's first, since a restored write still moves them and each card's edited line and order read them

A case that throws is reported rather than ending a capture.

- `screenshot` keeps going past it, lists each under `Failed capture cases:` at the end, and exits 1
- `screenshot:drift` reads that list back, sorts what a failed case left unwritten as failed, and still exits 0
- A capture exiting nonzero with no list ended before its loop, such as on a filter matching no case, so `screenshot:drift` exits 1

`design:sync` carries more conditions than the other capture scripts.

- Only `design:sync` writes `canon/design/` reference files. The `foundations.md` record beside its folder is hand-written, and `canon indexes regen canon/design` writes the list.
- `design:sync --check` passes the flag to the verb, which writes nothing, exits 14 on a changed, missing, or stray file, and only warns on PNG bytes
- A sync keeps a held PNG whose frame's HTML, assets, and size held still, since a re-render of the same HTML can land on other fonts
- `design:sync -- --rerender` redraws every PNG, owed after a token sheet or kit edit, which the keep rule never reads, and after a capture change

Where the sync reads from, and what moves every reference, follow.

- It reads the design board at the main root's `.canon/board` from any worktree, through the path the script derives from `git rev-parse`
- The verb's formatter options live in `src/server/references/format.ts`, and `.oxfmtrc.json` no longer reaches a reference
- An oxfmt bump changes every reference's bytes, so the commit bumping it runs `design:sync` too

`scripts/perf-compare/` measures two commits for `perf-compare.yml`, on a runner and never on a developer's machine. Start it with `gh workflow run perf-compare.yml -f base=<ref> -f head=<ref>` and read the run's summary page.

- It generates a board of 1,000 frames, opens its 40-frame page in a tab, and writes a frame of another project
- Both sides start once at the same time, uncounted, to fill what a second start reads, and the writes are measured on those servers
- A start is quiet once its server and browser use under 5% of a core for five seconds, and a second start still busy at two minutes reads `not reached`
- CPU counts through those five quiet seconds, or to the two minutes, so it is a floor where quiet reads `not reached`

What a run says, and what it leans on, follow.

- Read a change against a run of one commit with itself, which shows how far apart two equal sides land
- The harness waits for the live socket's `board` message, which a tab now hears once and then patches, and the canvas's `[data-layer]`, so a change to either shape moves the harness too

A running `preview` and the drive copy it serves carry these conditions.

- `canon pr drive-copy` rebuilds the copy but leaves its `.run/` alone, which `[preview]` in `canon/config/app.toml` keeps, so a running `preview` keeps its address file and board key
- The rebuild copies the checkout as it stands, so the seeded pages and the reservation on `webapp/settings` reach the copy through the `seed` key, which runs `scripts/drive-seed.ts`

A UI pass and a drive of that copy add these.

- A UI pass serves the head from its own checkout, `install` building it, `serve` starting `preview` on the pass's own port, and `port` naming the base, so a worker's older preview is never driven
- The edit link from `preview` works once, so a late reader or a take opens `/api/access/open`, which a server reused from a bare `serve` answers with 404
- A claim lives in the ignored `.run/` and lapses after five minutes, so a drive renews it with `bun dist/cli.js editing <frame-ref> --root <copyRoot>/test/fixtures/boards/basic --session drive-review`
- The board port `dev` starts serves `src/client` unbuilt, so opening it directly gets a page that never loads, and only Vite's address works
