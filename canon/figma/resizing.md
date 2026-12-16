---
title: Resizing
description: Figma's corner and edge resize, flip past the opposite side, edge double-click Hug, Resize to fit, and rotation from a corner, beside Frameboard's
---

# Resizing

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`, apart from the four `v55.1-canvas-resize-rotate` shipped below. The operator's hand checks in Figma Design are dated where they settle what a page leaves open.

## Corner and edge resize

[Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) says to "hover over any corner of the layer's bounds" and "Click and drag to resize." to change both width and height, and the left or right bounds for width alone. Holding Shift locks the aspect ratio while the key is down.

- Frameboard: a corner or edge resizes the selected element, text taking the horizontal drag alone, and Shift holds a shape's or media's natural ratio
- Gap: none

## Flip past the opposite side

[Resize, rotate, and flip objects in FigJam](https://help.figma.com/hc/en-us/articles/1500006206242-Resize-rotate-and-flip-objects-in-FigJam) says "You can also flip shapes on the canvas by dragging any resize handle across the shape to flip it."

That page is FigJam's. The Figma Design page [Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) says "Use the right-click menu to apply a flip transformation, or the keyboard shortcuts", Shift+H and Shift+V, and states no flip by dragging.

- The operator measured on 2026-12-11 that Figma Design flips a layer when a handle crosses the opposite edge, and on 2026-12-16 that a text layer mirrors its letters the same way
- Frameboard: a corner or edge dragged past the opposite side sizes to the pointer's distance past it and writes the mirrored `scale` the Flip buttons write, in one undo step, through `flipResizeBox` in `src/client/board/geometry/resize.ts`
- Gap: none

## Edge double-click Hug

[Guide to auto layout in Figma](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout-in-Figma) says "Double-click the vertical or horizontal edge of an auto layout object's bounding box to set it to Hug contents."

- Frameboard: a double-click on an edge handle hugs that axis alone, on any element that takes a resize, and a corner's does nothing
- Gap: Figma names auto layout objects alone, and Frameboard hugs any element that takes a resize

## Resize to fit

[Frames in Figma Design](https://help.figma.com/hc/en-us/articles/360041539473-Frames-in-Figma-Design) says "You can resize a frame so that it shrinks or grows to fit its child objects." and "This will redraw the frame around the outermost bounds of the objects within it." Its key is Option Shift Command R on Mac and Alt Shift Control R on Windows.

- Frameboard: Resize to fit fits a selected element on both axes, shipped in #579, and a frame on both through `POST /api/frame/fit` to the outermost bounds of its children, freely placed ones included, keeping a shown device's width
- Gap: none

## Rotation from a corner

[Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) says "Hover just outside one of the layer's bounds until the icon appears." and "Click and drag to rotate your selection". It adds "Hold down Shift to snap rotation values to increments of 15." The page names the layer's bounds rather than a corner.

- Frameboard: a press 8 to 20 screen pixels outside a selected element's corner turns it about its center, Shift snapping to 15 degrees, and the size chip shows the angle
- Gap: Figma's zone runs along the bounds, while Frameboard's sits at the corners
