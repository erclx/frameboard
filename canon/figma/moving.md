---
title: Moving
description: Figma's drag, Alt drag duplicate, drop into another frame, reorder inside auto layout, Shift axis lock, and Alt distances, beside Frameboard's
---

# Moving

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`. A behavior no page states is marked as resting on use, and its lead sits in `leads.md`.

## Drag

[The difference between frames and groups](https://help.figma.com/hc/en-us/articles/360039832054-The-difference-between-frames-and-groups) says "Selecting and moving items within a Frame works exactly the same way as groups.", so a drag carries what a click selects.

- Frameboard: a drag carries the element its press picks
- Gap: none

## Alt drag duplicate

[Copy and paste objects](https://help.figma.com/hc/en-us/articles/4409078832791-Copy-and-paste-objects) says "You can click and drag a layer while holding this keyboard shortcut to duplicate it", naming Option on Mac and Alt on Windows.

- Frameboard: Alt down on a drag holds each original and draws its copy under the pointer, and the release lands one copy of each dragged frame or element as one undo step, shipped in #580 and #591
- Gap: none

## Drop into another frame

[Parent, child, and sibling relationships](https://help.figma.com/hc/en-us/articles/360039959014-Parent-child-and-sibling-relationships) says "If an object is smaller than a frame, we will make it a child of the frame". It adds "When moving an object out of a frame's bounds, hold the Space bar to keep an object within the current parent".

- Frameboard: a shape dropped over another frame on the page moves into that frame's file, carrying its look into its style, shipped in #591
- Gap: no key keeps a dragged element in its current frame, and no row carries one

## Reorder inside auto layout

[Use the horizontal and vertical flows in auto layout](https://help.figma.com/hc/en-us/articles/31289464393751-Use-the-horizontal-and-vertical-flows-in-auto-layout) lists "Click-and-drag the object to a new position." to reorder and "Drag the object outside of the auto layout frame" to remove a child.

- Frameboard: a canvas drag reorders an auto layout child live, shipped in #580, and one dragged out follows the pointer and lands Absolute where it is dropped, in one undo step
- Frameboard: a child of a container with no auto layout follows the pointer from the start and lands the same way, its siblings closing up
- Gap: Figma has no flow outside auto layout, while an agent's page has one, so a drag there takes the element out of it for good

## Shift axis lock

No help page read on 2026-12-12 states a Shift lock on a move. [Adjust alignment, rotation, position, and dimensions](https://help.figma.com/hc/en-us/articles/360039956914-Adjust-the-Position-or-Dimensions-of-layers) gives Shift to arrow nudges alone. It says "The arrow keys will use your small nudge settings, hold down Shift to use the big nudge settings instead."

- Frameboard: Shift down on a frame, a placed element, one that follows the pointer, or a group locks the drag to an axis or 45 degrees, shipped in #591
- Gap: none in Frameboard, and no row carries the unsourced Figma side, which `leads.md` lists

## Alt distances

[Measure distances between layers](https://help.figma.com/hc/en-us/articles/360039956974-Measure-distances-between-layers) says to select the first object, hold Option on Mac or Alt on Windows, and hover the second. Then "Figma will display a red line between the two objects, as well as horizontal and vertical measurements." Nested layers take Command and Option on Mac, or Control and Alt on Windows.

- Frameboard: with one element selected, Alt over another draws a guide line and its px number for each gap, or each inset when one holds the other, shipped in #595
