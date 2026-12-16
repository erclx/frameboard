---
title: Desktop drive
description: The packaged desktop app's scenarios a drive runs the same way each time, matching the desktop spec, with the OS prompt and icon checks a person makes
---

# Desktop drive

Every desktop drive runs these scenarios on the unpacked binary the target's `launch` leaves in `desktop/dist/`, with its own `HOME`, state, config, and user data folders, and with `FRAMEBOARD_UPDATES=off` so a build behind the latest release never downloads or installs an update on quit.

All but the update answers in 6 and the last scenario match `e2e/desktop/app.spec.ts`, so an agent drives them through Playwright's Electron launch with `chromiumSandbox: true`, and `canon/context/development/desktop.md` names the route on each platform.

A step beyond the spec clicks menus through `Menu.getApplicationMenu()` from the main process, passing each `click` an empty event. On an installed Windows build driven from WSL, quit with `CloseMainWindow()` on the main process and read `tasklist.exe` for the quit stop.

Three traps cost an earlier drive time.

- From a checkout under `.claude/worktrees/`, the spec needs `--output` a folder outside it, since the app records no board there and the relaunch lands on the start card
- The registry file under `servers/` holds no token, so a request carrying the bearer reads it from the board's `.run/address.json`
- `boundingBox()` on an element already gone waits out its timeout, so a height read across a navigation reports a false wait

## 1. Launch

1. Launch the app with an empty state folder.

Check: the start card shows with New board and Open folder.

## 2. Open a folder

1. Replace `dialog.showOpenDialog` from the main process to answer an empty folder named `alpha`.
2. Click Open folder.

Check: the window lands on a `127.0.0.1` board, and the registry lists one server.

## 3. Reopen

1. Quit the app and wait for its server to stop.
2. Launch it again with the same folders.

Check: the window lands back on the `alpha` board, not the start card.

## 4. Second launch

1. Launch the binary a second time with the same user data folder.

Check: the second process exits at once, and the first app keeps one window.

## 5. Rail

1. Replace `dialog.showOpenDialog` again to answer an empty folder named `beta`.
2. Go to home and click New board in the rail, which opens the system picker inside the app.
3. Go to home again and click `alpha` in the rail.

Check: `beta` opened on a port of its own, and the switch returned to `alpha`'s port.

4. Right-click `alpha`, the open board, pick Rename, type `Opening week`, and press Enter.

Check: the menu held Rename, Open in new tab, and Copy path alone, and the row and the header read `Opening week` over the same folder path.

5. Pick Recent Boards from the File menu.

Check: the start card lists `Opening week` over `alpha`'s folder path.

## 6. Help and settings

1. On the start card, read the File and Help menus, then pick Check for Updates from Help.
2. Open `alpha`, go to home, and press Ctrl and comma, or Cmd and comma on macOS. Press Escape, then pick Settings from the File menu, or from the app menu on macOS.
3. Pick Keyboard Shortcuts from Help with the sheet open.

Check: Help leads with Frameboard Help and names this version under What's New, and Settings and Keyboard Shortcuts were disabled on the start card. Check: the dialog read Updates are turned off, the sheet opened both ways with the app's version and a disabled Automatic updates naming `FRAMEBOARD_UPDATES`, and the list of keys took its place.

4. Quit, relaunch without `FRAMEBOARD_UPDATES`, and replace `globalThis.fetch` from the main process with one that rejects. Pick Check for Updates on a copy that links updates, being the deb, macOS, or the unpacked binary.

Check: a dialog read Could not check for updates with Try again, and the sheet's version row says the same beside a Try again of its own.

## 7. Quit stop

1. Quit the app with both boards running.

Check: neither server's process is alive afterward.

## 8. OS prompts and icons

A person makes this check, since no runner sees an OS prompt or the shell's icons.

1. Download the installer from the pull request's artifacts and install it.
2. Pass SmartScreen on Windows or Open Anyway on macOS, then open the app from the launcher.

Check: the prompt names Frameboard, and the dock, taskbar, or launcher shows Frameboard's icon rather than Electron's.
