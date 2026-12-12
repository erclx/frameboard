---
title: Selection
description: Figma's click depth, double-click and Enter, Shift+Enter, Tab between siblings, deep select, hover, and frame body drag, beside Frameboard's
---

# Selection

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`. The operator's hand checks in Figma Design are dated where they settle what a page leaves open.

## Click depth

A click lands on the parent first. [Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says "When you click on an object that is part of a group or frame, we'll select the parent by default." [The difference between frames and groups](https://help.figma.com/hc/en-us/articles/360039832054-The-difference-between-frames-and-groups) adds "Selecting and moving items within a Frame works exactly the same way as groups."

- The operator measured on 2026-12-11 that a click inside a top-level frame picks the frame's direct child, and the next click on a sibling stays at that depth
- Frameboard: a click picks the frame's own child or a held element's sibling, shipped in #585 and #590
- Gap: none

## Double-click and Enter

[Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says "Double-click on the object - or press the enter key - to select one level of nesting down." Its tip lists "Select Parent shift enter", "Select Next Sibling tab", and "Select Previous Sibling shift tab".

- The operator measured on 2026-12-11 that a double-click on selected text enters editing
- Frameboard: a double-click and Enter step one level, Shift+Enter selects the parent, and Tab and Shift+Tab walk siblings, wrapping at either end
- Gap: none

## Deep select

[Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says "Hold down the modifier key to select the top-level frame or a nested layer or object by clicking it on the canvas." It names Command on Mac and Control on Windows.

- Frameboard: Ctrl and click picks the deepest element, Cmd on macOS, shipped in #580
- Gap: none

## Hover

[Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says "If you hover over the layer in the panel, a blue box will highlight that layer's location on the canvas." The page states nothing about hovering on the canvas itself.

- The operator measured on 2026-12-11 that hovering an auto layout frame inside a top-level frame outlines that auto layout frame
- Frameboard: a Layers row hover outlines its element, shipped in #588, and a canvas hover outlines what a click would pick, shipped in #590
- Gap: outlines on a hovered container's children, carried by `v55.2-auto-layout-canvas`

## Frame body drag

[Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says of the marquee "Click and hold on an empty part of the canvas." and "Drag the cursor across any objects you'd like to select." It states nothing about a drag that starts on a frame's empty body.

- The operator measured on 2026-12-11 that a drag on a frame's empty body neither moves the frame nor draws a selection box
- Frameboard: a frame moves from its label strip, and its bare body marquees only once the frame is selected
- Gap: none
