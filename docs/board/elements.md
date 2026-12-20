---
title: Elements
description: Placing text, shapes, images, video, audio, and 3D models in a frame, moving and resizing them, finding and generating media, and media controls
---

# Elements

How you add an element to a frame and change its size and place.

## Text and shapes

The Text and Shape tools drop a paragraph, rectangle, ellipse, or divider where you click, a drag sizing a rectangle or ellipse. A blue line marks where it joins a row or column, and a dashed box follows the pointer where it lands freely.

Drag an element to move it. In a frame or a container with no row, column, or grid, it follows the pointer and stays where you let go, as Absolute, while what was below it closes up. Press Delete to take it out, or double-click or press Enter on selected text to retype it, a click inside it moving the caret and Enter adding a line. A click anywhere else ends the edit. Alt+Shift+ArrowUp and ArrowDown step it among its siblings.

- Hold Alt as you drag to leave the element where it is and drop the copy that follows the pointer, which works for several at once
- Cmd+D copies the selected elements beside where they stand, and after you move the copy, Cmd+D again lands the next one as far along
- Cmd+C or Cmd+X, then Cmd+V with an element or a frame of the same project selected, pastes them after that element or at the end of that frame, each keeping its look
- Hold Shift as you drag an element that follows the pointer to keep it on one axis or at 45 degrees
- A link or a word inside a text stays in it, so a drag on one moves nothing, though an Alt drag still copies it
- Text beside another element, such as words around a `code`, retypes only the run you double-clicked, and Enter adds a line there only where the element already keeps its breaks

Drag a corner or an edge of selected upright text, a shape, an image, a video, a model, or a container to resize it, text by its left and right edges only. Text wraps to the new width, a container sets each side you drag to Fixed, Shift keeps a shape's or media's ratio, and Alt resizes from the center.

Drag a handle past the opposite side to flip the element, or double-click an edge to set that side to Hug. Press just outside a corner and drag to turn it about its center, Shift snapping to 15 degrees and the size chip showing the angle.

- Inline text and a divider draw no corner marks, nor does anything under 24px on a side, whose outline corner still resizes it

## New text

A new Text shows "Type something" until your first letter. It starts at 32 px, then at the size you last set on any text in this tab.

- Set its size, font, or color before you type, then press Enter in a field or click the Text to type in it
- A Text you leave empty is taken out, with nothing left to undo
  - Once you type, one undo takes the whole Text out, with any size, font, or color you set first, and one redo brings it back
  - Deleting every letter of an older text takes it out too, and one undo brings it back with its words. A button or a colored card stays as an empty box.
- A click with the Text tool on a text opens it rather than adding another
- A second Text in a shape lands where you click, and the first stays centered, while a row or column you laid out takes every Text into its flow
- Text placed in or moved to a flipped shape reads the right way round, and flipping a shape mirrors the text already in it

## Where a new element lands

Past a frame's edge, an Absolute element shows as a dashed ghost a press drags back, unless the frame scrolls or shows its device. The ghost holds the element's picture, or its outline alone over another frame.

- A new element lands where you drew it, on top of what it overlaps, unless its parent lays out as flex or grid, where it joins the flow, and a divider always joins the flow
- A Text placed on an empty shape goes inside it, centered, as does an element dragged out of a row, column, or grid onto its middle, while a shape drawn or dropped on a shape lands beside it. A Text left empty there leaves the shape as it was.
- Position's In flow and Absolute move it either way afterward, and a container that hugs its content keeps hugging what stays in its flow
  - A hidden element keeps the place it would show at, and Absolute asks you to show what holds it first when that is hidden too
- An element dragged within its row or column slides its siblings as it goes, and Esc slides them back
- An element dragged out of its container lands where you let go, in front of what is there, and one let go over another row, column, or grid joins it at the blue line

## Dragging out of a frame

Where you let go decides which frame holds the element next.

- An element, or several Absolute ones, released over another frame moves into it looking as it did and where you let go, or at the gap in a row or column, unless an agent is editing either frame or the target is locked. One undo moves it back.
- An element dragged out of its frame and released over bare canvas moves into a frame of its own there, sized to it, and one undo moves it back

## Images, video, and audio

Images, videos, audio, and 3D models come from the project's `assets/` folder and land the same way. A model is a `.glb` or `.gltf` file, and the Assets tab refuses any other model file with the way to export one from Blender.

- Image, video, audio, or model in the Shape menu, or Cmd+Shift+K, places a file where you click, at its own size shrunk to fit the column and the frame, and audio lands as a player 300px wide
- Dragging a tile from the Assets tab onto a frame places it where you let go. A video tile shows its first frame and length, plays muted on hover, and says when its codec cannot play.
  - A tile let go over empty canvas makes a frame the file's size, outlined while you drag, and one undo takes the frame and its media back
- A model lands 240 by 135 as a `<model-viewer>`, and the first one placed copies the viewer's script into `assets/` and links it in the frame's head
  - A selected model draws X, Y, and Z handles under a Move, Turn, and Size switch, and each drag writes once. Zoom in on a small one to reach them.
- A dropped video is written with `controls`, so Play shows the browser's own strip to pause it and turn on its sound
- A selected video in Edit draws a bar inside its bottom edge, and an audio's bar sits under it
  - The inspector's Video section carries the same play, scrub, and sound controls, which change nothing in the file
- Controls, Autoplay, Loop, and Muted under In the file are the switches that write, each setting or dropping one attribute while the clip keeps playing, and audio has no Controls switch

A right-click on an Assets tile, or its ⋯, places the file, lists the frames using it, or renames, replaces, or deletes it, each as one undo step. A rename points every frame linking the file at its new name, and a layer still named after the old file takes the new one. Delete asks first when a frame uses it.

## Find and generate media

`Find…` and `Generate…` at the top of the Assets tab, or Find media and Generate media in the palette, open one dialog that switches between the two.

- Find searches Openverse for public domain photos, or Poly Haven for CC0 3D models, beside a larger look at the result you pick. Save to assets brings it into `assets/` with its license.
- Generate shows the provider and its price before anything runs, and one press makes the image into `assets/` with its license, spending on that provider's key
- Insert saves what you picked and lands it in the middle of the selected frame's part in view, then closes the dialog
- With no one frame selected, Insert lands it in a frame of its own, moved right of any frame it would cover
- Both keep their last search, run, and pictures after the dialog closes, until the board reloads

## Drawn controls

A slider an agent draws beside an element can tune it, keeping the frame plain HTML and CSS.

- A range or number input carrying `data-binds="#photo --brightness"` and `data-unit="%"` sets that custom property on its target, which the target's own CSS reads through `var()`
- In Edit, a selected frame tags each control with what it binds and draws a dashed line to its target, and a red tag marks one that matches nothing
- In Play, moving a control changes its target live, and a bar in the frame's corner offers Keep values, which writes every moved value as one undo step, or Reset
- Leaving the frame or Play without keeping puts the file's values back, and a view-only tab tunes without Keep values
