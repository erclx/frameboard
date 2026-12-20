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

- A point over a leaf, an inline element, text, an empty box, or an SVG takes its parent's gap beside it, but a Text nests in an empty `div` and one carried out of flex or grid in its middle half
- `placesFree` in `src/shared/frame-bridge/gap.ts` lands an element free and last at the point, unless its container is flex, grid, or a nesting shape, which centers a Text. A Divider joins the flow.
- `drop-line.tsx` marks the gap with a 2px blue line, never over a loading frame, a carried element's own spot, or where it lands free, and gives way to `drop-ghost.tsx` on bare canvas or a free click
- A shape whose own style holds only the three centering declarations around one text in its flow reads as plain to the Text tool, so a second Text lands free, while any gap, direction, or wrap joins it
- `asset-size.ts` caps a file at its container and, placed free, at the frame past the point, and `asset-drop.ts` swallows a system file dropped on the hit layer so it never opens in place of the board

### `src/client/board/element/text-in-place.ts`

Its `editTextWhenShown` owns a placed Text from its insert to its first words, an empty `p` read as text-only. `src/frame-bridge/text-hint.ts` draws its hint on the live page alone, so no file, capture, or export holds one.

- A press in the inspector, or in a menu or picker it opened, trades the caret for the hint, which each reload draws again, and Enter in a field or a press on the Text brings the caret back
- Any other way out, Undo through `takeOut` too, deletes a blank one with the `centered` and `step` its insert answered
- The hint's margins give back the width it adds, so nothing beside the Text moves before its first letter
- `tool.ts` holds the size it starts at, 32 px, then the last `font-size` a hand edit landed in this tab, unless that is a token the project lacks
- A break is a newline, never a `<br>`, with `white-space: pre-line`

### `src/client/board/element/write-text.ts`

Owns what a text edit leaves in the file, from the caret and the Text field alike. An element left with no text is deleted, unless its live reading's `ownBox` says its tag, fill, or edge still draws, and an emptied run beside a child writes as it is.

### `src/server/history/stack.ts`

Owns how a placed Text's steps fold together, so an undo takes it out whole rather than emptying it. The undo stack itself is in `canon/context/board/commands.md`.

- `recordUnused` drops the placing step and the removal of a Text left blank, once the frame's bytes match what they were before it
- `recordWords` joins the first words to the placing step, with any styling between, so one undo takes the Text out whole. Any other edit between, or an agent's to its shape, keeps them apart.

### `src/frame-bridge/mirrored.ts`

Owns which axes a parent draws mirrored, every flip above counted and a half turn none. Such a parent counts `left` and `top` from its other side, so the axes ride as `mirrored` on a gap and on a placed element's offsets.

- `src/client/board/element/offsets.ts` is where the board adds a pointer's travel to offsets, so a new gesture goes through `carriedBy` or `redrawnAt` rather than adding its own
- `lift-at` answers a point for each side a container may count from, since only the drop knows which one takes the element
- The server's `edit/mirror.ts` writes or drops a text's own `scale` as an insert, a move, or a removed container changes its flips, off the file rather than the page, so a Layers drop reads the same

### `src/client/board/place/cross.ts`

Owns the drop of one element or several over another frame, which moves them into it through `POST /api/frames/move` with a `to`, in both frames' turns and as one undo step across both files. A claim on either frame or a lock on the target refuses it, with neither file written.

- An element lands where the drag drew it, placed or in the flow, joining the gap instead in a flex or grid container
- The server's `edit/move.ts` writes the look the old frame's own sheets and inheritance gave the element as its style, and undoes what only the new frame's rules would add
- A rule inside a media, container, or supports query is left out, and so is a theme rule's other side, so a class drawn apart in dark keeps its light value

### `src/frame-bridge/carry.ts`

Owns the free drag, lifting a carried element out of the flow under the pointer in the frame's own document, so its siblings close up as the drop will have them. `carriedAs` reads `free` in a parent with no flex or grid, `text` for part of a run of words, which no drag moves, and null where it reorders.

- A flex or grid child lifts too once the pointer leaves its container for a plain one or its frame
- The lift sets what a placement writes, then measures the shape and a probe beside it, so no margin, hugging line, or filtered ancestor moves it off the pointer
- `lift-at` answers where the drop stands it at the key's bytes, and null on others, so a page that reloaded during the drag writes nothing
- A component copy lifts `free` in a box `standCopy` gives it, its width pinned only where its main fills what holds it. One `canStand` refuses, such as a table row, is never lifted or placed.
- A drop's spot carries `pin`, which has `placeElement` write the drawn size over an `auto` or percentage rule, since either would count from the new parent

### `src/frame-bridge/preview-move.ts`

Owns the live reorder, moving a carried element among its siblings in the frame's own document while the drag is over its flex or grid parent. Nothing is written until the release, and Esc, Alt, or a refused drop puts it back.

- Every gap is read with the page put back in file order for that one task, since a gap read off the preview would chase the pointer
- `holdOrder` keeps each file index naming the same element while the preview has one out of place

### `src/client/board/place/write.ts`

Owns what each landing writes. `placeInFrame` lands a file at the center of one named frame's part in view, whatever is stacked above it, and answers null for a frame with no live page.

- `moveElement` sends one request, being `placeFree` in the plain parent the element keeps, the move route with a `spot` in one it enters, and the gap alone in flex or grid
- A hidden element is read with its own hiding off and put back in one task, so Absolute takes the place it shows at. Under a hidden parent `placeable` is false, and the press is refused.
- Remove container on a placed one sends where `unwrap-places` read each child, unturned, so they land free in the same write. In the flow, or under flex or grid, they join it.
