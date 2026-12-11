---
title: Assets tab
description: The left panel's Assets tab, its file tiles and tile menu, and the dialog that finds or generates an image or a 3D model
---

# Assets tab

## Overview

Owns the left panel's Assets tab, being the project's files as tiles, the tile menu's rename, replace, and delete, and the one dialog its Find and Generate buttons open. The panel around the tab is in `canon/context/board/panels/left-panel.md`, and the server side of finding and generating in `canon/context/agent/sourcing.md`.

## Layout

### `src/client/board/assets/`

Owns the Assets tab, whose `Find…` and `Generate…` buttons sit in `tab.tsx` over Files. Files in `files.tsx` tiles the project's `assets/` files by folder through `groups.ts`, less the viewer runtime frames load, under a name search and kind chips, folding each kit and installed font into one line pointing at the Theme tab.

- Root files come first, a folder's group collapses from its heading, a chip with no files hides, and a tile reads `Unused` for a file no frame links
- A tile click copies `../assets/<path>`, each segment encoded, and the tile's size stays in its accessible name
- A drop or the header's `+` picker posts through `writeBoard`, refusals show inline under the drop hint, and a read-only tab says why and adds nothing
- A tile's menu opens from a right-click or a writing tab's ⋯, which returns focus if nothing it opened took it, and offers `placeAtCenter` and Show frames using it, or Copy path alone when read-only
- Rename edits the stem in `RenameField`, Replace file… bumps the tile's `?v=` so its thumbnail reloads, and Delete asks first only for a file some frame links

### `src/client/board/assets/sourcing-dialog.tsx`

Owns the one dialog both buttons open, on the shell in `src/client/board/chrome/wide-dialog.tsx` that the Theme dialog shares, while `open-dialog.ts` holds whether it is open, on which view, and the two palette commands.

- `preview.tsx` shows the picked result with Save and Insert, landing in the one selected frame while part of it is in view, else the canvas, as `src/client/board/place/write.ts` lands it
- An insert holds the dialog open until it lands, a refusal shows beside its buttons, and a project switch closes the dialog at once, so a refusal after that toasts

### `src/client/board/assets/find/`

Owns Find, searching Openverse's images or Poly Haven's CC0 models, picked in the kind menu, and a model saves as one 1k GLB. A newer search aborts the older. `saveStore` in `../sourcing.ts` keys each save by project, kind, and source id, so Save and Insert of one result land one file.

- `search-store.ts` holds each project's query, kind, license choice, last search, and pick, so Find returns as it was left and a reload starts it empty
- `picture.tsx` loads a thumbnail straight from its source, over http or https alone, then an SVG's original, then names the file type and source, since a photo's original can be many megabytes

### `src/client/board/assets/generate/`

Owns Generate, which shows the provider and its price from `GET sourcing/provider` before anything runs, so one press is the consent. The button holds while a run is out, and `run-store.ts` keeps each project's prompt, run, and pictures, so a run that spent outlives the dialog.

## Gotchas

- Each asset write from the tile menu is one undo step. Rename and delete carry the license file, and replace takes it out, since the license named the bytes it replaced.
- A rename rewrites the loads in each linking frame's own file through `src/server/board/asset-links.ts`, and refuses `asset-held` while a session holds one of those frames.
- An element whose load a rename moved takes the new file name as its `data-name` only while that name is still the old file's, so a name set by hand stays.
- A link in a linked sheet or a script string is not a load the rename sees, so it breaks for the link check to report.
