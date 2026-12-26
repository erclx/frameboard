# Project

Frameboard is a local design board that coding agents draw on as plain HTML files, and you review and tweak.

## Context

- Before non-trivial work in a domain read `canon/context/<area>/<domain>.md`. Pick which from the index anchor below.

@canon/REQUIREMENTS.md
@canon/context/index.md

## Commands

- `bun run check:changed`: the gate to run before committing, which `canon/context/development/local.md` breaks down. It skips a tree it already passed, and CI runs the full suites.

## Key paths

### Code

The source layers and the end-to-end suite that drives them.

- `src/cli/`: the `frameboard` command, its commander program and the bin entry rolldown bundles into `dist/cli.js`
- `src/server/`: the Hono app and the loopback server that serves the built client
- `src/client/`: the React board UI, its shadcn kit under `components/ui/`, and the token stylesheet
- `src/shared/`: code both the CLI and the server import, such as the package version
- `e2e/`: Playwright specs in `cli/`, `agent-work/`, `hand-edits/`, and `shell/`, the capture harness with its cases under `e2e/capture/`, and the evidence baseline

### Content

The design records the board UI is built against.

- `canon/DESIGN.md`: visual intent, pointing at the stylesheet that holds the values
- `web/canon/DESIGN.md`: the landing page's visual intent, which a change under `web/` reads in place of `canon/DESIGN.md`
- `canon/drive/`: the drive basics script every app drive runs first, indexed in `canon/drive/index.md`
- `canon/design/foundations/`: the chrome tokens, parts, colors, and logo as light and dark PNGs beside their frame HTML, captured by `bun run design:sync` from `.canon/board`
- `canon/figma/`: Figma's documented canvas behavior per domain, each quote linked and dated beside Frameboard's, which a canvas gesture change reads first
- `e2e/evidence/`: each surface's shipped look, which every capture run records again
