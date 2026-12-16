---
title: Selection
description: Figma's click depth, parent outline, double-click and Enter, Shift+Enter, Tab between siblings, deep select, hover, and frame body, beside Frameboard's
---

# Selection

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`. The operator's hand checks in Figma Design are dated where they settle what a page leaves open.

## Click depth

A click lands on the parent first. [Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says "When you click on an object that is part of a group or frame, we'll select the parent by default." [The difference between frames and groups](https://help.figma.com/hc/en-us/articles/360039832054-The-difference-between-frames-and-groups) adds "Selecting and moving items within a Frame works exactly the same way as groups."

- The operator measured on 2026-12-11 that a click inside a top-level frame picks the frame's direct child, and the next click on a sibling stays at that depth
- The operator measured on 2026-12-16 that with a square in a row in a card selected, one click on the card's title takes the title rather than the card
- Frameboard: a click picks the frame's own child, or the child of the nearest ancestor it shares with the selection
- Gap: none

## Parent outline

The pages read state nothing about the container of a selected layer.

- The operator measured on 2026-12-16 that a selected layer's direct parent takes a dotted outline, which the selection's solid line covers on an edge they share, and that the top-level frame takes none
- Frameboard: the direct parent alone is dotted, one for several sharing it
- Gap: a frame keeps a dashed line while an element sits straight in it, where Figma draws none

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
- Frameboard: a Layers row hover outlines its element, shipped in #588, a canvas hover outlines what a click would pick, shipped in #590, and both dot each direct child, shipped in #595

## Frame body

[Select layers and objects](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) says of the marquee "Click and hold on an empty part of the canvas." and "Drag the cursor across any objects you'd like to select." It states nothing about a drag that starts on a frame's empty body.

- The operator measured on 2026-12-11 that a drag on a frame's empty body neither moves the frame nor draws a selection box
- The operator measured on 2026-12-16 that a click on a frame's white space selects nothing, and that its name alone selects it
- Frameboard: a frame moves from its label strip, and its bare body marquees only once the frame is selected
- Frameboard: a click on white space clears the selection, and an empty frame still selects from inside
- Gap: none
