---
title: Components on the board
description: The hand side of components, being the Components section in Assets, a copy's Properties, Create component, and the main view
---

# Components on the board

## Overview

Owns what the developer does to a component by hand, being placing copies from the Assets tab, setting a copy's variant, slot text, and part overrides, making a main from an element, and editing a main in the main view. The mains, the script that draws each copy, and the agent verbs belong to `canon/context/content/components.md`.

## Layout

### `src/client/board/components/`

Owns the four component surfaces and the calls behind them, each write going through a writer that already exists. The insert route places a copy, the edit route sets a copy's attribute or text, and the components routes make a main through the lift, write one element of it, or write one part of a copy.

- The Components section leads the Assets tab, reading `GET /api/components` again on every board message and project reload, and a tile previews its main from the frame port's `?main=1` surface
- A tile places an empty copy in the one selected frame, free in the middle of its part in view and 16 screen px past a sibling drawn from that corner, or in the flow of a flex or grid container
- Properties leads the inspector for a copy alone, read off the frame's element tree, with segments for three values or fewer and a menu past three, and names a missing main instead
- Create component is `component.create` on Ctrl Alt K, the element menu, and the inspector's breadcrumb row. It asks the name first, refusing a taken name in any case since every tag is lowercase
- The main view is `main` on the mode store, over the canvas while editing, its editor writing an element's text, inline styles, and `part` names. A failed write toasts past the Done that unmounts it.

### `src/client/board/components/parts.tsx`

Owns the Parts group under a copy's slot rows, a disclosure per part its main exposes, open at first where the copy overrides it, with the main view's six fields and a Clear.

- A write goes through `sendElement` in `src/client/board/inspector/element/write.ts`, behind the frame's other edits, and the selection follows to the index the server answers
- A main made by Create component exposes no part until the main view's Part field names one, so its copies show no group

## Gotchas

- A copy's host takes `display: contents` and draws no box, so its place writes `display: block` beside the offsets, dropped in the flow, and into `data-shown-display` while it is hidden
- The bridge's `drawnRect` measures what a copy's shadow root renders, its given box too, for its outline and Layout size, unless its main gives `:host` a box, which a place leaves as it is
- The main view's editor writes styles inline alone, so a rule under `:host([variant])` stays the agent's to change
- A first override can add a `<style>` ahead of the copy, so the inspector keys Properties by the copy's place among its frame's copies, or a focused field would unmount
- A plain-text edit turns a copy host's white space to `pre-wrap` down its shadow tree, so `src/frame-bridge/text-edit.ts` holds the old value or the main's indentation draws
