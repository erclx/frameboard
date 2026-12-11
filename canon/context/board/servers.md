---
title: Running boards
description: The machine-wide records of running and recent boards, the servers verb, and the palette, project menu, and home rail that open, start, or stop another board
---

# Running boards

## Overview

Owns what one board knows of the other boards served on the machine, and how a writing tab opens, starts, or stops one. Write access and the address file are in `canon/context/board/server.md`, and the palette is in `canon/context/board/commands.md`.

## Layout

### `src/server/servers/`

Owns the machine-wide folder under `$XDG_STATE_HOME/frameboard/servers/`, else `~/.local/state/frameboard/servers/`, or `%LOCALAPPDATA%\frameboard\servers\` on Windows, where `serve` writes one entry after its address file and removes it on stop.

- An entry holds url, root, pid, start time, and version, and never the token, which a server reads only from the target board's own address file
- An entry is named `<pid>-<port>.json`, since several servers in one process, as the CLI tests run, share a pid
- A list drops every entry whose board does not answer its health check with the same pid and url, so a killed server or a reused pid never lists
- `routes/servers.ts` mounts the browser routes behind `requireWriter`, and `POST /api/shutdown` for the bearer alone, which runs the same stop as `serve`'s abort
- `routes/boards.ts` serves the rail's routes behind `requireWriter`, starts only a recorded root, and checks board files through `fs/promises`, so a macOS privacy prompt never holds the server

### `src/server/servers/recent.ts`

Owns `recent.json` beside the servers folder, which keeps the 20 newest served roots by realpath, until Remove from list drops one.

- Its first write prunes scratch copies and marks the file `scratchPruned`, so the prune runs once
- A root under `.canon/tmp/` or `.claude/worktrees/` is scratch, and so is a test fixture copy under the OS temp folder, so a person's own board there stays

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
- The CLI's `io.env` picks the state folder, and the CLI tests, e2e servers, capture, preview, and dev point `XDG_STATE_HOME` and `LOCALAPPDATA` at a temp one, so no run writes the developer's own
- A preview or dev board, served through `scripts/scratch-state.ts`, is absent from the rail and other boards' Running boards, so its printed address reaches it
