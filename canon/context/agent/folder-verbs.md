---
title: Folder verbs
description: The frame, page, project, and kit verbs that add, rename, move, file, and delete what the board folder holds
---

# Folder verbs

## Overview

Owns the verbs that reshape the board folder rather than one element in it, being the frame and page verbs, the project verbs, and the kit verbs. The conventions every verb shares are in `canon/context/agent/cli.md`, and the folder model they write in `canon/context/content/model.md`.

## Layout

### `src/cli/commands/frame.ts`

Owns the frame verbs, `page.ts` reshaping pages the same way, both adding, duplicating, renaming, moving, and deleting, with the size, scroll, widths, device, and transition flags `frameboard docs` lists. `move --x --y` and `frame kit` write `layout.json` alone, so neither collides with an agent rewriting the file.

- `frame add` with no size, reserved box, or entry takes a trailing `-<px>` a size names as its width with the device on, through `onNamedWidth`, which the board's route never passes
- `frame fit` sets height only, reading at the layout width and that width's preset height or 900, never the frame's own, and ignores what a cropping ancestor hides
- `frame fit` refuses `fit-unbounded` for content sized off the viewport, like `100vh`, a block reset on `resize`, or one set once from `innerHeight`
- `frame fit` refuses `fit-scroll`, exit 10, on a `scroll` frame before the browser launches, while the board's Height row fits one by clearing `scroll`
- `frame fit` measures each linked width at its reference height and writes that height, with a shown phone's bar, beside the frame's, and reports content wider than the frame rather than widening it

### `src/cli/commands/project.ts`

Owns the project verbs, being add, rename, title, delete, the two filing verbs, and tokens. A project takes no duplicate or move from the CLI.

- `project group` and `project archive` file one project through `fileProjects`, the writer behind the board's filing routes, so the lock, the Edited time, and every other `project.json` key hold
- Unlike those routes, the verbs neither refuse a project another session holds nor journal the filing for undo
- `group` refuses a blank folder as `invalid-name`, since the writer reads one as a clear, and a call giving both or neither of a folder and `--clear` as `usage`
- `project title <name> <title>` sets a title in any characters through `retitleProject` and moves the folder to the name made from it, so the ref an agent passes next is the record's `name`
- `project tokens` writes a starter token sheet, and exits 4 with `tokens-exist` rather than write under a sheet that already reaches the project

### `src/cli/commands/kit.ts`

Owns `kit list`, `kit add`, `kit remove`, and `kit save`, over the same `src/server/kits/` the board's routes call, writing with no journal the way the other verbs do.

- `kit add <project> <kit>` takes a name `kit list` answers, and `--from <folder>` a kit folder resolved against the working folder in its place, refusing `usage` for both or neither
- `kit add` exits 4 with `name-taken` over a held kit, and `--replace` swaps in the copy under the held name, writing no `layout.json`, or adds the kit where none is held
- `kit remove <project> <kit>` answers the frames it cleared, and exits 3 with `kit-not-found` for a kit the project lacks
