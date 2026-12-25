---
title: Frame bridge
description: The script inside each frame that answers the board over postMessage, and the board's end of that channel
---

# Frame bridge

## Overview

Owns how the board reads and edits a frame without touching its document, being the script the frame route injects into every frame and the channel the board posts through. The contract both sides parse lives in `src/shared/frame-bridge/`, and the frame route that injects the script is in `canon/context/server/board.md`.

## Layout

### `src/frame-bridge/`

Holds the script that runs in each frame's own realm, built to `dist/frame-bridge.js` and served by the look routes under `/frameboard/bridge/` at the running release. It answers each board request with one reply under the same id, and a subscribing op pushes under that id until either side closes it.

- The script removes its own `<script>` as it starts, so the live element indices the board reads match the file
- It answers `window.parent` at a loopback origin on any port or its own, replying to each request's origin and posting `shown` to any, and a frame with no parent never listens
- `main.ts` checks each request against its op's schema and hands it to one area, such as `keys.ts`, whose `focus-keys` hears Tab leave a frame, or `pinch.ts`, which cancels and pushes a Ctrl wheel
- It announces its hash in a `shown` message once its body parses, on a restamp, and as its page goes, naming the page by an id, since a page going posts with no window
- Text in place owns `contenteditable` and the keys, opens only the run at the point beside a child, and keeps the old text until the board says whether the write landed

### `src/client/board/bridge/`

Owns the board's end, which posts a request to one iframe's window and resolves its reply by id. A message counts only from the window and origin its request went to, under an id still open. An unanswered request resolves null after 5 seconds, while a `follow` read keeps its id until its caller closes it, so a busy frame's late reply lands.

- The board focuses the iframe before an edit opens, since a frame on another origin cannot take focus itself, and hands focus back when the edit is refused
- The channel parses every reply and push against its op's schema and answers null for one in another shape, since a frame's own script can post in the bridge's shape
- `shown.ts` holds each iframe's hash, `followFrame` resubscribes on each page, restamp, and swap, and `followPage` keeps the theme, rail, keys, and a scroll or hugging frame's hidden scrollbar
- What a press reads, being the selection's measures, the ghosts, the pin corners, a scroll frame's view, and Play's reach, is held on the board from the frame's word, so it trails the page
- The preview height hides its iframe for its two readings, at 1 px and at the reference height, since two requests cannot share the one task the collapsed page never painted in

### `src/shared/frame-bridge/`

Holds the contract both sides import, since the frame bundle may import nothing from the board. `messages.ts` carries the envelope, the op names, and a zod schema per op, and the files beside it carry the shapes the ops reply with.

- `elements.ts` holds the element addressing helpers, `frameElements`, `elementIndex`, `elementAt`, and `renderedHash`, which the frame and the board's later readers both call
- `live-element.ts`, `gap.ts`, `media.ts`, `model.ts`, `motion.ts`, and `controls.ts` each pair a reply's shape with its schema, and the pure parsers such as `flowOf` sit beside the shapes they read
- A live reading's `classes` are the file's, held from before a frame's script first changed them, since the live attribute no longer tells the two apart
- A step's meaning sits one level up in `src/shared/present-steps.ts`, which the presented page, the server's element tree, and the Steps list all call, so a number or a bad value never means two things
- `model-transform` pushes the attributes to write, since it waits on a viewer that frames its camera on a load and never on a live scale, and holds only what that framing would not answer

### `src/frame-bridge/shared-paint.ts`

Owns the timing contract between a drag's shape and its outline, since the frame and the board paint in processes of their own. `drawTogether` draws a step, measures it, and puts it back in one task, then shows it in the first paint at or past the `at` its answer names.

- The board moves the outline in that same paint, through `holdAtPaint` in `src/client/board/element/measures.ts`, which drops a step that a newer one, such as a reorder, passed while it waited
- `at` is on the frame page's own clock, and `onBoardClock` in the channel reads the gap off the quickest message that page sent, since a stepped wall clock parts the epochs two pages started with
- `at` is 6 ms past the answer, which one core needs for it to cross and which keeps the shape in the paint it had before
- `preview-styles` and `preview-move` wait this way, `gap-at` and `lift-at` read the waiting step and leave it, and any other op shows it at once
- A reorder moves nodes rather than one style, so it shows at once, and a page painting nothing shows a step after 100 ms

## Gotchas

- A source run builds the bridge in memory once per process, so a change under `src/frame-bridge/` needs `bun run dev` restarted to reach a frame
- A kit preview loads no bridge, since its policy runs the theme script alone by hash
- A test frame through `srcdoc` loads the bridge as a module from `/src/frame-bridge/main.ts`, its tag skipped by index, and settles on its first reply, since `shown` lands after `load`
- A preview's put-back map lives in the frame keyed by index with no hash, so a put-back after a restamp still reaches the node it previewed
- A restamp is posted before the board holds its hash, so every request the held hash wakes reaches the frame after its stamp moved
