---
title: Running boards
description: The machine-wide records of running and recent boards, the servers verb, and the palette, project menu, and home rail that open, start, or stop another board
---

# Running boards

## Overview

Owns what one board knows of the other boards served on the machine, and how a writing tab opens, starts, or stops one. Write access and the address file are in `canon/context/server/board.md`, and the palette is in `canon/context/board/commands.md`.

## Layout

### `src/server/servers/`

Owns the machine-wide folder under `$XDG_STATE_HOME/frameboard/servers/`, else `~/.local/state/frameboard/servers/`, or `%LOCALAPPDATA%\frameboard\servers\` on Windows, where `serve` writes one entry after its address file and removes it on stop.

- An entry holds url, root, pid, start time, and version, and never the token, which a server reads only from the target board's own address file
- An entry is named `<pid>-<port>.json`, since several servers in one process, as the CLI tests run, share a pid
- A list drops every entry whose board does not answer its health check with the same pid and url, so a killed server or a reused pid never lists, and leaves one Windows holds for a later list
- `routes/servers.ts` mounts the browser routes behind `requireWriter`, and `POST /api/shutdown` for the bearer alone, which runs the same stop as `serve`'s abort
- `routes/boards.ts` serves the rail behind `requireWriter`, starting and renaming no stopped root that lost its `board.json`, and reads through `fs/promises` so no macOS privacy prompt holds it

### `src/server/servers/recent.ts`

Owns `recent.json` beside the servers folder, which keeps the 20 newest served roots by realpath, until Remove from list drops one. Every list names a root by the `title` in its `board.json`, else by its folder, while `frameboard servers` gives roots alone.

- A scratch root is never recorded, every write drops one already listed, and the rail leaves one out, recorded or running, while the palette lists it
- A root under `.canon/tmp/`, `.claude/worktrees/`, a Claude job's `tmp/`, a `test/fixtures/boards/` copy, or a folder `tempFolders` lists is scratch, since a person never makes those boards
- `tempFolders` reads the env's `TMPDIR`, `TEMP`, or `TMP`, else the OS default, plus `/tmp` and `/private/tmp` off Windows, each realpathed since macOS links `/tmp`

### `src/client/servers/`

Holds the tab's calls to its own server, which lists the other boards, opens or starts one through that board's own single-use ticket, and stops one. The palette, the project menu's Running boards submenu, and the home rail read it.

- Enter opens a board in this tab, and Cmd or Ctrl with Enter or a click opens a new one, so the tab that lands can edit
- An open or a start adds `landing=home` to the link, which the redeem route carries on so the board lands on home rather than its setup guide, and a folder Open folder opens sends none
- The link carries the tab's theme choice as `theme`, `system` included, which the redeem route passes on, and `theme/store.ts` takes once over the stored choice and drops from the address
- The palette's two nested lists are a store here, so the project menu's Stop a board opens the palette on the Stop list
- A stop or an open that the target refuses, such as one stopped since the list was read, raises a toast and opens no tab

## Gotchas

- The tab's list is `POST /api/servers/list`, since a same-origin GET carries no `Origin` and the writer guard refuses it
- The running-boards list leaves out the board's own server and the rail's list marks it `self`, while `frameboard servers` lists it marked `self`
- The CLI's `io.env` picks the state folder, and the CLI tests, e2e servers, and evidence capture set `XDG_STATE_HOME` and `LOCALAPPDATA` to a temp one, so no run writes the developer's own
- A test whose boards sit under the OS temp folder passes `recordBoard`, `forgetBoard`, and `boardsRoutes` a `temps` list leaving it out, or its own rows read as scratch and vanish
- A switch carries the choices and rail list `src/shared/switch-carry.ts` names, and `src/client/shell/fill.ts` stores them under its own `SHELL_KEYS`, so a new choice needs a key there too
