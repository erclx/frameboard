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

| Check                       | Workflow                | Command                                        | What it asserts                                       |
| --------------------------- | ----------------------- | ---------------------------------------------- | ----------------------------------------------------- |
| Static Checks               | `verify.yml`            | `typecheck`, `lint`, `check:format`            | tsc, oxlint with zero warnings, and oxfmt are clean   |
| Unit Tests                  | `verify.yml`            | `bun run test:coverage`                        | the Vitest `node` project passes, with coverage       |
| Build                       | `verify.yml`            | `bun run build`                                | Vite builds the client and rolldown `dist/cli.js`     |
| E2E Tests                   | `verify.yml`            | six sharded `test:e2e` jobs on `DIST_PREBUILT` | Playwright passes against the Build job's bundle      |
| Browser Component Tests     | `frameboard-checks.yml` | `bunx vitest run --project browser`            | the Vitest `browser` project passes in Chromium       |
| CLI on Node and Bun         | `frameboard-checks.yml` | `dist/cli.js --version` under each             | the bundle runs on both runtimes outside the checkout |
| Edit Writer on Node and Bun | `frameboard-checks.yml` | `property.test.ts` under each, then `cmp`      | both runtimes write the same output digest            |
| Landing Page Gate           | `frameboard-checks.yml` | `bun run check` in `web/`                      | the landing page passes its own gate and builds       |

Other workflows own releases, labels, the landing page, the perf comparison, the drift report, and the desktop app in `canon/context/development/desktop.md`.

- `release-please.yml` owns the release pull request and the npm publish, checking `NPM_TOKEN` and the tag's version first. The latest mark waits for `desktop.yml`, which then redeploys the landing page.
- `deploy.yml` publishes `web/dist` to the `frameboard` Pages project under the branch's name, skips with a notice until the Cloudflare secrets exist, and deletes a closed pull request's previews
- `phase-label-gate.yml` fails a pull request carrying a phase label, board reference, or session link, and `pr-local-preview.yml` owns the evidence preview
- `evidence-drift.yml` starts by hand alone and gates nothing, splitting `screenshot:drift` past 100 captures into four jobs and a merge, per `canon/context/development/capture-scripts.md`
- `canon/config/config.json` records `verify.yml` and `deploy.yml` as customized, so a sync keeps the trigger and the `web/` build, and a push or dispatch run keys its group on `github.run_id`

### `.github/workflows/platforms.yml`

Runs the macOS and Windows jobs as informational checks the ruleset does not require, each running `bunx vitest run --project node` then `bash scripts/smoke-cli.sh dist`, with no browser or E2E layer.

- Windows runs on every pull request, a push to `main`, and dispatch, since its breaks once showed only on `main`
- macOS runs on a push to `main` and dispatch alone, since its runner queued 6 to 14 minutes and held every check
- Its `changes` job runs `scripts/platform-changes.sh`, and both jobs skip when every changed path ends in `.md`
- The skip sits on each job, since a workflow `paths:` filter leaves a check pending where a skipped job passes

| Check                      | Workflow              | What it asserts                                                                      |
| -------------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| macOS Unit and CLI Smoke   | `platforms.yml`, main | the `node` project passes on Apple Silicon, and the verbs run from an outside bundle |
| Windows Unit and CLI Smoke | `platforms.yml`       | the same on Windows, with LF line endings kept and the smoke run through Git Bash    |

### `.github/workflows/verify.yml`

CI alone runs the full suites, since a push runs only tests beside its changes.

- The ruleset requires `🎭 E2E Tests` by name and GitHub passes a skipped required job, so it runs on `always()` and fails unless `e2e-shards` reads `success`
- The shards need `build-verify` alone, so a red unit test never holds them back
- Each shard fails on an empty spec list, since a run over none exits 0. Raise `shardIndex` and `shardTotal` together, or specs past the last index go unrun
- The ruleset requires neither platform job nor `🌐 Landing Page Gate`, and a push no longer builds `web/`, so a red landing page can merge

### `.github/workflows/perf-compare.yml`

Compares two commits' performance when someone starts it, and neither a push nor a pull request does. It gates nothing, and a run fails only when a side does not build or cannot be measured.

- `base` and `head` take any branch, tag, or commit, since each builds in its own worktree and is driven from outside
- A run opens on 10 to 15 minutes of first starts, then adds 1.4 minutes a round when both sides remember their checks and 5 when neither does
- What it measures, and how to read it, is in `canon/context/development/capture-scripts.md`

### `canon/config/`

Holds the config the ship chain and toolkit read, beside the sync record `config.json`.

- `pr-labels.toml` maps paths to the labels `git-pr` puts on a pull request, and `canon labels audit` names any surface no row reaches
- `app.toml`'s `[painted]` table counts `src/client/**/*.ts`, less `fixtures.ts` and `*-harness.tsx`, so one changed with no capture refuses `canon pr lift`
- Its `[preview]` and `[drive]` tables feed the preview copy and the drives, which `canon/context/development/local.md` and `canon/context/development/capture-scripts.md` cover
- Its `[device-classes]` table holds the board to desktop, so the capture harness shoots 1280 and 1536 with no 320 reflow check, and a `landing` scope keeps all three classes for `web/`

## Gotchas

- The browser project runs in `frameboard-checks.yml` and not in `unit-tests`, which installs no browser
- No `canon tooling sync` writes `release-please.yml`, so a later fix to canon's copy reaches this one only by hand
- `initial-version` is `0.0.1` so a `0.0.0` manifest never cuts `1.0.0`, and `bump-minor-pre-major` lands a breaking change on 0.x as a minor bump
- Release-please skips a commit only when `exclude-paths` covers all it touches, so a `scripts/copy-*.ts` fix cuts no release and one in `.github/` still does
- `.prettierignore` carries `/CHANGELOG.md`, because oxfmt rejects the changelog release-please writes and a sync overwrites `.oxfmtrc.json`
