---
title: Components on the board
description: The hand side of components, being the Components section in Assets, a copy's Properties, Create component, and the main view
---

# Components on the board

## Overview

Owns what the developer does to a component by hand, being placing copies from the Assets tab, setting a copy's variant and slot text, making a main from an element, and editing a main in the main view. The mains, the script that draws each copy, and the agent verbs belong to `canon/context/content/components.md`.

## Layout

### `src/client/board/components/`

Owns the four component surfaces and the calls behind them, each write going through a writer that already exists. The insert route places a copy, the edit route sets a copy's attribute or text, and the components routes make a main through the lift or write one element of it.

- The Components section leads the Assets tab, reading `GET /api/components` again on every board message and project reload, and a tile previews its main from the frame port's `?main=1` surface
- A tile places an empty copy in the one selected frame, always in the flow, since a copy's host draws no box a free spot could take
- Properties leads the inspector for a copy alone, read off the frame's element tree, with segments for three values or fewer and a menu past three, and names a missing main instead
- Create component is `component.create` on Ctrl Alt K and the element menu, asking the name before anything is written, and refusing a taken name in any case since every tag is lowercase
- The main view is `main` on the mode store beside `mode`, drawn over the canvas while editing and dropped under Play, its editor writing inline styles on the main's own elements

## Gotchas

- A copy's host takes `display: contents` and draws no box, so the bridge's `drawnRect` measures what its shadow root renders for its outline and Layout size
- The main view's editor writes inline styles alone, so a rule under `:host([variant])` stays the agent's to change
- A failed main write stays as a toast until dismissed, since Done unmounts the editor that sent it
