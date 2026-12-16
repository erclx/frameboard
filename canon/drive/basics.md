---
title: Drive basics
description: The everyday hand edits every app drive runs first, the same way each time, with what to check after each step
---

# Drive basics

Every app drive runs these scenarios before its goal pass, on a project made for the drive, with a real pointer and real keys. Each step passes when the frame file reads as its check says, and where a check names the screen, when the canvas agrees. A step that does not becomes a finding with a screenshot, numbered in the drive log like any other.

## 1. Frame

1. Pick the frame tool, choose Phone, and click bare canvas.
2. Press F2 and rename the frame `signup`.

Check that `signup.html` exists and the old name's file is gone.

## 2. Text

1. Pick Text and click inside the frame, then type `Create account`.
2. Double-click the text, add ` today` at its end, and press Escape.
3. Set Font size to 28 in the inspector.

Check that the text reads `Create account today` and carries `font-size: 28px`.

## 3. Shape

1. Pick the rectangle tool and drag a box inside the frame.
2. Set Corner radius to 12, then pick `primary` from Fill token.
3. Press Flip horizontal in Position twice.
4. Press Create component at the end of the breadcrumb row, then Escape.

Check that the box carries `border-radius: 12px` and `background: var(--primary)`. Check that the first flip mirrors the box and the second puts it back, and that the name dialog opened and closed with no component made.

## 4. Auto layout

1. Select the text and the box together, then press Shift+A.
2. Set Gap to 16, both paddings to 24, and Align center center.
3. With the container selected, press Ctrl+Alt+Shift+R.
4. Right-click the container, pick Remove container, then press Ctrl+Z.
5. Click bare canvas, then click the text once and double-click it twice, pressing Escape once it opens for typing, then press Enter.
6. Click bare canvas, hover the box, then drag from the frame's empty body below the container.

Check that one container holds both, with `display: flex`, `gap: 16px`, both centering keys, `width: fit-content`, and no fixed height. Remove container left the text and the box straight in the frame, and the undo brought the container back whole.

Check that the click selected the container, the first double-click the text with no caret, and the second opened it for typing, as Enter did again on the selected text. The hover outlined the container and tinted its Layers row, and the drag moved nothing and drew no marquee.

## 5. Child sizing and free placement

1. Switch the container to Horizontal, turn Wrap on, then switch it to Vertical.
2. Set the box's width to Fill.
3. Switch the text to Absolute from Position, reload the board, then switch it back to In flow.
4. Click bare canvas and hover the container, then select the box and hover the text holding Alt.

Check that the Wrap toggle wrote `flex-wrap: wrap` under Horizontal and stands disabled under Vertical. Check that the box carries `align-self: stretch`, that Absolute wrote only `position: relative` on the container, and that the text ends back in the flow with no `white-space: nowrap`.

Check that the hover drew the container's solid line with a dotted one on the text and the box, and that Alt drew a line and a px number for each gap between the box and the text, gone once Alt is let go.

## 6. History

1. Select the frame by its label and press Ctrl+D.
2. In Layers, drag the box's row from `signup-2` onto the middle of the container's row in `signup`.
3. Press Ctrl+Z twice, then Ctrl+Shift+Z once.

Check that the drag drew no nest ring and left `signup.html` unchanged. Check that the duplicate is gone and the box's Fill came back.

## 7. Theme

1. Switch the board to dark.
2. Flip the `signup` frame back to light from its label.

Check that every other frame's page went dark within a second and `signup` stayed light.

## 8. Media

1. Drag an image tile from Assets into the frame.
2. Drag a model tile and an audio tile in after it.
3. Select the image, hold Alt, and drag it below the audio.

Check that each lands inside the frame's edges, as `img`, `model-viewer`, and `audio`, and that the Alt drag left a second `img` after the audio with the first where it was.

## 9. Out of the board

1. Select the frame by its label and export it as a PNG from the Export tab.
2. Present the page, step once, and press Escape.

Check that the default export downloads two PNGs, one in each theme, and the presentation opens on the frame.

## 10. Hide UI

1. Zoom in once with Ctrl+=, then note where the `signup` frame's top left corner sits on screen.
2. Press Ctrl+\ to hide the panels, then press it again to bring them back.

Check that the frame's corner stayed on the same screen pixel through both presses, with no jump and no glide between.

## 11. Home

1. Go home with Alt+ArrowUp, then file this drive's project into a folder with one more project.
2. Move focus to the folder card with the arrow keys and press Enter to open it.
3. Press ArrowRight, then `l`.

Check that the panel opened with focus on its first card, ArrowRight moved it to the second, and `l` moved it to the third or held it at the last.

4. Close the panel, then pick New folder from the arrow beside New project, name it `Dev`, tick nothing, and create it.
5. Open `Dev` and close it, then drag this drive's project onto its card.
6. Open `Dev` and pick Remove from folder from the project's menu.
7. Pick Delete folder from the menu of `Dev`, then press Ctrl+Z.

Check that `Dev` drew as a blank card reading No projects and opened on a line pointing at New project. Check that it stayed, empty, once the project left, that its menu held no Ungroup, and that the undo brought it back.

8. Press Ctrl and comma, pick Dark, turn Single-key shortcuts off and on, and pick Open list. Press Escape, then find Settings in the palette by typing `version`.

Check that the sheet named this version and `npx frameboard@latest serve` with no update switch, that the theme changed behind it, and that the list of keys took its place and shows Settings with its key. Pick System again before moving on.

## 12. Theme across a switch

1. Run `frameboard serve --no-open` in a second board folder, so a second board is running.
2. Switch this board to dark, then open the second board from the palette's Running boards.

