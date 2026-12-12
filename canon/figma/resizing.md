---
title: Resizing
description: Figma's corner and edge resize, flip past the opposite side, edge double-click Hug, Resize to fit, and rotation from a corner, beside Frameboard's
---

# Resizing

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`. The operator's hand checks in Figma Design are dated where they settle what a page leaves open.

## Corner and edge resize

[Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) says to "hover over any corner of the layer's bounds" and "Click and drag to resize." to change both width and height, and the left or right bounds for width alone. Holding Shift locks the aspect ratio while the key is down.

- Frameboard: a corner or edge resizes the selected element, text taking the horizontal drag alone, and Shift holds a shape's or media's natural ratio
- Gap: none

## Flip past the opposite side

[Resize, rotate, and flip objects in FigJam](https://help.figma.com/hc/en-us/articles/1500006206242-Resize-rotate-and-flip-objects-in-FigJam) says "You can also flip shapes on the canvas by dragging any resize handle across the shape to flip it."

That page is FigJam's. The Figma Design page [Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) says "Use the right-click menu to apply a flip transformation, or the keyboard shortcuts", Shift+H and Shift+V, and states no flip by dragging.

- The operator measured on 2026-12-11 that Figma Design flips a layer when a handle crosses the opposite edge
- Frameboard: the drag clamps to 1 px in `resizeBox` in `src/client/board/geometry/resize.ts`, and Flip horizontal and Flip vertical sit in the inspector
- Gap: carried by `v55.1-canvas-resize-rotate`

## Edge double-click Hug

[Guide to auto layout in Figma](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout-in-Figma) says "Double-click the vertical or horizontal edge of an auto layout object's bounding box to set it to Hug contents."

- Frameboard: W and H each offer Hug from their own menu, and an edge double-click does nothing
- Gap: carried by `v55.1-canvas-resize-rotate`

## Resize to fit

[Frames in Figma Design](https://help.figma.com/hc/en-us/articles/360041539473-Frames-in-Figma-Design) says "You can resize a frame so that it shrinks or grows to fit its child objects." and "This will redraw the frame around the outermost bounds of the objects within it." Its key is Option Shift Command R on Mac and Alt Shift Control R on Windows.

- Frameboard: Resize to fit fits a selected element on both axes, shipped in #579, and a frame's Fit covers its height alone
- Gap: a frame's width fit, carried by `v55.1-canvas-resize-rotate`

## Rotation from a corner

[Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) says "Hover just outside one of the layer's bounds until the icon appears." and "Click and drag to rotate your selection". It adds "Hold down Shift to snap rotation values to increments of 15." The page names the layer's bounds rather than a corner.

- Frameboard: rotation is set in the inspector, a double-clicked 3D model turns on the canvas, and no pointer outside a selected element rotates it
- Gap: carried by `v55.1-canvas-resize-rotate`
