---
title: Left panel
description: The left panel's header, its Design and Theme tabs, the page and layers lists, find, and the first-run guide
---

# Left panel

## Overview

Owns the board's left side, being the project header, the page list, the layers tree, the Theme tab with its dialog, and the first-run guide a new board shows. It also owns find, which takes the panel's place under Cmd+F. Each tab's lists or body scroll under the project name and the tabs.

The Assets tab, with its Find and Generate dialog, is in `canon/context/board/panels/assets.md`.

## Layout

### `src/client/board/left-panel/`

Owns the left panel, being `project-header.tsx` with the way home, the name, and Hide UI, Design's pages over a layers tree, each filtering, `tab-store.ts` holding the tab, open rows, and split, Theme in `theme/`, Assets, and `page-actions.ts` for `page.*`. The name renames on a click, keeping the open tab, and its chevron opens the project menu.

- `board/frame-order.ts` holds the section grouping the rows draw, apart from the canvas order the selection chip's count and the Tab step read
- A row restacks within its own group, never into or out of a section, landing at the page-wide index beside the frame it drops by
- A canvas click waits out `REVEAL_DELAY_MS` before it centers a frame, since a travel would move the point a double-click picks at
- The reveal reports as a hand move, so it stops Follow, and a row click fits a frame larger than the view where a canvas click never does
- An element row's F2 stops at the row, and a drag lands it among its siblings, last inside a container row's middle, or after its parent from near a last child's bottom edge, left of its icon

### `src/client/board/left-panel/theme/`

Owns the Theme tab's four cards over `Edit theme…`, and the dialog they open, which lists six sections as vertical tabs and shows one. `tab.tsx` reads the fonts and the tokens once for both, and is keyed by project.

- `dialog-store.ts` holds the dialog's section and opener, and Ask the agent clears the opener so the note's composer keeps the focus
- `token-writer.ts` queues the token edits and holds each sheet's landed hash in the tab, since a section unmounts as another shows
- A field's Esc stops at the field and an open color picker's at its swatch, and `NumberField` and a confirmed removal hand the focus to the dialog around them

### `src/client/board/find/`

Owns find, being the panel Cmd+F puts in place of the left panel's tabs under the same header, its query, and the pick, which change together.

- `GET /api/find` searches the frame files through `src/server/edit/find.ts`, so a culled frame is found, matching frame names, element names, and each element's own text
- A hidden frame is left out, and an element named by its own text hits as text alone, so it is listed once
- Hits group by page, the page on the canvas when they arrived first, and a pick runs `board/jump.ts`, shared with the palette, selecting by the index and hash the search read
- The field owns Esc, since the registry skips keys typed in a field, and Cmd+F turns Hide UI off
- A hit draws the glyph its Layers row draws, read from the frame's cached tree at the hash the search read, and a frame hit draws the Frame `#`

### `src/client/board/guide/`

Owns the first-run guide, the card a new board's empty page shows, asking for a project name, a first frame size, and who draws the first frame. The agent choice writes no frame and names the folder to open Claude Code in, being the parent of `.frameboard/`.

- `untouched.ts` holds while the board is the start project alone with its one empty start page and the tab writes, so nothing on disk records the guide
- `state.ts` keeps the step in the tab, so it outlives the canvas a rename remounts, and Skip or Finish ends it until reload
- A tab `main.tsx` booted on `/` lands on the start page once per tab while the board is untouched, and home renders nothing until access is known
- A switch from another board boots on `/?landing=home`, which skips that landing, and `main.tsx` drops the flag from the address
- Each answer goes through a write the board already makes, so Undo takes each back, and Finish writes the frame and fits the view to it

## Gotchas

- An element row's eye and lock write onto the element through `src/client/board/element/flags.ts`, where a frame row's, drawn by the same `row-flags.tsx`, write `layout.json`
