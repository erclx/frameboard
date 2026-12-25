---
title: Hand actions
description: Selection, hide and lock, arranging and snapping, copying a frame as an image, right-click menus, and the keys behind each
---

# Hand actions

## Overview

Owns what the developer does to frames by hand outside the inspector, being selection, hide and lock, arranging, copying, the right-click menus, and the key or drag behind each. The history undo and redo read is in `canon/context/board/commands.md`.

A gesture change reads `canon/figma/index.md` first, the record of Figma's documented behavior beside Frameboard's.

## Layout

### `src/client/board/element/`

Owns picking, walking, and outlining elements, with the board's `selection.ts`. A click picks the frame's own child or the child of the nearest ancestor it shares with a held element, Ctrl-click (Cmd on macOS) the deepest, a double-click one level below, and Shift-click or a marquee several. Selecting writes nothing.

- A selection holds the hash the frame rendered, and a reload showing other bytes drops it to the frame unless the board's own edit or undo left those bytes or is still in flight
- An undo or redo keeps the element only while the tree at the answered hash matches the picked one in each index, parent, tag, and every name but its own
- A move key reads the tree inside the frame's turn rather than at the press, and an element edit holds the turn until Layers reads the bytes it answered
- `held.ts` keeps a released outline where the last drag step drew the element until the frame measures it at the answered hash, so no frame between the two draws none
- `focusOnBoard()` gates the walks and exempts a note pin, a note card, a media bar, and any `data-label-control`, so Tab there moves focus natively

### `src/client/board/element/overlay.tsx`

Draws the selection, the hover line, ghosts, the media bar, and a dotted line on the container holding the selection, at the selection's own offset so its solid line covers an edge they share.

- `useHolder` in `tree.ts` names that container, null for the frame, whose dashed line in `geometry/overlay.tsx` draws only then
- `useDrawnMeasure` holds the last outline through a write `carryKey` records, until the new page is measured with no still over it. A batch or an undo records none, so its outline blanks.
- The dotted line stands aside while a drag runs and while a hover outlines or dots that container itself

### `src/client/board/selection.ts`

Keeps a press on its element while an earlier write is out, by recording each write that moved no index, so `followInPlace` moves a selection to the bytes the page shows.

- `element/resize.ts` holds where a release left a placed element until its frame measures it there, so a second drag pressed at once starts from the drop
- `landedKey` in `inspector/element/write.ts` sends a drag's release from those bytes, since the drag began at older ones
- `element/through-reload.ts` asks a frame again once its reload is over, since a page going takes the question with it
- `deleteElements` in `place/write.ts` keeps an element picked while it was out, at the index the deletion left
- `element/text-in-place.ts` ends an open text once its page goes or its iframe leaves, since the page's own last word has no sender to check

### `src/client/board/menus/`

Owns the right-click menus on a frame, a section's name, the selected element, empty canvas, a page or layers row, empty list space, and an Assets tile, each item an action, greyed while disabled. The Element menu leads with Use auto layout for several and ends with four restack items, never writing `z-index`, then Delete.

- A right-click selects what it lands on first, so an item acts the way its key does, a section's name winning over a frame under it and a frame or section already selected keeping its selection
- Paste here, New frame here, and both Add a note rows act at the right-clicked point, and a layers row shares the canvas's Frame, Section, and Element items less Add a note, having no point
- A page row's menu moves the canvas to that page first, since the `page.*` actions act on the page shown, and Move up and Move down grey at the ends
- Flip to light or Flip to dark ends every selected frame in the theme opposite the right-clicked one, lasting until reload and writing nothing
- The menu key and Shift+F10 open a row's menu with focus inside, and a Ctrl-press the gestures keep for snapping opens none

### `src/client/board/structure/`

Owns the frame structure actions, being rename, duplicate, delete, hide, lock, copy, cut, and paste, and the Frame tool. Copy, cut, and Copy as PNG toast once they land, and a hand-placed frame keeps the size picked or drawn and hugs neither axis, while an agent's `frame add --size` still hugs its height.

- Each acts in Edit while the tab may write, on the frames selected on the canvas's page, and none acts while an element is selected, so Backspace never deletes a frame
- Delete and cut stay disabled while a selected frame is locked, and the server refuses both with `frame-locked` if sent anyway
- The server holds the clipboard in memory, so a paste never reads the source and a restart empties it, and Paste stays disabled until a copy and once the socket drops
- A cut is a copy and a delete in one undo step
- A paste lands on the canvas's page under the next free name, and a paste or duplicate given no point slides right as one group past every frame there, hidden ones included