Check that the second board draws dark from its first paint, and that its address holds no `theme` once it loads.

## 13. The rail

1. Go home on the second board and read every row of the rail.

Check that no row sits under a `.canon/tmp/` or `.claude/worktrees/` folder or is a test fixture copy in the temp folder, this drive's own copy included, and that the copy still lists in the palette's Running boards.

2. Right-click the open board's row, pick Rename, type `Drive board`, and press Enter.
3. Press F2 on the row, clear the name, and press Enter.

Check that the menu held Rename, Open in new tab, and Copy path alone. Check that the row and the header took the new name at once with the folder line unchanged, that `board.json` holds it as `title`, and that the emptied name gave back the folder's.

## 14. Drags

1. In a second phone frame, draw a rectangle, then hold Alt and drag it, letting go of Alt and pressing it again before the release.
2. Drag the rectangle mostly sideways with Shift held.
3. In `signup`, select the text in the container and drag it past the box, pressing Escape before the release, then drag it there again and release.

Check that a copy followed the pointer while Alt was down and the rectangle held still, that the release left two rectangles, and that the Shift drag changed `left` alone. Check that the text and the box swapped places as the drag passed, that Escape swapped them back, and that the release wrote the new order.

Then drag where no auto layout holds the shape, in a frame whose file puts two rectangles and a card of two more in its body, with no `display` on either.

1. Drag the first rectangle to open space on the right, pausing before the release, then press Escape.
2. Drag it there again and release, then press Ctrl+Z.
3. Drag a rectangle out of the card, pausing over open space, and release.
4. Drag the card's east edge past its west edge and back.

Check on screen, with the button still down, that the shape sat under the pointer with its outline on it, that its sibling moved up into its place, and that no blue line drew. Escape put both back.

Check in the file that the first drop wrote `position: absolute` with offsets in one step, and that the child landed last in the body at the pointer, in front of the card. Check that the outline kept on the card as it sized.

## 15. Several shapes

1. Draw a third rectangle, click one, and Shift-click the other two. Click bare canvas, select the frame by its label, and marquee the three from its empty body.
2. Press Align left, then Distribute vertical spacing.
3. Drag the group's south-east corner outward.
4. Hold Alt and drag the three to the right inside the frame.
5. Drag the three copies over `signup` and release, then press Ctrl+Z.
6. Press Delete, then Ctrl+Z.

Check that Shift-click and the marquee each selected three, that all three share a `left` with even gaps, and that the corner drag scaled all three. Check that the Alt drag left six rectangles with the copies selected.

Check that the drop moved the three copies into `signup` looking as they did, with no outline or picture left behind, and that one undo moved all three back. Check that Delete took out what was selected and one undo returned it.

## 16. Element keys

1. In the second phone frame, select one rectangle and press Ctrl+D. Drag the copy to the right and press Ctrl+D again.
2. Select two rectangles together and press Ctrl+D, then Ctrl+Z.
3. In `signup`, select the text, press Ctrl+C, select the second phone frame by its label, and press Ctrl+V.

Check that the first Ctrl+D wrote one rectangle more at the original's own offsets, and that the second landed as far past the moved copy as the drag carried it. Check that Ctrl+D on two added two in one step, which one undo took back.

Check that the paste wrote the text into the second frame's body looking as it did in `signup`, and that `signup.html` still holds it.

## 17. Handles

1. Draw a rectangle, drag its south-east corner past its north-west corner and release, then press Ctrl+Z.
2. Double-click the rectangle's right edge.
3. Press just outside one of its corners and drag around it with Shift held.
4. Select `signup` by its label and press Ctrl+Alt+Shift+R.

Check that the corner drag wrote `scale: -1 -1` beside a size larger than 1 px and that one undo restored both. Check that the double-click dropped the fixed width and kept the height, and that the turn wrote a `rotate` on a 15 degree step. Check that `signup` hugs both axes in the page's `layout.json`, or keeps its width while its device shows.

## 18. The core loop

Draw two rectangles A and B side by side in a third phone frame, each Absolute. The loop is four actions, run from start to end after each state below with nothing clicked between.

1. Click B.
2. Drag B by about 40 px.
3. Drag B's south-east corner outward.
4. Click A.

Run the loop after each of these, the last thing done being the state itself.

- A text opened for typing, changed, and left with Escape, then one left open
- A click with the Text tool and nothing typed, waiting a second
- 90 typed in A's Opacity and Enter pressed, with focus still in the field, then 80 typed and no Enter
- Ctrl+Z on an edit to B, then the frame file saved by another program
- The board switched to dark, then the canvas panned until the frame is off screen and back with a text open for typing

Check on screen that each click put the outline and the corner marks on the rectangle clicked, that B followed the pointer, and that the cursor over it was never a text cursor. Check in the files that B's `left`, `top`, `width`, and `height` changed by the drags, that A and `layout.json` did not change, and that no blank Text is left.

Then check the presses the loop leaves out.

1. Wrap A and B with Shift+A, click bare canvas, double-click A, and click B.
2. Press B and drag it, then press and drag it again as soon as it drops.
3. Click the frame's white space, then right-click it.

Check that the container was dotted while A and then B was selected, with no line on the frame. Check that the second drag added to the first, that the click cleared the selection, and that the right-click opened the frame's menu.

## Recording a run

The drive log takes one `pass` entry naming the steps that passed, and one finding per step that failed.

- Screenshots go under the drive's `evidence/basics/`, never into the repository
- A step the build cannot reach is logged as not driven, with the reason
