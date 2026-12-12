---
title: Auto layout
description: Figma's Hug contents, Fill container, Ignore auto layout, removing a child, and ungrouping, beside Frameboard's
---

# Auto layout

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`. Frameboard calls an auto layout frame a container.

## Hug contents

[Guide to auto layout in Figma](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout-in-Figma) says to "Use hug contents on any auto layout frame, so it keeps the smallest possible dimensions around its child objects". Its table reads "Object resizes based on its child objects".

- Frameboard: W and H each offer Hug from their own menu, which clears the size that fixed that axis
- Gap: none

## Fill container

The same guide says "Layers set to Fill container stretches to occupy all available space in their parent frame". Its note adds "If any child objects within an auto layout frame are set to Fill container, the parent frame will no longer hug contents and become Fixed".

- Frameboard: Fill shows in the W and H menus only under a flex parent, as Figma offers it only inside auto layout
- Gap: Fill writes on the child alone, per `src/client/board/inspector/element/size-declarations.ts`, so a Hug container stays Hug where Figma's turns Fixed, and no row carries it

## Ignore auto layout

The same guide says "An object with Ignore auto layout enabled is excluded from an auto layout flow while keeping it in the auto layout frame." and "Objects with ignore auto layout enabled are treated as objects in a regular frame." It states nothing about a Hug parent when a child leaves the flow.

- Frameboard: Absolute in Position takes a child out of the flow and In flow puts it back, the container hugging again within one tab, shipped in #580
- Gap: a container frozen before a reload stays Fixed, carried by `v55.2-auto-layout-canvas`, which follows the guide's documented exclusion

## Removing a child

[Use the horizontal and vertical flows in auto layout](https://help.figma.com/hc/en-us/articles/31289464393751-Use-the-horizontal-and-vertical-flows-in-auto-layout) lists "Drag the object outside of the auto layout frame" and "Select the object and press the Delete or Backspace key" to remove a child. It lists "Click and drag an object over an auto layout frame." to add one.

- Frameboard: a canvas drag takes a child out or drops it into another container, and a Layers row drops onto a container's middle, shipped in #580 and #591
- Gap: none

## Ungrouping

[Frames in Figma Design](https://help.figma.com/hc/en-us/articles/360041539473-Frames-in-Figma-Design) says "To ungroup a frame, select the frame and press", naming Command Shift G or Command Delete on Mac, and Control Shift G or Control Backspace on Windows.

- Frameboard: Remove container on Ctrl+Shift+G, Cmd on macOS, leaves the children in the container's parent, shipped in #580
- Gap: Ctrl+Backspace does not remove a container, and no row carries it