### `src/client/board/element/actions.ts`

Ctrl+D, C, X, and V on a selected element run `element.duplicate`, `element.copy`, `element.cut`, and `element.paste` from `element/actions.ts`, each sharing its key with the frame action that stands aside. One clipboard holds frames or elements, each copy or cut replacing the other kind, so Ctrl+V pastes what was copied last.

- Ctrl+D lands the copies in one undo step, an in-flow one right after its original and a placed one at its own offsets, stacked last in the parent
- `duplicateElements` in `place/write.ts` keeps the last copies in tab memory, so Ctrl+D on moved copies repeats the step, and a selection off them, as a delete or an insert leaves, drops it
- Ctrl+V lands after the selected element or last in the one selected frame's body, pinning the look the frame held at the copy gave each element
- A cut is a hold and a delete in one undo step, and a paste into a claimed frame refuses with the claim toast
- Every write refuses a locked element or a part of a component copy, and the paste a frame of another project

### `src/client/board/geometry/`

Owns turning pointer and keys into frame boxes apart from pan and zoom, with `gestures.ts` binding `d3-drag`, `draw.ts` drawing the overlay, pure `snap.ts`, `resize.ts`, and `hit.ts`, and `write.ts` sending every box through `POST /api/frames/boxes`. A press while an inspector field has focus blurs and applies it, then picks as any press does.

- A frame snaps to other frames' edges and centers unless Ctrl is held, and a box edit on a held frame waits for the claim, then goes with the first `expected` it started from
- A click on a frame's white space clears the selection once the frame's tree vouches for it, or keeps it when leaving a field. An empty frame or one with a refused tree selects from inside.
- The chip takes no pointer, so its controls carry `data-label-control` for the gestures to click on release, and a drag's readout goes into `[data-move-chip]`
- `section-gestures.ts` moves every selected section with its frames and scales the boxes alone from a corner, a crossed frame joining or leaving by its center, and a refused write puts each box back

### `src/client/board/geometry/gestures.ts`

Owns what a drag reads while it runs, following Alt, Shift, and Ctrl the moment each goes down or up rather than at the next move.

- Alt down on an element drag holds each original and draws its copy's picture under the pointer, and letting go of Alt moves the element again
- An Alt release lands one copy of each dragged frame or element as one undo step, never of a locked one, a part of a component copy, or into another frame
- Shift down on a frame, a placed element, one carried free, or a group locks the drag to an axis or 45 degrees, with no snap to pull it off
- Esc during any drag puts everything back and writes nothing, and a cancelled resize redraws from its start boxes, since `drawRest` clears only a move's transform
- A handle dragged past the opposite side flips the element as `scale`, an edge's double-click hugs that axis, and a press 8 to 20 screen px past a corner turns it, Shift snapping to 15 degrees

### `src/client/board/preview/`

Owns the width a frame is previewed at, held in this tab's memory alone, so a reload drops it and nothing reaches the server, the history, or the hug step. The palette carries a preview at each preset and End preview, keeping a width already in the preset's range.

- The iframe keeps its `src` and reflows at the new width, so its animation, media queries, and element selection read the live page
- A frame hugging its height takes its content's height at the previewed width, while a page sized off the viewport keeps its stored height
- A frame the board stops showing, deleted, hidden, or moved to another page, drops its preview
- A frame draws at its pending box, where every press, hover, pick, note, and right-click hits it, and its label keeps the stored width
- `withPending` in `geometry/write.ts` hands every gesture the stored and pending boxes alone, and a box write ends the preview of each frame it names

## Gotchas

- A frame's hide and lock are flags in the page's layout and never write into the frame, so neither binds the agent, whose writes the claim and the file hash govern
- A hidden frame leaves the canvas and composite captures but stays in the layers panel, and a locked one still selects from there
- An element's hide and lock are written on it, and every canvas press and nudge passes over a locked one, a pick landing on what sits behind it while a note still pins on it
- A drag carries the element its press picks, a corner or edge resizes it, and a double-clicked model turns. A frame moves from its label strip, its bare `body` marqueeing only once selected.
- A hand box write sends the boxes the gesture started from, and the server refuses the whole write with `stale-layout` when an agent moved a frame since, or `frame-locked` for a locked one
