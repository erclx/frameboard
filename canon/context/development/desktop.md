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

- `serve` and the capture browser's installer run on the app's own binary under `ELECTRON_RUN_AS_NODE`, so no Node install is needed. A `utilityProcess` script never exits by itself, so none is used.
- A board a terminal serves is reused and left running on quit, and every server on the app's own binary stops through `POST /api/shutdown`, so a board the rail started inside the app stops too
- A crash skips that stop, and the server runs on like any hand-run `serve`, listed by `frameboard servers` and the palette
- `runsOn` reads that binary off `ps` on macOS and Linux, and off the `tasklist` image name on Windows, which a terminal `serve` on `node.exe` never matches
- A second launch focuses the first window through the single-instance lock

### `desktop/src/start/`

The start card is the one page the app draws and the one page given a preload bridge, since a board page is served on a loopback port any local process can reach.

- The preload exposes the bridge only on a `file:` page, and every IPC handler refuses a sender that is not the start card's own URL
- Open folder and New board share the board's Open folder rules through `openFolderTarget`, so a populated folder asks for a board folder name inside it
- The first-launch hint shows once, keyed on a `launched` mark in the app's user data folder, and the capture browser installs from Help alone
- An open marks the pressed control as waiting and disables every button, while `#status` stays a visually hidden live region that shows only a failure, so the card keeps its size
- The card's colors copy `src/client/styles.css` by hand, so a token change there needs the same change in `desktop/src/start/index.html`

### `desktop/src/menu.ts`

Builds the menus as a template from the platform, the update offer, and whether the window shows a board. Settings and Keyboard Shortcuts open a sheet in the board's page, so both are disabled on the start card, while Check for Updates answers everywhere.

- macOS keeps About, Check for Updates, and Settings in its app menu, and the others keep them in Help and File
- A downloaded update leads Help with Restart to Update in place of the check, and a linked release leads with Download beside it
- `links.ts` holds the docs, release, and issue form addresses the menu opens in the system browser
- The `?` beside Keyboard Shortcuts is printed and never registered, since the page binds it and leaves it alone in a field

### `desktop/src/updates.ts`

Picks how a copy updates and holds the one update state the menu, its dialogs, and the settings sheet read. Windows and an AppImage, read off `APPIMAGE`, download through `electron-updater` in the background, while macOS updates only a signed app and a deb update asks for a password, so both link the release through `release-check.ts`.

- A check on demand always answers, sharing a check already out and asking nothing once an update is downloaded. A failed one keeps the last known state, and a failed download links the release instead.
- Turned off in `preferences.json`, automatic updates stop the app's own checks, the download, and the install on quit, so a check on demand only tells about a release
- Each new version shows in Help and in one notification, noted in `update-notice.json` so a relaunch stays quiet, and one a person's own check found notifies nobody
- A downloaded update installs on quit, or on Restart to Update, only after `stopStarted` resolves. The app runs that quit install itself, since the updater settles its own as a download ends.
- `FRAMEBOARD_UPDATES=off` turns it all off, and the drive's sandbox sets it so a packaged Windows drive never runs an installer

### `desktop/electron-builder.yml`

Says what ships in the app, per platform, and where its updates come from.

- `publish` names the GitHub provider, so a build writes `app-update.yml` into the app and `latest.yml` or `latest-linux.yml` beside the installers, which the tag job uploads with the Windows blockmap
- An unsigned Windows build carries no publisher name, so its updates install unchecked, the trust a hand download from the release page gives, and a signed build turns the check on
- `asarUnpack` leaves `out/icon.png` outside the archive, since GTK draws the About panel's icon from a plain file

### `src/shared/desktop-pick.ts`

Holds the channel between the app and a board page, which never gets a preload bridge. The page asks by navigating to a reserved `/_desktop/` path, and the app answers by raising one `frameboard:desktop` window event in the page.

- `will-navigate` cancels every reserved path, and `boardRequest` honors one only from a running board's own main frame, with no query or fragment
- The requests open a picker, check for updates, switch automatic updates, restart, and install the capture browser, and the restart is ignored unless an update is downloaded
- The app sends its version, update state, and capture browser to every window on each load and change, through `messageScript` and only while that window shows a running board
- `src/client/servers/desktop.ts` is the page's side, which no message reaches in a browser tab, so a null state means no app
- The menu's sheets open in the window the menu was used in, over the palette but over no other dialog, and the key alone stays with a frame holding focus

