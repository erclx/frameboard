---
title: Phone link, clipboard, and publishing
description: The read-only phone listener for one project, the copy of frames onto the OS clipboard, and the static view-only copy publish writes
---

# Phone link, clipboard, and publishing

## Overview

Owns the outputs the board hands outside the browser, being the phone link, the clipboard copy, and the published static copy. The first two sit behind the write guard in `canon/context/server/board.md`, and the client side of a copy is in `canon/context/board/canvas/hand-actions.md`.

## Layout

### `src/server/preview/`

Owns the phone link, a second read-only listener for one project, apart from `access/`, which guards the board's own port. `routes/preview.ts` answers `POST /api/preview` with `{ ref, port? }` and `DELETE /api/preview` with `{ token? }`, both behind `requireWriter`.

- `listener.ts` binds the private address `address.ts` picked, alone, at port 4400 or the one given, and a free port when that is taken, while the board's own listener stays on loopback
- It answers GET and HEAD under `/v/<token>/` alone, mapping onto the board's own frame and look routes so their refusals hold, and any other token, project, path, or method answers 404
- A served frame imports its sheets under the link through the frame route's `base`, takes the drawn controls' hiding style, and never sees a `?at=` query
- The board holds one listener at a time, a start ending the last and minting a new 96-bit token, and the board ends it as it closes
- `address.ts` prefers 192.168, then 10, then 172.16 to 172.31, where container bridges sit, and a machine with none refuses `no-network-address`

### `src/server/clipboard/`

Owns the OS clipboard's frame copy and the board clipboard's held elements. `routes/clipboard.ts` takes `POST /api/frames/clipboard` behind `requireWriter`, with `refs`, or a `page` and its `sections`, and draws one image each on the renderers `png.ts` uses, every frame in `themes[ref]` or else `theme`.

- `files.ts` picks the backend at start, Windows itself or WSL, each only with `powershell.exe` on its `PATH`
- `wsl.ts` writes the images into Windows' temp folder, through `wslpath` under WSL, and runs `Set-Clipboard -Path`, one copy at a time, since each copy clears the shared folder
- With no backend the route refuses `clipboard-unsupported` and `/api/health` reports `clipboard: null`, so the board stitches several frames into one image and greys the copy of several sections
- `elements.ts` is the board clipboard's element half, never the OS one, holding each element with its frame as copied and landing it through `landAcross` in `edit/move.ts`

### `src/server/publish/`

Owns `frameboard publish`, which writes the named projects into one folder a static host serves from its root, being the built client with the published marker in its page, a `snapshot.json` with every path relative to the board, every project file fetched through `servedFrames`, the look, and home's thumbnails.

- A frame reaches the copy through the frame route with an empty base, so its bytes match what the board serves, and a record or dot-named file the route refuses stays out
- Every published sheet inlines an import of a file outside the copy, keeps a remote one or one the copy serves, and drops a bare package name with an `import-dropped` warning
- It refuses a folder holding files with `out-not-empty` unless `--clean`, which removes only the names a publish writes, and refuses an `--out` inside or around the board
- Thumbnails render at 0.5 on the capture browser over a frame host, and no browser publishes placeholders with `thumbnails-skipped` rather than failing
- It writes no `404.html`, since Cloudflare Pages falls back to the root page only without one, and it warns past 25 MiB a file or 20,000 files without refusing

### `src/cli/commands/publish.ts`

Owns the verb's flags, resolving `--project` and `--group` into one set of names before `publishSite` runs. `--group` keys a folder through `folderKey` in `src/shared/folders.ts`, which home reads too, and leaves archived projects out as home does.
