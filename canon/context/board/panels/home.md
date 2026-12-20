---
title: Home view
description: The home view's project cards and rows, its rail of boards, and the project actions it shares with the board
---

# Home view

## Overview

Owns where the developer picks a project or another board, being the home view, its board rail, and the project actions it shares with the board's header. The board screen around a project is in `canon/context/board/canvas/shell.md`, and the palette that also runs these actions in `canon/context/board/commands.md`.

## Layout

### `src/client/home/`

Owns the home view, every project a card or a list row, under a header with the layout switch, New project and New folder, the theme toggle, and Sort. A title renames through `POST /api/project/title`. Shift-click, Shift+Enter, Ctrl+A, and a card's checkbox or Space select within one list, which a filter, layout, or folder change clears.

- `thumbnails.ts` asks for the shown theme's stamps on mount, a theme flip, a reconnect, and a changed frame, and a card's box pulses grey until its capture loads, held still without one
- An `invalid-name` refusal stays inline under the rename field, and a board's New project goes home first, since leaving the board clears the state the add opens
- `roveFocus` reads the single-key switch itself and moves only within its own list, since a folder panel's keys bubble through its portal, and the focus actions stand down once anything holds focus
- `home.tsx` orders once, so the cards, the arrows, and the tab stop follow what is shown, an undated project sits last, and a tie falls to the name from A
- No pin reaches the board folder, so a second browser or an agent sees none, and sorting and pinning both work in a read-only tab

### `src/client/home/folders/`

Owns folders one level deep, each recorded by name in `board.json` and filled by the `group` key in `project.json`, so an empty one stays until it is ungrouped or deleted. A folder card draws a tab into the row gap, and `menu.tsx` offers Open, Rename, Ungroup, Pin, and Delete through the `folder.*` actions, and a list row's menu adds New project.

- `entries.ts` stands a folder where its first member would, an empty one where its name or the time it was made would, and either rises with the pinned when pinned or holding a pinned member
- Two groups differing only in case or trailing space read as one folder, and a rename refuses a name another folder holds in any case, since writing it would merge the two
- A grid folder card opens `panel.tsx` on its first card or New project, and a list row opens in place unless empty, after `title-click.ts` holds a name click 300ms so a double click renames instead
- Move to folder, `new-folder-dialog.tsx`, or a card dropped through `drop.ts` files a project, the drop hint sitting in a card's well clear of its name and below `sm` read by assistive tech alone
- A folder selects beside projects, standing for its members in every set act and the menu's count, and one `/api/folder/remove` call deletes folders and projects together, its toast naming each folder

### `src/client/home/rail/`

Owns the board rail beside home in a writing tab, listing every board the machine served as a 260px list or a 60px strip of initials, with Open folder and New board at its foot. A row whose folder lost its board starts nothing, offers Remove from list alone, and speaks its Folder not found before its folder, as a starting row does its state.

| Gesture on a row                   | Does                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------- |
| Press or Enter                     | Starts a stopped board through `POST /api/boards/start` and opens it   |
| Cmd or Ctrl with a press or Enter  | Opens it in a new tab, selecting nothing                               |
| Right-click, Shift+F10, or its `…` | Opens `board-menu.tsx`, the open board's without Open, Stop, or Remove |
| F2, or Rename in its menu          | Edits the name in place, a strip initial widening to the list first    |
| Shift-click or Shift+Enter         | Selects a range through `spanTo`, which the menu removes together      |
| Escape, or a plain press           | Clears the selection, as a reread dropping a selected row does         |

Five things hold beyond the gestures.

- The rail draws as the strip below `md` whatever was picked, where Rename steps aside, and `collapse.ts` remembers the pick per viewer in storage
- A reading tab draws no rail, since its routes list folders and start servers, so its header keeps the wordmark a writing tab's swaps for the board's name
- Open folder browses through `POST /api/boards/browse` and asks a board folder name only for a folder holding other files, and New board always asks one
- Inside the desktop app, whose user agent carries `FrameboardDesktop/`, Open folder and New board navigate to `/_desktop/pick/<kind>` for the app's own picker
- The list reads again when the tab regains focus, so another tab's start, stop, or rename shows, and `boardRename` in `recent.ts` holds a new name over a read landing before its write

### `src/client/projects/`

Owns the `project.*` actions, which act on home's focused card or the selection holding it, and on the board's open project, adding `nav.home` there. Rename, Duplicate, Pin, and Delete reach the palette only with a project to act on, named through `projectLabel` in `actions.ts`. A title's folder name folds marked letters in `folderName`.

- `nav.home` goes home on Alt+ArrowUp, Windows Explorer's up a level, since Cmd+ArrowUp resizes a frame
- `project.pin` toggles the pin through `src/client/home/pins.ts`, and the card menu reads Unpin on a pinned project
- A rename carries a pin to the project's new folder, through the tab that made it and the `renamed` message every tab hears, a delete drops it, and a duplicate starts unpinned
- A delete acts at once, a selection as one `refs` call and one undo step, under one toast whose Undo runs `edit.undo` and puts back the dropped pins
- That toast closes on the next history message after the delete's own, since the capped journal's counts cannot tell a later step apart and Undo would take that step back instead

## Gotchas

- wouter's `Link` returns on any modified click before calling `onClick`, so a card's Shift-click range lives in `onClickCapture`
- The action registry stands down inside a dialog, so home's Ctrl+A and Escape listen on the document to reach an open folder panel
- `HomeLoading` draws the rail before access answers when `rail/expect.ts` guesses the tab writes, so a tab whose key cookie was cleared shows the rail until access says it reads
- A built page paints `HomeLoading` from static pieces before the bundle, per `canon/context/board/canvas/shell.md`, and `e2e/shell/home.spec.ts` fails a shell that stops matching React's first frame
