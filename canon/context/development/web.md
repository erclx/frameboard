---
title: Landing page project
description: The public landing page in web/, a second project with its own package, lockfile, and gate
---

# Landing page project

## Overview

Owns the `web/` folder, apart from the board's own tooling in `canon/context/development/local.md`.

## Layout

### `web/`

Owns the public landing page, a second project with its own `package.json`, `bun.lock`, and gate, synced from canon's `astro` stack with the `base` layer skipped.

- Run `bun install` and `bun run check` inside `web/` to gate typecheck, ESLint, oxfmt with Prettier for `.astro`, Vitest, and the build, which the root `check` runs last as a nested root
- The `build` script in `web/` ends on html-validate over `dist/index.html`, so markup the recommended preset refuses fails the build
- `bun run dev` inside `web/` serves the page on 4321 plus the worktree offset, and setting `ASTRO_DEV_BACKGROUND=0` keeps it in the foreground of the shell that started it
- `web/.lintstagedrc` takes over staged files under `web/`, since root oxlint fails to load the nested `web/.oxlintrc.json`
- `.oxlintrc.json`, `.prettierignore`, and the `exclude-paths` entry in `release-please-config.json` keep root lint, format, and releases off the folder

### `web/src/landing/`

Owns the page's sections, each an Astro file beside the script it runs and that script's test. `web/canon/DESIGN.md` holds their visual intent, and `canon/DESIGN.md` none of it.

- `latest-version.ts` reads the release marked latest as the page builds, the one the installer links serve. A refused or unanswered read drops the number and never fails the build.
- `deploy.yml` passes a token to that read, and a build without one shares GitHub's hourly limit for its address
- `themed-picture.astro` writes one source per theme, and `nav.ts` points the source at a stored theme. A reader whose stored theme differs from the system's downloads both.
- `themes.ts` points each gallery clip at the shown theme's file in `web/public/themes/`, so the other theme's file loads only on a switch
- A clip crops from its top center, to the middle 80% of its width on a tablet, so what it shows has to sit inside that and above the fade

### `web/src/styles/global.css`

Holds the page's tokens, and the geometry that keeps text off the photos.

- `.sky` hangs the hero photo from the board window by the house's roof, so a wrapped headline moves the house down with it
- `.shore` holds the closing photo by its horizon, and `.crop` shows one part of a capture by the corner and zoom its markup names
- Both roof and horizon are shares of the photo's width read off the files, so replacing a photo means measuring them again in `global.css` and in `web/e2e/landing-layout.spec.ts`

## Gotchas

- A photo or crop box takes `overflow: clip`, since `hidden` lets a scroll into view move the picture inside its box
- axe reports text over a photo as undecided, so `web/e2e/contrast.spec.ts` shoots the ground behind the words and measures it
