---
title: Components
description: A project's component mains under assets/components/, the script that draws every copy, and how a copy reaches the checks and the asset readers
---

# Components

## Overview

Owns a project's components, being the mains under `assets/components/`, the `components.js` module the frame route builds from them, and how a copy reaches the checks and the asset readers. The module's place in a frame's head belongs to `canon/context/content/themes-and-tokens.md`, and the verbs' flags to `frameboard docs`.

## Layout

### `src/server/components/`

Owns reading a project's mains with their variants and slots, building its script, listing where copies stand, and lifting an element into a new main. A main is `assets/components/<name>.html` under a name a custom element may take, and a copy is that tag in a frame, drawn in its own shadow root from the main's head `<style>` blocks and body.

- The script rebases each relative link in a main against `assets/components/` from its own URL, so the board, the phone link, and a published copy resolve them alike
- `frameLoads` counts a copy's main and each load the main makes, nested mains included, so the link check, `board-route`, references sync, publish, and asset usage all read it
- A tag load carries no location, so renaming a main rewrites no frame, and a custom tag with no main, such as `<model-viewer>`, counts as no load

### `src/server/components/lift.ts`

Owns making a main from an element, which `component add` and the board's Create component both run.

- It writes the main, then swaps the element for a copy, taking the main back when the swap is refused, and starts the capture browser only once the name and hash pass
- A placed element's place goes on its copy, read in the rendered frame, and its main stands in the flow through `standInFlow`, sized where it drew from its insets alone
- The lift reads both themes, links the kit sheets reaching the element, rewrites an ungated outside ancestor to `:host`, and answers the rest as `dropped`

### `src/server/edit/part-rule.ts`

Owns a copy's hand override, one `#<id>::part(<part>)` rule in the frame's own `<style>`, read back as that copy's values.

- A copy with no id takes `<tag>-<n>`, skipping a number any id, rule, or link in the file still names, so a stale rule never restyles a new copy
- The rule goes in the last sheet that always applies, or in a `<style>` added at the head's end, which moves every later element's index one on
- The id outranks an agent's `fb-button::part(label)` rule, which stays as written

## Gotchas

- Renaming a copy's id or removing the copy leaves its rule in the sheet, reaching nothing, for the agent to clean
- An edit to a main reloads every frame of its project, copy or not, since a main is a non-media file under `assets/`
- A frame opened outside Frameboard draws each copy's text alone, as it already draws without its tokens
- `component remove --force` leaves every remaining copy drawing its text alone, and `component list` marks that tag `orphaned`
- A renamed asset's link is rewritten in each main holding it as in each frame, while a renamed main keeps every copy's old tag
