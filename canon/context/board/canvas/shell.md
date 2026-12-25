---
title: Board shell
description: The board screen and canvas, Edit and Play, the panels, sections, and the toolbar
---

# Board shell

## Overview

Owns the browser app around the frames, being the board screen and canvas, sections, and the toolbar. Its look belongs to `canon/DESIGN.md`.

The rest of the app sits in its own entries:

- How a frame draws past its box in `canon/context/board/canvas/frame-views.md`, playback in `canon/context/board/canvas/playback.md`, and placing in `canon/context/board/canvas/placing.md`
- The left panel in `canon/context/board/panels/left-panel.md` and the home view in `canon/context/board/panels/home.md`
- Commands in `canon/context/board/commands.md`, agent work in `canon/context/board/agent-work.md`, and the server in `canon/context/server/board.md`

## Layout

### `src/client/board/`

Owns the board screen and canvas, with `mode.ts` holding Edit, Play, the tool, Hide UI, and the main view, and `view.ts` the view controller. It covers the Frame tool, culling frames past one viewport, the loading shell in `loading.tsx`, and each frame's label with its theme chips, open-alone link, and its crowding and folding in `label-room.ts`.

- The layer carries `data-staging` until its last kept frame is live, and a harness reads the layer whose `checkVisibility()` passes, since two `[data-layer]` stand until the drop
- A page switch keeps the page left behind under a hidden React `Activity` until the new canvas calls `onLive`, so a quick return reveals its frames loaded
- `screen.tsx` holds one page at most and appends a new canvas after the held one, since moving an iframe's node reloads it
- The loading shell and the board both read `panels.ts` and `mode.ts`, since a width or Hide UI read differently jumps the page on arrival. Its menus stay shut, since the swap remounts the chrome.
- A label strip double-click opens `LabelRename` in the notes layer, since the hit layer would take the caret's click, and it skips a `[data-label-control]`

### `src/client/board/sections/`

Owns a page's sections on the canvas, apart from `left-panel/section.tsx`, the panel's heading. A frame label that would cross its section's edge folds into the section's strip with the findings badge, which the zoom handler publishes per section through `folds.ts`.

- `box.tsx` draws each section under every frame as a faint plate, its name on a strip above the edge that covers any frame it crosses, and Edit dims a muted one's frames
- The strip is the box's one handle, taking a press, hover, or double-click ahead of what it covers, and the rest of the plate is bare canvas to a press, so a marquee across a section stays free
- `actions.ts` registers Wrap in section on `$mod+Alt+KeyG`, rename on F2, delete on Delete, the arrow nudges, and the Section tool
- A wrap pads each selected frame's drawn extent, device body and linked widths included, by 40, with 200 on top. Delete keeps every frame.
- The Section tool, Shift+S, draws a section at a dragged box or at 800 by 600 on a click, then selects it and returns to Move

### `src/client/board/chrome/`

Owns what floats over the canvas, being the toolbar, the Play banner, the Hide UI pills, the zoom control, and the avatar menu. The toolbar floats bottom center on the canvas column and publishes its top edge as `--toast-lift`, so the toast stack sits above it and layers over a dialog's overlay.

- The Move, Frame, and Shape buttons show the tool chosen last, Hand, Section, or a shape, and each caret opens its tools, keys V and H, F and Shift+S, and R, O, and L
- The Hide UI pill renders the header's own `ProjectTitle` after the way home, and a narrow window trades its Show UI for one sheet button per panel
- A primary drag on the canvas pans under the Hand tool, or under any tool while Space is held outside a field, a button, a menu, or a dialog
- `toolbar-stage.ts` picks one of five stages from the column's width, never the window's, and below 601 px Undo, Redo, Zoom to fit, and the theme toggle fold into `more-menu.tsx`
- The stages hold widths measured on the bundled Geist faces, so a new control or a face swap means re-measuring, which the clip test in `toolbar.test.tsx` catches

### `src/client/`

Owns the app shell and the controls around the canvas.

- The inspector header shows the zoom level and zoom menu, beside an avatar with the initials of the name that signs notes, which a writing tab edits in place from the avatar menu's name row
- Both side panels resize by dragging from 200 to 400px, default 240, remember their width, and reset on a double-click
- Hide UI, by Cmd+\ or a button, hides both panels with frames held still, keeping two pills and the toolbar, and under 1024 px one panel opens at a time over an inert canvas as `chrome/panel-sheet.tsx`
- `focus/pointer-mark.ts` marks a control focused after a pointer press, cleared on blur and never set on a field that takes typing, and `styles.css` skips a marked one in its `focus-visible` variant
- `Geist Fallback` in `styles.css` is Arial sized per weight to Geist's widths on the chrome's own words, holding the first paint's layout until Geist lands, so a face swap means measuring them again

### `src/client/lib/`

Owns `cn.ts`, the one import of `cn`, which registers the `--text-*` steps as font sizes, checked against `styles.css` by `cn.test.ts`.

### `src/client/access/`

Owns what a tab shows about its write access, mirroring `src/server/access/`.

- The View only pill takes the Reconnecting pill's slot once the server answers that the tab reads, below the pills in a narrow window, and Play hides it on the board
- The inspector opens on one View only line in the same state, read through `view-only.ts`, so neither shows before the first answer
- Where the server offers it, both hold an Edit button in place of the command, and `edit-access.tsx` confirms once, posts the grant, and reloads the tab
- `expired-link.ts` reads the redeem route's `link=expired` flag, strips it once access is answered, and raises a toast that stays until dismissed in a reading tab, with that button if offered

### `src/client/shell/`

Owns the home shell a built page paints before its script runs, so a board switch lands on the rail and header rather than an empty page.

- `render.tsx` draws the loading home's pieces from its own components, and `scripts/build-shell.ts` writes them as data into one inline script in the head, ahead of the stylesheet
- `fill.ts` draws as the parser inserts `#root`, on `/` outside a published copy, picking the rail or strip, layout, count, and sort, and filling the rows from the carried list
- It also stores the carried rail, layout, and single-key choices before any module reads them, while the head script keeps the theme alone
- `frame.ts` holds the app's outer box and icon stroke, which the shell and `app.tsx` both draw
- The dev server serves the source page, which holds only the slot, so neither the shell nor the carried choices land there

### Other folders

The favicon files sit beside the app.

- `src/client/public/` owns the files served at the site root, being the favicon set rendered from `icon.svg`
- `src/client/title/` owns the tab title, `(3) landing-v2 · Frameboard`, counting each unseen agent change and note reply on the board, whichever project is open

## Gotchas

- A frame's script reaches neither `parent.document` nor the board's `/api/`, since frames load from the port in `canon/context/board/canvas/frame-origin.md`
- Pan and zoom write the transform from the `d3-zoom` handler, rendering nothing, and `--zoom` on a zoom's first step, then each 100 ms or past 50% drift, which `canvasView.onZoomWritten` reports
- A plain wheel pans and a `ctrlKey` wheel zooms, never the browser, as `holdBrowserZoom` cancels it on every board route. A surface marked `data-keeps-wheel` keeps its own, bar a pan under way. A notch of 50 pixels or a line pans over 120 ms, so a unit test polls.
- Edit's hit layer takes every press for the gestures but one in text open for typing, which the canvas cancels to move its caret. Play's shield takes the pointer everywhere but the entered frame.
- A text step sets its weight as well as its size, so `text-label` draws at 600 unless a `font-*` class beside it says otherwise
