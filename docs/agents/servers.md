---
title: Running boards
description: List every Frameboard server running on this machine, and stop one by its board folder or its address
kind: reference
---

# Running boards

`servers` lists every board served on this machine, oldest first, and `servers stop` stops one. On the board, Open running board and Stop running board in the command palette, and Running boards in the project menu, reach the same list. The rail on the home view lists every board served before, running or not, and starts a stopped one.

```bash
frameboard servers
frameboard servers stop ~/repos/compass/.frameboard
```

Run `frameboard servers --help` for every flag.

## Output

Each server prints its address and board folder, and the board the command ran in reads `(this board)`. Under `--json` the list is `{ servers: [{ url, root, pid, startedAt, version, self }] }`.

`servers stop <board>` takes a board folder, the folder holding it, or an address such as `http://127.0.0.1:4174`, and prints `{ url, root, pid, stopped: true }` under `--json`. Restart a stopped board with `frameboard serve` in its folder, or pick it on the home view's rail.

- In the palette, Enter opens a board in this tab and Cmd or Ctrl with Enter opens it in a new one, each able to edit and keeping this tab's theme, rail or strip, home layout, and single-key setting
- The palette's lists leave out the board you are on and the rail marks it, and a tab that only reads has neither
- Every `serve` records its board folder in `recent.json` beside the `servers/` folder, newest first and 20 at most, which the rail and the desktop app read
- A review, capture, or drive copy, or a board under the temp folder or a Claude job's `tmp/`, is never recorded and stays off the rail, though the palette lists it while it runs

## Refusals

Branch on `code` in the error, not the exit code.

| Code                 | Meaning                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| `server-not-running` | No running server shows that board folder or address. Run `frameboard servers` for the ones that do |

## See also

- [How it works](../how-it-works.md) for `serve`, `open`, and which tabs can edit
