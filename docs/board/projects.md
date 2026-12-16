---
title: Projects
description: The home view, its cards, folders, sorting, and archive, the rail of boards, and the rules a project turned off
---

# Projects

The home view lists the board's projects and files them in folders.

## Home view

- On the home view, New project adds a blank project at once, with its name ready to type over
  - A card's right-click menu opens, renames, duplicates, saves as a kit, pins, or deletes its project
  - Sort orders projects by last edited, created, or name, in either direction
  - The arrow beside New project opens New folder, which names a folder and files any projects you tick, none needed
- A delete happens at once and leaves a toast with Undo, and pinned projects sit under a Pinned label above the rest
- Drag one project onto another, or pick Move to folder from its menu, to file it in a folder, marked by its card's tab or row glyph. A folder's menu opens, renames, ungroups, pins, or deletes it.
- A folder stays until you ungroup or delete it, and an empty one is a blank card reading No projects, sorted by when it was made. Drop a project on it, or use New project inside it.
- An open folder's header has its own Sort, kept per folder apart from home's, and its own New project button, which adds a project already filed there, and a list row's folder menu offers the same
- A double click on a folder's name renames it, as does the pen beside the name in an open folder
- Cmd+F filters home by name, and Archive moves a project into a collapsed Archived section

A card names its project and holds its quickest actions.

- A project's name can hold spaces and any other characters. Its folder takes a safe name made from it, which the rename field shows under what you type.
- Hover a card for Rename, Pin, and More on its corner, More opening the same menu a right-click does

Several projects and folders can be selected and acted on together.

- Shift-click two cards to select those between them, folders included, or press Ctrl+A for every card shown
- Click the box in a card's corner, shown on hover, or press Space on a focused card, to add or drop that one project or folder
- The right-click menu and Delete then move, archive, pin, or delete the whole selection, a selected folder standing for every project in it, and one Undo brings a deleted set or folder back
- The menu counts what you picked and the projects it reaches, offers Ungroup when a folder is selected, and Pin pins each card as shown
- Escape or a press on empty space clears it, and Ctrl or Cmd-click still opens a project in a new tab

## Board rail

The rail beside home lists the boards served on this machine, so you switch between boards without a terminal. A board under the temp folder or a Claude job's `tmp/` never lists, since agents and tests make those, and a tab that only reads shows no rail.

- The open board is marked, a filled dot marks a running board and a hollow one a stopped board, and a press on a stopped one starts it
- A board you switch to opens on its home, never its setup guide, with your theme, rail or strip, layout, and single-key setting, and a hover on a row shows its full folder path
- The toggle beside the board's name narrows the rail to a strip of initials, a hover naming each board and its full folder path
- Open folder opens a folder as a board, and asks a name for a new board folder inside one that holds other files. In the desktop app, it and New board open the system folder picker.
- New board makes a board in a new folder you name

Every board carries a menu, and a board whose folder is gone stays listed until you remove it.

- Right-click a row or an initial, press Shift+F10 on it, or use a row's More menu for Open, Open in new tab, Stop on a running board, Rename, Copy path, and Remove from list
- Remove from list never touches the folder, and the open board's menu holds Rename, Open in new tab, and Copy path alone
- Rename, or F2 on a row, changes the name a board shows in the rail, the header, the palette, and the desktop app's start card, never its folder or path. An emptied name goes back to the folder's.
- A board whose folder was deleted reads Folder not found and never starts, so a click cannot recreate it empty, and its menu offers Remove from list alone
- Shift-click or Shift+Enter selects a range of rows, the menu then removes them together, and Escape or a plain click clears the selection

## Rules turned off

- The project menu beside the project's name lists the content rules it turned off under Rules turned off, and a press on one turns it back on, which Undo reverses
