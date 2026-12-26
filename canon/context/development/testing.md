---
title: Testing
description: The Playwright specs and capture harness, the fixture boards, and the test lock and time limit every heavy run takes
---

# Testing

## Overview

Owns where the tests and their fixtures live and how a heavy run shares the machine, being the Playwright specs and capture harness, the fixture boards, and the lock and time limit the test scripts take. The scripts themselves and the hooks that run them are in `canon/context/development/local.md`.

## Layout

### Scripts

`scripts/test-locked.ts` wraps `test:run`, `test:e2e`, and `test:e2e:changed` in a lock of numbered slots across every checkout on the machine, so a heavy run waits while others hold it rather than starving them. The first slot is `test.lock` in the user cache folder, and a second is `test.2.lock`.

| Variable                | Purpose                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `FRAMEBOARD_TEST_SLOTS` | How many runs go at once, default 1                                                         |
| `FRAMEBOARD_TEST_LIMIT` | Seconds a run may take from its start, default 900, 0 for none, off under `CI` unless given |

The limit bounds a run that hangs, so a stuck run no longer holds a slot for good.

- At the limit the wrapper prints `killing '<command>' after the <n> s limit`, sends TERM to the command and every process it started, KILL to any left after 3 seconds, and exits 124
- The kill remembers each descendant it saw once a second by its start, read from `/proc` on Linux since a clock step moves `ps` lstart, and from `Win32_Process` on Windows

### `vitest.config.ts`

Sets how long each project's tests may wait. A limit here only catches a hang, so a test waits on what it checks and a slow machine never fails it.

- The node project gives a test 30 seconds, past Vitest's 5, since a child process can take longer than that to start on a Windows runner
- A node test block sets no limit of its own under those 30 seconds
- The node project keeps Vitest's 10 second hook limit, and `REMOVAL` in `test/support/temp-board.ts` stays inside it, retrying a temp folder Windows still holds for 3.6 seconds
- The browser project polls for 5 seconds rather than Vitest's 1, which the node project keeps, since a frame's bridge can answer past 1 second on a loaded machine
- `scripts/lib/tester-frame.ts` wraps the browser provider to find a file's frame by its iframe id, since the provider's own `frame()` can return the file before, until a Vitest upgrade fixes it

### `e2e/`

Owns the Playwright specs by role in `cli/`, `agent-work/`, `hand-edits/`, and `shell/`, none at the root, the helpers in `e2e/support/`, the harness `e2e/screenshot.ts`, its cases under `e2e/capture/`, and the baseline in `e2e/evidence/`. A board-route load helper waits for `[data-layer]`, since the loading view's controls are inert.

- A spec that writes board files serves its own copy of a fixture through `e2e/support/board-server.ts`, since writing into the committed fixture would leak between specs
- `playwright-core`, the one runtime dependency, is pinned to the version `@playwright/test` resolves, so bump both together
- `e2e/support/history.ts` presses undo once the board counts the step, and `e2e/support/canvas.ts` reads the live canvas beside the hidden one a page switch keeps

### `e2e/capture/`

Holds the screenshot cases, whose setups run before the page loads and wait on a settled state.

- A case picks its theme by saving `frameboard.theme` from an init script, since the board reads the choice before its first paint and a class added by hand is overwritten
- A case writing the served board carries `writes: 'board'` and runs after every pristine case, since a later case paints its change as unseen, or `'assets'` to run last
- A case selects an element with deep select's click, Cmd on macOS and Ctrl elsewhere, since a double-click steps one level per press and types into a text already selected
- A pick waits until its frame's model has loaded, since the board drops a pick a busy frame leaves unanswered for five seconds
- A placing tool click repeats until its write lands, since the board refuses one made before the frame's bridge says what it shows, which can come after its load

### `e2e/agent-work/frame-isolation.spec.ts`

Holds the one test that runs a frame in a process of its own, as a desktop browser does, launching with `--site-per-process`.

- Playwright's headless shell isolates no site, so every other spec runs its frames in the board's process
- A 3D model there draws in software and stops the whole board for up to 7 s, so a check behind its reload waits the 20 s `DRAW` in `model.spec.ts`
- With sites isolated, Playwright's `boundingBox` and `click` inside a frame drop the canvas scale, so a spec needing either there reads the iframe's own box and scales by hand

### `test/`

Owns the fixture boards under `test/fixtures/boards/` and the helpers under `test/support/`, and holds no tests itself, so unit tests, specs, and later rows read one copy.

- `.prettierignore` keeps oxfmt out of `test/fixtures/`, since a fixture's bytes are what its test asserts and the `broken` board holds JSON that does not parse
- The board helpers resolve their folder with `realpathSync.native`, since plain `realpathSync` keeps a Windows short path like `RUNNER~1` that the server expands
- The `capture` board names only generic families and a Geist face in its `assets/`, so it renders alike on Linux CI and macOS
- `basic`'s `marketing/states` page holds what a drive needs, with an Absolute text, shape, image, and video in `free`, and the sizes a corner drag writes in `sized`
- Its `colors` frame holds six tokens and one raw hex, whose `theme` finding is intended

## Gotchas

- `scripts/verify.ts` prints a phase's output once the phase exits, so a `check` waiting on the lock looks hung until its run ends
- A slot whose holder exited is taken over on the next poll, so delete a lock file by hand only when the waiting line names a live pid that runs no test
- A worktree on a commit whose default was two slots can overlap a newer run until it rebases
- A child whose parent exited before the kill's first poll survives it
- The browser project's 15 second test and 30 second hook timeouts run in the page, so a page that stops running never trips them and only the limit holds
