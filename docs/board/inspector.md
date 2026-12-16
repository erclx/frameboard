---
title: Inspector
description: The Design tab, layout, position, every number field, a 3D model's Transform and Camera sections, the color picker, and selection colors
---

# Inspector

The right panel's Design tab edits what is selected, and each edit writes ordinary CSS into the frame.

## Design tab

- The inspector's Design tab edits a frame's fill and kit and an element's opacity, radius, rotation, flip, 3D tilt, type, case, truncation, line height, letter spacing, fill, stroke, shadow, and text
- In a frame drawing with a kit, a Kit row shows a chip for each of the kit's modifiers the element can take, such as Primary on a button, and a chip adds or drops that one class
- An element's Present row names its step and opens the Slides tab where steps are set, and with no step it shows a header and a plus, as an unset 3D tilt or shadow does

Every inspector number steps on arrows and scrubs from its label.

## Layout and position

- The Layout section sets a container's flow, wrap, gap, alignment, and padding, and a child's size as Fixed, Hug, or Fill, on that element alone even where a shared rule sets the flow
- Resize to fit beside an element's size, or Ctrl Alt Shift R, hugs its content on both axes, and over a selected frame the key fits both axes, keeping the width of a frame that shows its device
- Use auto layout in several elements' Layout header, Shift+A, or a right-click wraps elements sharing a parent in one flow container named Container, a row or a column by how they sit
  - Remove container in an element's right-click menu, or Cmd+Shift+G or Cmd+Backspace, puts what it holds in its place and drops it with its own styles. What an Absolute one held stays where you saw it, each Absolute, unless flex or grid lays out the parent.
- Position's Absolute takes an element out of the flow where it rendered, its X and Y or a drag move it inside its parent, and its rotation and flips sit below them

## Properties

A selected component copy shows Properties first, naming its component, with Edit main beside it.

- Each variant the main styles is a row of segments, or a menu once it holds more than three values, and a pick writes that attribute on the copy
- Each slot is a text field writing the copy's own text on Enter or on leaving the field
- A copy whose main file is gone names the missing file and offers nothing to set
- Edit main opens the main over the canvas, a copy of each variant side by side, and the inspector beside it writes fill, color, size, weight, padding, radius, text, or a part name on its elements
- A change there reaches every copy on every page, and Done, Escape, or the breadcrumb returns to the frame

Parts lists each part the main names, and a part's fill, color, size, weight, padding, and radius restyle that one copy alone. A blank field drops its value, and Clear drops them all. A main names a part through the Part field Edit main shows.

## Model

A selected 3D model shows Transform and Camera first, in place of Position. Every control shows on the canvas at once and writes the model's own element. Transform holds where it stands, how it turns, and its size.

- Position X and Y are its place on the page in pixels, off while it sits in the flow, and Z is how near it stands in its own scene, in meters
- Rotation turns the model itself about X, Y, and Z, and Scale sizes it along each, kept in step while linked reads beside it
- A size or a depth also writes the camera's distance and view, so a reload draws what you saw. Those go again once Scale and Z are back at rest.

Camera holds where you look from, over the clip the model plays.

- Around turns the camera across and Height from the top, and each writes `camera-orbit` with `max-camera-orbit` beside it as one undo step
- Clip in this file picks one of the model's own clips and Play on load starts it, and both stay off for a model that carries no clip
- Double-click a selected model to turn the camera by drag, half a degree a pixel. Each release writes the angle, and Escape or a click outside the model leaves turning.
- A model has no Rotation row, and shows a 3D section only when its file already rotates or transforms it

## Colors

The color picker holds a hex field, opacity, and token swatches. A raw color equal to a token in the shown theme offers `Use <token>` on its row, and the `+` on Fill or Stroke writes a grey `#808080` where the project names no color token, which the `theme` check passes.

Selection colors lists every color the selection uses, hiding for one element when its Fill and Stroke rows already show each one, and a raw color's swatch, or its `Use <token>`, swaps it for a token on each element setting it inline, as one undo step. Select on a hovered or focused row selects the elements within the selection using that color.
