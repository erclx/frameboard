---
title: Commands
description: The board commands an agent runs to edit, inspect, capture, size, and share frames
---

# Commands

The commands a coding agent runs against the board, with each command's flags one `--help` away. Finding or generating an image, a 3D model, or a font is in [Assets](assets.md).

## Editing and inspecting

The `project`, `page`, `section`, and `frame` commands manage the board on disk, and `list` shows it. `show` marks several frames, or a page, for the toast to step through and points the open board at the first, or offers Go while you are mid-action or presenting, or it sits in another project.

- `edit` changes one style, attribute, or text on one element without touching another byte, and `--drop-attr` removes an attribute, such as a boolean `muted`, that `--attr` can only set
- `remove` takes one element and everything inside it out of a frame, given the `--index` and `--hash` that `inspect` reports, and refuses with exit 7 once the file has changed
- `frame add` with no size hugs the frame's content unless its name ends in a width, and `frame fit` sets a height to its content and keeps it hugging
- `inspect` lists each rendered element with the index `edit` takes, its box, and its computed color and type
- `frameboard docs` lists its topics, such as `layout` and `exitCodes`, `frameboard docs <topic>` prints one, and `frameboard docs --json` prints every command, flag, record shape, and exit code

`project title <name> <title>` gives a project a name a person reads, in any characters, and moves its folder to a safe name made from it. Name the folder `list --json` reports as `name` in the next command.

`section add <page-ref> --around <frames...>` wraps frames in a named section, as the board's Wrap in section does. `--tone`, or a later `section tone`, marks it picked, current, or muted, and the board writes that word ahead of the name on the strip above the section's edge.

## Capturing

`capture` writes images of what the board renders. `--all-pages` shoots a whole project in one call, and `--prune` removes every other image of the same theme and kind, frame or page and section, under that project's folder in `--out`. Every other file stays, a refused frame changes nothing, and an `--out` in the board is refused.

- `capture` writes PNGs in either theme at 1x to 3x with `--scale`, naming a scaled file `<frame>.<theme>@<n>x.png`, and `--scroll <px>` shoots a scroll frame that far down
- `capture --page <page> --section <name>` writes the image Copy as PNG makes of a section, its visible frames under its name, as `<page>.section-<name>.<theme>.png`
- `capture` holds a video on its poster, or its first frame without one, and a 3D model at its clip's start
- A video or a model with no picture is listed under its image's `videos` or `models` as `error` or `pending` and never refuses the capture

### Motion

A moving frame captures at chosen moments.

- `capture --at 0,500,1000` holds a frame's motion at each moment in ms and writes `<frame>.at-<ms>.<theme>.png` apiece
- `--filmstrip <n>` writes one image of n moments spaced from start to end
- Both seek `window.__hf` when the page sets it, then `window.__timelines`, then its CSS animations and transitions
- Both refuse `motion-missing` for a scene a script steps on a timer

## Sharing a project

- `preview <frame>` prints a link and a code that open the frame's project on a phone on the same Wi-Fi, read only, and `preview --stop` ends it
- `publish --out <dir>` writes the board, or each `--project` and `--group` folder named, as a static view-only copy for a host serving it at its root with a fallback to `index.html`, which [Publishing](../board/publishing.md) covers

## Sizes, widths, and devices

`frame add`, `frame resize`, and `frame device` set a frame's size, its extra widths, and the device it is drawn in, which [Sizes and devices](sizes.md) covers.

## Components

A component is a main file at `assets/components/<name>.html`, and a copy is its tag alone in any frame of the project, such as `<fb-button>Save</fb-button>`. Every copy draws from the main in its own shadow root, so an edit to the main redraws them all, while each copy keeps its own attributes, text, and `::part()` styles.

- `component add <frame-ref> --index <n> --hash <hex> --name <name>` lifts an element and the frame's own rules reaching it into a new main, then swaps the element for a copy
- That record's `dropped` names each selector only an outside element reached or an outside theme or state gated, and the main links any kit sheet the element drew with
- `component list` answers each component with the frames and other components holding a copy, and marks a tag left with no main as `orphaned`
- `component remove <name>` refuses `component-in-use` while any copy remains, unless `--force` leaves each copy drawing its text alone
- The board writes a developer's override of one copy's part as `#<id>::part(<part>)` in the frame's `<style>`, giving the copy an id where it has none, so keep both

## Design references

`references sync <folder>` fills a folder of design references from the frames its `frames.json` maps, and `--check` exits 14 when the folder has drifted. It needs `oxfmt` installed in that project or beside Frameboard, an optional peer, and prints the install command without it. For images alone with no map, use `capture --all-pages`.

A sync leaves a held PNG alone while its frame's HTML, assets, and size stay the same, since a fresh render of the same HTML can differ in its fonts. It reads no token sheet or kit, so pass `--rerender` after editing one to redraw every PNG.
