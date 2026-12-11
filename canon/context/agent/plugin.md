---
title: Plugin
description: The Claude Code plugin, being the frameboard:draw skill, the check and version hooks, and the inbox monitor with the follower it runs
---

# Plugin

## Overview

Owns what ships to Claude Code as a plugin, being the `frameboard:draw` skill, the check and version hooks, and the inbox monitor, and the `inbox --follow` loop that monitor runs. The verbs the plugin calls are in `canon/context/agent/cli.md`.

## Layout

### `plugins/frameboard/`

Owns the `frameboard:draw` skill in `skills/draw/`, the check hook, the version hook, and the inbox monitor, each a Node script with `lib/resolve.mjs` the install lookup they share. The skill holds judgment and no verb table, routes each feature to a file under `references/`, and says a `style` attribute outranks every rule.

- The lookup takes the project's `node_modules` install, then its own `dist/` when its `package.json` names `frameboard`, then PATH's, npm's Windows shim included
- The version hook compares `plugin.json` with the installed `--version` at `SessionStart` and prints only on a mismatch, a note that never orders a halt
- The skill follows the Agent Skills format and the hook is a thin call into a CLI entry, so another agent needs only its own manifest
- The monitor runs `inbox --follow`, and Claude Code hands each line to the session as an event, so a sent note is acted on at once with no MCP server
- The board sends a note to the claim holder while it listens, else to the only listener, else to a new session `serve` can start, else to the one the developer picks

### `src/cli/inbox/`

Owns the follower `inbox --follow` runs, apart from `commands/` since it holds a long-lived loop rather than a verb. The program reads flags positionally, so `notes` keeps its flags apart from `reply` and `done`.

- It upgrades the live socket with the address token as a bearer, and the hub takes an `inbox` hello from no other socket, the board's cookie included, so a browser page never registers as a listener
- It waits quietly for a board and a server and retries every 500 ms like a board tab, printing nothing until a note arrives
- It sends `claude · ` and the project folder's name as its tag, and the server shows a session id's first 6 characters instead when two listeners share one
- It acks a note only after printing it, so one killed between the two prints it again on its next start, and acking first would lose it instead
- `notes`, `notes reply`, and `notes done` write `notes.json` with no server, and `inbox` defaults `--session` to `CLAUDE_CODE_SESSION_ID`

## Gotchas

- The inbox monitor starts with `when: "always"`, because with `on-skill-invoke` it never started
- Claude Code runs plugin monitors only in interactive sessions and not on Bedrock, Google Cloud, or Foundry, where a sent note waits as a pinned one
- The hooks run in exec form as `node` plus the script, never a package runner, so Windows needs no Git Bash, and with no `node` on PATH every write shows a hook that failed to start
