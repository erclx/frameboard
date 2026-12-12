---
title: Clipboard
description: Figma's Duplicate, copy, cut, paste, Paste over selection, and Paste to replace for layers, beside Frameboard's
---

# Clipboard

Each Figma behavior quotes its help page, read on 2026-12-12, and each Frameboard behavior was read at `66411961d`, but for the element keys under Duplicate and Copy, cut, and paste, and where a frame copy lands, which landed after it.

## Duplicate

[Copy and paste objects](https://help.figma.com/hc/en-us/articles/4409078832791-Copy-and-paste-objects) says "You can duplicate a selected layer by using the keyboard shortcut", Command D on Mac and Control D on Windows. On a repeat it says "Figma will continue the same distance between objects as you create the duplicate objects."

- Frameboard: Ctrl+D duplicates a selected frame or the selected elements, and on copies moved since the last one it lands the next as far again
- Frameboard: a frame copy lands beside its source, slid right past any frame already standing there
- Gap: none

## Copy, cut, and paste

The same page says "Copy using the keyboard shortcut" and "Paste using the keyboard shortcut", Command or Control with C and V. It does not cover cut.

- Frameboard: Ctrl+C, Ctrl+X, and Ctrl+V act on selected frames or elements, the server holding whichever was copied last in memory
- Frameboard: pasted frames land as one group beside their sources, or at their copied boxes on another page, slid right past any frame in the way
- Gap: none

## Paste over selection and Paste to replace

The same page says "The Paste over selection option will place a copied object on top of a selected frame, not inside it." on Command or Control with Shift and V. It says "Use the Paste to replace function to remove a selected object from your canvas or frame", on Command or Control with Shift and R.

- Frameboard: neither paste exists
- Gap: no row carries either
