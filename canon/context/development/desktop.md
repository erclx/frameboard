---
title: Desktop app project
description: The unsigned Electron app in desktop/, a second project that bundles the built CLI and serves boards with it
---

# Desktop app project

## Overview

Owns the `desktop/` folder, the app for people who never open a terminal, apart from the board's own tooling in `canon/context/development/local.md`. The app holds no copy of a board and reads only `recent.json` and each board's address file, through the server's own modules.

## Layout

### `desktop/`

Owns the Electron app, a second project with its own `package.json`, `bun.lock`, and scripts, which leans on the root install for TypeScript, Vitest, rolldown, and the server's runtime packages.

- Run `bun install` at the root and in `desktop/`, then `bun run --cwd desktop check` for typecheck, unit tests, and the bundles
- Root `check:changed` runs the typecheck and tied tests on a `desktop/` change, and the typecheck alone on a `src/server/` or `src/shared/` change
- `rolldown.config.ts` aliases `@` to the root `src/`, so a shape change to the recent record or the address file breaks the app's build rather than its users
- `bun run --cwd desktop dist` packages through `electron-builder.yml` and needs the root `bun run build` first, since the root `dist/` ships as an extra resource
- Root oxlint and oxfmt cover the folder, and the root `tsc` and Vitest projects leave it out

### `desktop/src/`

`desktop/src/index.ts` is the main process, and `main.ts` picks what the window shows, the newest recorded board whose folder exists or the start card. `servers.ts` starts `serve` through the server's `spawnBoard` and mints a write link with the board's bearer.

- `serve` runs on the app's own binary under `ELECTRON_RUN_AS_NODE`, so no Node install is needed, and the flag reaches every board the home rail starts from that server
- A board a terminal serves is reused and left running on quit, and every server on the app's own binary stops through `POST /api/shutdown`, so a board the rail started inside the app stops too
- `runsOn` reads that binary off `ps` on macOS and Linux, and off the `tasklist` image name on Windows, which a terminal `serve` on `node.exe` never matches
- A crash skips that stop, and the server runs on like any hand-run `serve`, listed by `frameboard servers` and the palette
- A second launch focuses the first window through the single-instance lock

### `desktop/src/start/`

The start card is the one page the app draws and the one page given a preload bridge, since a board page is served on a loopback port any local process can reach.

- The preload exposes the bridge only on a `file:` page, and every IPC handler refuses a sender that is not the start card's own URL
- Open folder and New board share the board's Open folder rules through `openFolderTarget`, so a populated folder asks for a board folder name inside it
- The first-launch hint and the Install capture browser line show once, keyed on a `launched` mark in the app's user data folder
- The card's colors copy `src/client/styles.css` by hand, so a token change there needs the same change in `desktop/src/start/index.html`

### Other folders

`.github/workflows/desktop.yml` builds an AppImage and deb for Linux and an x64 installer for Windows on a pull request touching `desktop/` or the root modules it builds from. A `v` tag or a dispatch also builds a dmg and zip for macOS arm64 and x64, and the tag attaches all of them to the release.

- The macOS build is ad-hoc signed with `mac.identity: "-"`, so Gatekeeper blocks a downloaded copy until the user chooses Open Anyway
- The Windows build is unsigned, so SmartScreen warns once, and electron-builder's one-click NSIS defaults install it per user with no admin prompt
- A hand-written entitlements file would drop the built-in `disable-library-validation`, which an ad-hoc build needs to launch
- `desktop/package.json` versions with the package through `release-please-config.json`
- The app never updates itself, and `desktop/src/release-check.ts` links a newer GitHub release from the Help menu at most once a day

## Driving the app

An agent tries every app check first, and a person is asked only for an OS prompt, an install, or a taste call. Both routes below drive the app a user installs rather than a source build.

### The spec

`e2e/desktop/app.spec.ts` launches the packaged binary named by `FRAMEBOARD_APP` through Playwright's Electron launch, opens a board, relaunches onto it, starts a second board from the rail, switches back, and checks no `serve` outlives quit.

- Run it with `bun run test:desktop` after `bun run --cwd desktop dist`, pointing `FRAMEBOARD_APP` at the unpacked binary beside the installer, under `xvfb-run -a` on Linux
- The desktop workflow runs it after Build the App on each platform, so Linux and Windows drive it on a pull request and macOS on a tag or a dispatch
- `test:e2e` ignores `e2e/desktop/`, and its own config starts no web server and runs one worker, since each launch takes the single-instance lock
- Every launch sets its own `HOME`, `XDG_*`, `LOCALAPPDATA`, `APPDATA`, and `--user-data-dir`, so no run reads the developer's recent boards or lock
- The folder picker is replaced from the main process with `dialog.showOpenDialog`, and menus click through `Menu.getApplicationMenu()`

### The Windows route from WSL

An installed Windows build is driven from WSL through interop, since WSL2 NAT cannot reach the app's loopback port and Windows has no Node on its path.

- Read processes with `tasklist.exe`, and run anything else through `powershell.exe`, such as `Invoke-RestMethod` against the board's address
- Capture the window with `PrintWindow` from `powershell.exe`, which sees native chrome even behind other windows
- Close the app with `CloseMainWindow()` on its main process, then read `tasklist.exe` again for the quit stop

### What a person checks

The spec covers launch, open, reopen, the rail, the second launch, and the quit stop. A person still makes the checks below, since no runner sees them.

- SmartScreen on Windows and Open Anyway on macOS for a downloaded build
- The installer itself, and the app's icon in the dock, taskbar, and launcher
- The look of the start card and the window chrome

### Traps

Each trap below cost the 0.64.0 drive time.

- Playwright's Electron launch adds `--no-sandbox` on Linux unless `chromiumSandbox: true` is set, so a drive without it runs unsandboxed
- Ubuntu 24.04 blocks the sandbox's unprivileged user namespaces, so CI sets `kernel.apparmor_restrict_unprivileged_userns=0` before the spec
- The registry file under `servers/` holds no token by design, so a request with its entry gets a 401, and the bearer lives in the board's `.run/address.json`
- `boundingBox()` on an element already gone waits out its timeout before returning, so a height read across a navigation reports a false 28s

## Gotchas

- Launching the app from source needs the Electron binary, which `ELECTRON_SKIP_BINARY_DOWNLOAD=1` skips, so run `node desktop/node_modules/electron/install.js` before `bunx electron desktop`
- A window the board opens in a new tab gets a window of its own with no preload, and an outside link opens in the system browser
- electron-builder 26 reads `mac.sign` as a custom sign function, so an object there skips signing without an error and ships Electron's broken seal