### `desktop/build/`

Holds electron-builder's build resources, which never ship, rendered once from `src/client/public/icon.svg` in its light palette and committed.

- `icon.png` draws the Windows ico, `icons/` holds one PNG per hicolor size for Linux, and `icon-mac.png` sets the mark on a full tile for macOS
- `linux.icon` names `icons/` on purpose, since the Linux set otherwise falls back to `mac.icon` and ships the tile
- A Linux window takes `icon.png` from beside `main.js`, since Windows and macOS draw the executable's own icon

### `e2e/desktop/`

`app.spec.ts` drives the packaged app named by `FRAMEBOARD_APP` through Playwright's Electron launch, opening a board, relaunching onto it, switching through the rail, opening settings, and checking no `serve` outlives quit. `canon/drive/desktop.md` adds the checks only a person makes.

- Run it with `bun run test:desktop` after `bun run --cwd desktop dist`, pointing `FRAMEBOARD_APP` at the unpacked binary beside the installer, under `xvfb-run -a` on Linux
- The desktop workflow runs it after Build the App, first setting `kernel.apparmor_restrict_unprivileged_userns=0` on Linux, since Ubuntu 24.04 blocks the sandbox otherwise
- Playwright's Electron launch adds `--no-sandbox` on Linux unless `chromiumSandbox: true` is set, so the spec sets it to run as a user's copy does
- Each drive makes its own sandbox for `HOME`, `XDG_*`, `LOCALAPPDATA`, `APPDATA`, and `--user-data-dir`, which `test:e2e` ignores, since each launch takes the single-instance lock
- An installed Windows build is driven from WSL through `tasklist.exe` and `PrintWindow` from `powershell.exe`, since WSL2 NAT cannot reach its loopback port

### Other folders

`.github/workflows/desktop.yml` builds an AppImage and deb for Linux and an x64 installer for Windows on a pull request touching `desktop/` or the root modules it builds from. A `v` tag or a dispatch also builds a dmg and zip for macOS arm64 and x64, and the tag attaches all of them to the release.

The build also copies each installer to a name without its version, and the tag attaches those copies beside the versioned files, which the updater downloads by name. The landing page links the copies under `releases/latest/download/`, so renaming one breaks its link:

- `Frameboard-win-x64.exe`
- `Frameboard-mac-arm64.dmg` and `Frameboard-mac-x64.dmg`
- `Frameboard-linux-x86_64.AppImage` and `Frameboard-linux-amd64.deb`

A new release takes the latest mark only once its files are in, so those links and the updater always reach a complete one. The `🏁 Release Installers` job runs `scripts/check-release-installers.sh` on a tag, after a failed build too.

- It needs the five files above plus `latest.yml` and `latest-linux.yml`, and never takes the mark from a newer version
- A missing file fails the job and opens an issue, or comments on the open one, naming the file and the rerun. A complete run closes it.

A dispatch setting `windows_drive_repeat` builds Windows alone and drives it that many times, which is how a Windows drive flake is measured.

- The macOS build is ad-hoc signed with `mac.identity: "-"`, so Gatekeeper blocks a downloaded copy until the user chooses Open Anyway
- The Windows build is unsigned, so SmartScreen warns once, and electron-builder's one-click NSIS defaults install it per user with no admin prompt
- A hand-written entitlements file would drop the built-in `disable-library-validation`, which an ad-hoc build needs to launch
- `desktop/package.json` versions with the package through `release-please-config.json`

## Gotchas

- Launching the app from source needs the Electron binary, which `ELECTRON_SKIP_BINARY_DOWNLOAD=1` skips, so run `node desktop/node_modules/electron/install.js` before `bunx electron desktop`
- A board opened in a new tab gets a window of its own, with no preload and the same links, requests, and state as the first, and an outside link opens in the system browser
- electron-builder 26 reads `mac.sign` as a custom sign function, so an object there skips signing without an error and ships Electron's broken seal
- Playwright waits out its timeout on a press that asks the app for something, since the cancelled navigation never finishes, so send that press from inside the page
- The `FrameboardDesktop/` token the app adds to `app.userAgentFallback` only routes the rail, since any browser can send it
