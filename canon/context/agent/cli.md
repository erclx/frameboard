---
title: CLI
description: The commands agents run, the conventions every verb shares, claims, and the docs verb
---

# CLI

## Overview

Owns the agent interface, being every verb an agent or script runs and the `docs` verb that prints the facts about them. Anything the mouse does on the board, a verb does too.

The verbs that reshape the board folder are in `canon/context/agent/folder-verbs.md`, and the Claude Code plugin with its inbox follower in `canon/context/agent/plugin.md`.

## Layout

### `src/cli/`

Owns the program and the conventions every verb shares, with `index.ts` bundled to `dist/cli.js` and `hook.ts` to `dist/hook.js`, the check hook's own entry. A failing verb that still has a result, as `check` does, answers it as `data` beside `error`.

- Every verb takes `--json` and `--root`, exits with a stable code, and never prompts, because an agent cannot answer a prompt
- With `--json`, stdout carries one envelope on one line with no indentation, `{ ok, data }` or `{ ok, error }`, even on a parse error, and each error code keeps one exit in `src/shared/errors.ts`
- A page ref is `<page>` or `<project>/<page>`, a frame ref adds `/<frame>`, and an argument ending in `.html` is the frame file itself
- A verb given no project takes the board's only project, else fails `project-required`, since guessing would write to the wrong one
- Every `edit` and `remove` refusal exits 7 with its reason as the code, so a script tells a refused write from a missing frame

### `src/cli/commands/`

Owns one module per verb group, with flags and JSON shapes in `frameboard docs`. `selection`, `notes`, `inspect`, `check`, and `capture` report, `edit` sets one property on one element, or drops one attribute with `--drop-attr`, leaving every other byte alone, `remove` takes one element and its subtree out, and `editing` claims frames.

- `remove` needs `--index` and `--hash`, and like `edit` it writes with no server, so it checks no claim and journals nothing for undo. A note pinned on the removed element falls back to the frame
- `serve` with no `--root` reuses the board the walk finds, else creates `.frameboard/` in the working folder, even in a repository. `--root` names the board folder itself for every verb.
- `serve` reads `dist/client` from source and the `client` folder beside a built bundle, and exits 3 with `client-not-built` when it holds no `index.html`. A live board's reuse skips the check.
- `serve` records its address in the board folder, and a second `serve` on a live board prints that address with `reused: true` and binds nothing
- A fresh `serve` waits up to one second for an old writing tab to reconnect, and opens one only when no writing tab is connected, so `opened` is true exactly when this call opened one

### `src/cli/docs/`

Owns what `docs` prints, `content-format.ts` building the content format, `topics.ts` naming each topic, and `text.ts` rendering one. `frameboard docs` lists the topics and `frameboard docs <topic>` prints one alone, since a whole print runs past the 30,000 or so characters Claude Code shows of a command's output.

- A topic is named by its JSON key, and each content format block is its own, `frameSizes` carrying `defaultFrameSize`. A topic's `--json` keeps the path it has in the whole document.
- `docs --json` with no topic keeps printing every part, since a draw skill older than the CLI still asks for it
- A new content format block needs a row in `topics.ts`, and a test fails without one, since a block with no topic never reaches the plain docs
- A verb's `--help` prints its docs entry and marks each required flag, so the draw skill reads flags there

### `src/cli/commands/open.ts`

Owns handing a tab write access, beside `show.ts`, `selection.ts`, and `preview.ts`, the other verbs that need a live server. A tab gets write access through a single-use redeem URL, or through the Edit button `serve --edit-button` offers.

- The tab `serve` opens carries a redeem URL, never in the JSON envelope's `url`, and a tab typed in by hand reads but cannot write
- `open` mints one through the bearer-only ticket route and opens it unless `--no-open`, returning `writeUrl` and `expiresAt` and never the address token, and `--ttl` takes 1 to 60 minutes
- `open`, `show`, and `preview` exit 3 with `server-not-running` rather than start a server, and `preview --stop` ends the phone link, per `canon/context/server/sharing.md`
- `show` takes several frame refs or page refs and logs a shown mark on each, which the change toast steps through, then sends every open board tab the first frame to jump to or offer by its own state
- `selection` prints what the last writing tab reported selecting, the element in the address `edit --index --hash` takes, and exits 3 with `server-not-running` when no server holds one

### `src/cli/commands/references.ts`

Owns `references sync <folder>`, which fills any folder holding a `frames.json` from the board, with the logic in `src/server/references/`. The verb names no consumer's paths, so a caller passes the folder and `--root`. It copies only what `frameLoads` finds inside `assets/`, so a file a script fetches at runtime stays out.

- A sync owns every file below the folder's first level and prunes what it would not write, while a top-level file stays the consumer's and never reads as stray
- Each project's loaded assets land in `assets/<project>/`, and a frame's links move there at the spans `frameLoads` locates, so a `<code>` sample naming `../assets/` keeps its bytes
- `--check` exits 14 on a changed, missing, or stray file and only warns on a PNG. A sync keeps an unchanged frame's PNG under `kept`, blind to token sheets and kits, so those owe `--rerender`
- The whole output builds before the first write, so a refusal leaves the folder as it was, whether an empty map, a frame the formatter cannot parse, or a frame loading a page-folder file
- oxfmt is an optional peer resolved beside the bundle, then from the folder, so an `npx` run finds a project's install, and its version is pinned because a bump changes every reference's bytes

### `src/cli/commands/editing.ts`

Owns claims, written into `.run/claims.json` under the record lock with no server, where `--release` drops each claim named or all of the session's. Its `--session` and `--agent` default to `CLAUDE_CODE_SESSION_ID` and `claude` through `src/cli/session.ts`, which `notes` and `inbox` share, and the claim names the agent on the board's change toast.

- A claim is cooperative, so another live session's claim refuses `frame-claimed` with exit 4, and it lapses five minutes after the last `editing`
- A new frame is reserved first with `editing <ref>... --new`, which refuses an existing frame as `name-taken`, and a plain `editing <ref>` or `--release` takes a reserved ref
- The set lands in one row past every frame and device body on its page unless `--x` or `--y` places it, sized by a flag or a `-<px>` name, and `frame add` with no position takes that box
- Two refs with neither `--new` nor `--release` refuse `usage`, so a single ref keeps its old arguments, `{ claim }` answer, and refusals
- The developer's hand edit on a held frame waits in the board until the claim drops, and the server refuses one sent anyway

## Gotchas

- `--no-open` opens nothing on either `serve` path, which is how tests, `preview`, and capture run, so a test never launches a browser
- A `frames.json` key is `<group>/<name>` or `<group>/<section>/<name>`, a fourth segment refusing `frame-map-invalid`, and `toReference` climbs one `../` per folder
