---
title: CI
description: GitHub Actions workflow triggers and checks
---

# CI

## Overview

Owns the GitHub Actions workflows that gate a merge. A pull request must pass the checks the ruleset requires, a push to `main` runs the release workflow and every check, and `workflow_dispatch` runs any workflow. The checks call package scripts, covered in `canon/context/development/local.md`.

## Layout

### `.github/workflows/`

Owns the merge checks, the release, and the landing page deploy. `verify.yml` holds the golden jobs a sync writes and runs on pushes to `main` for the README's Verify badge, `frameboard-checks.yml` holds the project's own Linux jobs, and `platforms.yml` holds the macOS and Windows jobs, both left alone by a sync.

| Check                       | Workflow                | Command                                                                     | What it asserts                                                                                                      |
| --------------------------- | ----------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Static Checks               | `verify.yml`            | `bun run typecheck`, `bun run lint`, `bun run check:format`                 | tsc, oxlint with zero warnings, and oxfmt are clean                                                                  |
| Unit Tests                  | `verify.yml`            | `bun run test:coverage`                                                     | the Vitest `node` project passes, with coverage                                                                      |
| Build                       | `verify.yml`            | `bun run build`                                                             | Vite builds the client and rolldown bundles `dist/cli.js`                                                            |
| E2E Tests                   | `verify.yml`            | six `bun run test:e2e --project=chromium --shard` jobs with `DIST_PREBUILT` | Playwright passes against the built CLI the Build job uploaded                                                       |
| Browser Component Tests     | `frameboard-checks.yml` | `bunx vitest run --project browser`                                         | the Vitest `browser` project passes in headless Chromium                                                             |
| CLI on Node and Bun         | `frameboard-checks.yml` | `node` and `bun` on `dist/cli.js --version`                                 | the bundle runs on both runtimes from outside the checkout                                                           |
| Edit Writer on Node and Bun | `frameboard-checks.yml` | `property.test.ts` under `bunx vitest` and `bun --bun vitest`, then `cmp`   | the edit property run passes and writes the same output digest on both runtimes                                      |
| macOS Unit and CLI Smoke    | `platforms.yml`, main   | `bunx vitest run --project node`, then `bash scripts/smoke-cli.sh dist`     | the `node` project passes on Apple Silicon, and `serve`, the structure verbs, and `check` run from an outside bundle |
| Windows Unit and CLI Smoke  | `platforms.yml`         | `bunx vitest run --project node`, then `bash scripts/smoke-cli.sh dist`     | the same on Windows, with LF line endings kept and the smoke run through Git Bash                                    |
| Landing Page Gate           | `frameboard-checks.yml` | `bun run check` in `web/`                                                   | the landing page typechecks, lints, formats, passes its unit tests, builds to valid HTML, and embeds no long code    |

The workflows the table leaves out own releases, labels, the landing page, the performance comparison, the evidence drift report, and the desktop app, which builds Linux and Windows on a pull request and adds macOS on a tag or a dispatch, per `canon/context/development/desktop.md`.

- `release-please.yml` owns the release pull request and the npm publish, checking `NPM_TOKEN` before it cuts a tag and refusing a tag whose `dist/cli.js --version` differs
- `deploy.yml` publishes `web/dist` to the `frameboard` Pages project under the branch's name, skips with a notice until the Cloudflare secrets exist, and deletes a closed pull request's previews
- `phase-label-gate.yml` fails a pull request carrying a phase label, board reference, or session link, and `pr-local-preview.yml` owns the evidence preview
- `evidence-drift.yml` starts by hand alone and gates nothing, running `screenshot:drift` on a runner and reporting on its summary page, per `canon/context/development/capture-scripts.md`
- `canon/config/config.json` records `verify.yml` and `deploy.yml` as customized, so a sync keeps the trigger and the `web/` build, and a push or dispatch run keys its group on `github.run_id`

### `.github/workflows/platforms.yml`

Runs the macOS and Windows jobs as informational checks the ruleset does not require. They carry no browser or E2E layer.

- Windows runs on every pull request, a push to `main`, and dispatch, since the breaks that put it on pull requests were Windows ones that showed only on `main`
- macOS runs on a push to `main` and dispatch, and skips on a pull request, since its runner queued 6 to 14 minutes and held every check that workers and reviewers wait on
- Its `changes` job runs `scripts/platform-changes.sh`, and both jobs skip when every changed path ends in `.md`
- The skip sits on each job, since a workflow `paths:` filter leaves a check pending where a skipped job passes

### `.github/workflows/verify.yml`

CI alone runs the full suites, since a push runs only the tests beside its changes.

- The ruleset requires `🎭 E2E Tests` by name and GitHub passes a required job that was skipped, so that job runs on `always()` and fails unless `e2e-shards` reads `success`
- The shards need `build-verify` alone, so a red unit test never holds them back
- Each shard lists the specs first and fails on an empty list, since a sharded run over no specs can exit 0. Raise `shardIndex` and `shardTotal` together, or specs past the last index go unrun
- The ruleset requires neither platform job nor `🌐 Landing Page Gate`, and a push no longer builds `web/`, so a red landing page can merge

### `.github/workflows/perf-compare.yml`

Compares two commits' performance when someone starts it, and neither a push nor a pull request does. It gates nothing, and a run fails only when a side does not build or cannot be measured.

- `base` and `head` take any branch, tag, or commit, older ones included, since each builds in its own worktree and is driven from outside through its CLI, live socket, and page
- A run opens on about 10 to 15 minutes of first starts, then adds about 1.4 minutes a round when both sides remember their checks and about 5 when neither does
- What it measures and how to read it are in `canon/context/development/capture-scripts.md`

### `canon/config/`

Holds the config the ship chain and the toolkit read, beside the sync record in `config.json`.

- `pr-labels.toml` maps paths to the labels `git-pr` puts on a pull request, and `canon labels audit` names any surface no row reaches
- The `[painted]` table of `app.toml` counts `src/client/**/*.ts` as painted, so one changed with no capture or waiver refuses `canon pr lift`, but not test-only `fixtures.ts` and `*-harness.tsx`
- Its `[preview]` and `[drive]` tables feed the preview copy and the drives, which `canon/context/development/local.md` and `canon/context/development/capture-scripts.md` cover
- Its `[device-classes]` table holds the board to desktop, so the capture harness shoots 1280 and 1536 with no 320 reflow check, and a `landing` scope keeps all three classes for `web/`

## Gotchas

- The browser project runs in `frameboard-checks.yml` and not in `unit-tests`, which installs no browser
- No `canon tooling sync` writes `release-please.yml`, so a later fix to canon's copy reaches this one only by hand
- `initial-version` is `0.0.1` so a `0.0.0` manifest never cuts `1.0.0`, and `bump-minor-pre-major` lands a breaking change on 0.x as a minor bump
- Release-please skips a commit only when `exclude-paths` covers every file it touches, so a fix to only a `scripts/copy-*.ts` build step cuts no release and one in `.github/` still does
- `.prettierignore` carries `/CHANGELOG.md`, because oxfmt rejects the changelog release-please writes and a sync overwrites `.oxfmtrc.json`
