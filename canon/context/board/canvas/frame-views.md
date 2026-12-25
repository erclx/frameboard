---
title: Frame views
description: How one frame draws on the canvas past its own box and through a reload, being its linked widths, its device body, its scroll rail, and the still kept over a reloading page
---

# Frame views

## Overview

Owns what the canvas draws around one frame beyond the frame itself, being the views at each linked width, the device body with its bar, and the rail of a scroll frame. It also owns what a frame shows while it reloads. The canvas, its modes, and the chrome around it sit in `canon/context/board/canvas/shell.md`.

## Layout

### `src/client/board/widths/`

Owns `linked-box.tsx`, the views of a frame at each width its entry lists, drawn after the frame in a row past its drawn box, so a drag carries them along.

- A linked box is a view and never a frame. `frameAt` and `framesIn` answer the frame for a point or marquee on one, and `pickAt` reads the frame's own box alone, so no element picks inside it
- It loads the frame's URL at the frame's reload version and theme, flips with it, and in Play takes the pointer while its frame is entered, binding Esc into its window
- Its label names its width and counts the findings tagged with that width, and `mountedRefs` tests `drawnExtent` so a frame and its row mount together
- `linkedBoxes` stands each body 80 px past the last, and `linkedDevice` names a body by the width while `showDevice` is on, a phone's page under its bar, so `linkedBar` adds the bar to a hugging height

### `src/client/board/device/`

Owns `bezel.tsx`, the body around a `device`, `page-colors.ts`, the fill its bar and strips paint, `poses.tsx`, a selected device's overlay bar, and `turn.ts`, Rotate. All read `src/shared/frame-device.ts`. A board point maps into a device's page through `pageBox`, but the frame and present overlay offset their iframe by `topInset` and `sideInset`.

- The body is a `box-shadow` spread that misses a square corner, so the page rounds to `pageCorners`, square where a status bar or side strip meets it, and other boxes to `screenCorners`
- `laptopParts` gives a laptop's chin and base and `bodyParts` each camera and tablet button, and the body scales with the canvas, its edge one screen pixel at any zoom, taking no pointer events
- The label, the open-alone link, and the rail stand past the border, a laptop's lid, the rail past a tablet's buttons through `railInset`, and the In frame tag below the body, a laptop's base
- Every geometry helper takes the `turn`, so a turned phone or foldable insets a `sideInset` strip on each side edge, and a turned foldable runs its fold across in `foldBand`
- Present and Play show a page-tall phone one screen tall through `shownBox`, centered by `bezelBox` and fit by `bezelReach`

### `src/client/board/scroll/`

Owns `rail.tsx`, the rail a frame `scrollsInBox` names draws in Edit, being a scroll frame or a turned fixed phone, 8px past its right edge, or past its device body, at a constant 6px, and `page.ts`, which reads and scrolls the page behind it.

- The rail draws inside the frame's box and each linked box, and only while the page is taller than its box and readable, so a page on another origin draws none
- A frame's rail shows on hover or selection, and a linked box's while its frame is selected, since the pointer marks the frame alone
- The scroll offset lives on the iframe's window and is never written to the layout or to undo

### `src/client/board/frame-still.ts`

Owns what a view shows while its page reloads, so no painted frame is empty. A new address loads in an iframe of its own, live at once, and the last painted page stays over it as a still. The canvas, linked widths, a component's main, and a slide all draw the pair through `page-iframes.tsx`.

- The live iframe comes first in the document, so each lookup of a frame's `iframe` finds it, and a lookup of every iframe leaves out `[data-still]`
- The still goes two paints after the page loads, 1 s after it announces its bytes, or 3 s after its address changed, and a slide's also waits on its step
- `hold-still` stops the old page's clips and shuts it to the board before any effect closes a request on it, since a close would show its hidden steps or its scrollbar
- The old iframe's hash is let go in the same commit, so what followed its page ends as it did when one iframe reloaded
- The live page is clear until the still goes, since a dimmed or see-through page would show both

## Gotchas

- A page moved before it announced its bytes is kept as no still, since `hold-still` cannot reach it, so its one iframe goes on to the new address
- Play keeps no still and reloads the one iframe, and neither iframe of a pair ever moves, since a moved one reloads
- A frame with clipping off paints elements past any edge in Edit from the PNG route, capped by `PAINTED_MAX`, and one in a previewed or linked box takes none
- A fold, a turn, or naming the foldable that widens a body pushes each frame to its right on its rows by the growth, in one write and undo step, and a shrink or a bare show pushes nothing
