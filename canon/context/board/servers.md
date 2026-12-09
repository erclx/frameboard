---
title: Running boards
description: The machine-wide record of every running server, the servers verb, and the palette and project menu that open or stop another board
---

# Running boards

## Overview

Owns what one board knows of the other boards running on the machine, and how a writing tab opens or stops one. Write access and the address file are in `canon/context/board/server.md`, and the palette is in `canon/context/board/commands.md`.

## Layout

### `src/server/servers/`

Owns the machine-wide folder under `$XDG_STATE_HOME/frameboard/servers/`, else `~/.local/state/frameboard/servers/`, or `%LOCALAPPDATA%\frameboard\servers\` on Windows, where `serve` writes one entry after its address file and removes it on stop.

- An entry holds url, root, pid, start time, and version, and never the token, which a server reads only from the target board's own address file
- An entry is named `<pid>-<port>.json`, since several servers in one process, as the CLI tests run, share a pid
- A list drops every entry whose board does not answer its health check with the same pid and url, so a killed server or a reused pid never lists
- `routes/servers.ts` mounts the browser routes behind `requireWriter`, and `POST /api/shutdown` for the bearer alone, which runs the same stop as `serve`'s abort

### `src/client/servers/`

Holds the tab's calls to its own server, which lists the other boards, opens one through that board's own single-use ticket, and stops one. The palette and the project menu's Running boards submenu both read it.

- Enter opens a board in this tab, and Cmd or Ctrl with Enter or a click opens a new one, so the tab that lands can edit
- The palette's two nested lists are a store here, so the project menu's Stop a board opens the palette on the Stop list
- A stop or an open that the target refuses, such as one stopped since the list was read, raises a toast and opens no tab

## Gotchas

- The tab's list is `POST /api/servers/list`, since a same-origin GET carries no `Origin` and the writer guard refuses it
- The browser lists leave out the board's own server, while `frameboard servers` lists it marked `self`
- The CLI's `io.env` picks the state folder, and `test/support/cli.ts` points both `XDG_STATE_HOME` and `LOCALAPPDATA` at a temp one, so an in-process `serve` never writes the developer's own
