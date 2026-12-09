---
title: Board
subtitle: The browser app, split into the shell, commands, agent work, the inspector, the hand actions, and the server
---

# Board

The browser app, split into the shell, commands, agent work, the inspector, the hand actions, and the server

- [Agent work on the board](agent-work.md): Notes, claimed frames, agent change marks, and the live store that carries them to the board
- [Commands](commands.md): The action registry, the command palette and shortcuts sheet, and undo and redo with the server history they read
- [Components on the board](components.md): The hand side of components, being the Components section in Assets, a copy's Properties, Create component, and the main view
- [Frame bridge](frame-bridge.md): The script inside each frame that answers the board over postMessage, and the board's end of that channel
- [Frame port](frame-origin.md): The second loopback listener that serves frames, their assets, and the look apart from the board's own origin
- [Frame views](frame-views.md): How one frame draws on the canvas past its own box, being its linked widths, its device body, and its scroll rail
- [Hand actions](hand-actions.md): Selection, hide and lock, arranging and snapping, copying a frame as an image, right-click menus, and the keys behind each
- [Home view](home.md): The home view's project cards and rows, its rail of boards, and the project actions it shares with the board
- [Inspector](inspector/index.md): The right panel, its element sections, and the color picker
- [Left panel](left-panel.md): The left panel's header, its Design, Theme, and Assets tabs, the page and layers lists, find, and the first-run guide
- [Phone link, clipboard, and publishing](phone-clipboard.md): The read-only phone listener for one project, the copy of frames onto the OS clipboard, and the static view-only copy publish writes
- [Placing elements](placing.md): The Text, Shape, and Image tools, where a new element lands in a frame, and the drop of an asset tile or an element dragged out
- [Playback](playback.md): A frame's motion held in the board, Play mode, and presenting a page as slides
- [Board server](server.md): Folder watcher, socket hub, claims record, write access, and the HTTP routes behind the board
- [Running boards](servers.md): The machine-wide records of running and recent boards, the servers verb, and the palette, project menu, and home rail that open, start, or stop another board
- [Board shell](shell.md): The board screen and canvas, Edit and Play, the panels, sections, and the toolbar
