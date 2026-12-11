---
title: Placing elements
description: The Text, Shape, and Image tools, where a new element lands in a frame, and the drop of an asset tile or an element dragged out
---

# Placing elements

## Overview

Owns dropping a new element into a frame, being the placement tools, the cues that show where it lands, a file placed from the project's assets, and an element dragged out of its frame.

Moving and resizing an element once placed is in `canon/context/board/canvas/hand-actions.md`, and the Position row that moves it in or out of the flow in `canon/context/board/panels/inspector/element.md`.

## Layout

### `src/client/board/place/`

Owns the Text, Shape, and Image tools, keys T, R, O, L, and Cmd+Shift+K, which drop one element at the gap `gap.ts` reads, and the drop of a tile or an element over bare canvas, which makes a frame, an element's through `POST /api/frames/extract` under its source's head and kit. `write.ts` posts a kind, never markup, then selects what landed.

- A point over a leaf, an inline element, text, an empty box, or an SVG takes its parent's gap beside it, but a Text nests in an empty `div` and a carried element in its middle half
- `placesFree` in `tool.ts` lands an element free and last at the point, unless its container is flex, grid, or a nesting shape, which centers a Text, and a Divider joins the flow
- `drop-line.tsx` marks the gap with a 2px blue line, never over a loading frame or a carried element's own spot, and gives way to `drop-ghost.tsx` over bare canvas or where a free click lands
- A placed Text opens as an empty `p`, read as text-only, under a bare caret, deleted left blank once the edit ends or the page leaves. A break is a newline, never a `<br>`, with `white-space: pre-line`
- `asset-size.ts` caps a file at its container and, placed free, at the frame past the point, and `asset-drop.ts` swallows a system file dropped on the hit layer so it never opens in place of the board

### `src/client/board/place/cross.ts`

Owns the drop of one element or several over another frame, which moves them into it through `POST /api/frames/move` with a `to`, in both frames' turns and as one undo step across both files. A claim on either frame or a lock on the target refuses it, with neither file written.

- A placed element lands where the drag drew it, joining the gap instead in a flex or grid container, and one in the flow lands at the gap
- The server's `edit/move.ts` writes the look the old frame's own sheets and inheritance gave the element as its style, and undoes what only the new frame's rules would add
- A rule inside a media, container, or supports query is left out, and so is a theme rule's other side, so a class drawn apart in dark keeps its light value

### `src/frame-bridge/preview-move.ts`

Owns the live reorder, moving a carried element among its siblings in the frame's own document while the drag is over its flex or grid parent. Nothing is written until the release, and Esc, Alt, or a refused drop puts it back.

- Every gap is read with the page put back in file order for that one task, since a gap read off the preview would chase the pointer
- `holdOrder` keeps each file index naming the same element while the preview has one out of place

### `src/client/board/place/write.ts`

Owns what each landing writes. `placeInFrame` lands a file at the center of one named frame's part in view, whatever is stacked above it, and answers null for a frame with no live page.
