---
title: Inspector element sections
description: An element's sections in the inspector, being layout, size, position, type, rotation, paint, and text, and what a hand edit writes into a frame
---

# Inspector element sections

## Overview

Owns the sections the inspector shows for a selected element and the bar each new control clears, from Layout and Position through type, rotation, and paint, plus what a hand edit writes into a frame.

The color picker the paint rows open is in `canon/context/board/panels/inspector/color-picker.md`, and the panel around them, its tabs, and the number field in `canon/context/board/panels/inspector/panel.md`.

## Layout

### `src/client/board/inspector/element/`

Owns an element's sections, from a kit's modifier chips, Position with rotation, and Layout, or a model's Transform and Camera, to type, paint, Video, and Present, each read from the live node and the static cascade and writing its `style`, an attribute, one class, or its text. A write goes through `src/server/routes/edit.ts` as one undo step.

- A token pick writes `var(--token)`, so it follows the theme, and over an inline `background` or `border` holding its part a paint longhand rewrites that part
- Fill opacity below 100 percent writes `color-mix(in srgb, var(--token) N%, transparent)` over a token and an 8-digit hex over a raw hex, so children keep their own opacity
- Colors and shadows read from the static cascade the checks use, and only a token sheet's name reads as a token, a frame's own reading as its chain's first
- Family lists no face from a project's `assets/` folder, since nothing reads the `@font-face` rules there
- Absolute writes only `position: relative` on a static parent, refused as `reanchors-descendant` where that moves another anchored element, and In flow drops `nowrap` on text alone, an agent's too

### `src/client/board/inspector/element/layout.tsx`

Every row sits on the two field columns and trailing icon column of `layout-grid.tsx`, being Flow, Resizing, Alignment and Gap, and Padding.

- A wrapping row reads as Horizontal with Wrap on, since `flowOf` names the direction alone, and a pick to Vertical drops the wrap
- Wrap stays focusable off Horizontal to say why it is locked, unless a file wraps a column, which it turns off
- Resize to fit hugs both axes through `fitDeclarations`, its button from the sections' own reads and its key `element.fit` from a fresh read of the frame
- The key over a selected frame runs `frame.fit`, which hugs both axes through `POST /api/frame/fit` and leaves the width of a frame showing its device
- W and H show their mode trigger as a chevron alone under a 92px field, with the mode in its accessible name and tooltip, so a four-digit size reads whole in a narrow inspector

### `src/client/board/inspector/element/position.tsx`

Position ends on the Rotation row, after X and Y, and Appearance keeps opacity and corner radius. A model shows Transform in Position's place, so a CSS `rotate` its file holds has no field.

## Gotchas

- A hand edit reloads its frame unless it was `previewed`, as a drop, a corner resize, Keep values, a Video file switch, or a model's staging is, and the selection follows the hash the write answers
- A field committing on blur drops a browser undo reaching it unfocused, through `stray-history.ts`, since a press falling through the board undoes the last field edited
- A place reads the parent's position from the static cascade, which misses a sheet a load cannot read, so a miss writes `relative` anyway and one undo restores it
- An element its `rotate` turns or its transform tilts in 3D takes no corner resize and draws no marks, and a rotation or tilt preview lags the outline until the write reloads the frame
- Hug under a block parent writes `width: fit-content`, and Fill as `flex: 1 1 0` can shrink a child below its content width under `overflow: hidden`
