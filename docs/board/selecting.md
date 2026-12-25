---
title: Selecting and undo
description: Selecting frames and elements, several at once, and undoing a hand edit
---

# Selecting and undo

How you pick what to edit on the board, and how an undo treats an agent's later work.

## Selecting

On the board, a click selects the frame's own child under the pointer, and a double-click steps one level in. From there a click stays as deep as it can, so with a chip in a card's row selected, the card's title is one click away. Cmd-click, or Ctrl-click on Windows and Linux, selects the deepest element.

- A click on a frame's label selects the frame, as does a click inside one that holds nothing yet or one in a published copy
- A click on a frame's white space selects nothing, as bare canvas does, and a right-click there still opens the frame's menu
- A click on white space or bare canvas that leaves an inspector field applies the field and keeps what you were editing

A dotted outline marks the container a selected element sits in. A hover outlines what a click would select and dots each element it directly holds. With an element selected, hold Alt over another to see the gaps between them in pixels.

- Enter, Shift+Enter, Esc, and Tab walk the tree. The layers panel lists each frame's elements, leaving out tags that draw nothing, and pointing at a row outlines its element.
- The eye on an element's row, or Cmd+Shift+H, hides it in the page itself, and the lock, or Cmd+Shift+L, sends your clicks and drags to what sits behind it. A locked element still selects from its row.
- With one frame selected and focus on the board, Tab and Shift+Tab step through the frames left to right, then top to bottom.
- Cmd+Shift+Right and Cmd+Shift+Left, or Ctrl+Shift on Linux, step the same way. On a frame label's button, such as Compare, Tab moves focus as usual.
- `selection` prints what you picked, with the element's index and hash ready for `edit`, naming the last one picked when several are selected

## Several elements

Several elements in one frame select together and edit as one. The inspector shows `Mixed` where their values differ and `1 of 3` on a section only some have, and an edit or Delete applies to them all as one undo step.

- With an element selected, Shift-click on the canvas adds another from that frame or takes one out, and Cmd+A selects its siblings
- In the layers panel, Shift-click selects every open row from the last one picked, and Cmd-click, or Ctrl-click on Linux, adds or takes out one row, for frames, sections, and elements alike
- A drag from the empty body of a selected frame selects the elements it touches, and on an unselected frame it does nothing
- Several selected elements take one box with corner handles and their size. A drag or an arrow key moves every Absolute one together, and a corner drag scales them in proportion, each as one undo step.
- Several Absolute elements get the Arrange row and keys frames have, which align and distribute them

## Undo

Undo any of it with Cmd+Z. An undo of something an agent has changed since is refused and named on the board, so it never reverts the agent's work. Releases before 1.0 ship the board in stages, and the rest of editing by hand arrives in later 0.x releases.
