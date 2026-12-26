---
title: Components
description: How a session reuses a project's components, writes a main with its variants and slots, and turns a drawn element into a component, so a part drawn in many frames follows one file
---

# Components

Read this before drawing a part the project may already hold as a component, such as a button or a card, and when the developer asks to make one. Take the paths and verbs from `frameboard docs components`, and each verb's flags and refusals from its `--help`, since they describe the installed version.

## Reuse a listed component first

A component is a main file at `assets/components/<name>.html`, and a copy is its tag alone in a frame. Every copy draws from the main, so an edit to it redraws them all.

- Run `frameboard component list --project <project> --json` before drawing a part, and place `<name>` wherever a listed component fits
- Set a copy's look through its attributes, such as `variant="primary"`, and its text as the tag's content
- Style a named part from the frame with `::part(<name>)`, since no other frame rule reaches inside a copy
- Never paste a main's markup into a frame, since that copy stops following the main

## Write a main

A main holds a `<style>` in its head and the part's elements in its body, written as a frame is.

1. Name it as a custom element, lowercase with at least one hyphen, such as `fb-button`.
2. Start the head's style with `:host { display: contents; }` unless the copy needs a box of its own.
3. Write each variant as a `:host([variant="primary"])` rule over the default look.
4. Put a `<slot>` where a copy's text goes, with default text inside it, and give a named `<slot name="icon">` for any second piece a copy fills.
5. Mark each inner element a frame may restyle with `part="<name>"`.
6. Take every color from the tokens through `var()`, which reach inside a copy as they reach a frame.

Keep behavior out of a main, since a copy draws its markup and the frame's own script drives the page. A relative link in a main resolves against `assets/components/`, so keep its images beside it.

## Make a component from a drawn element

`component add` turns one element of a frame into a main and swaps it for a copy, which suits a part already drawn the way the developer wants.

- Read the element's index and the frame's hash from `frameboard inspect <page>/<frame> --json`
- Run `frameboard component add <page>/<frame> --index <n> --hash <hex> --name <name> --json`
- A text-only element's text moves into the copy and fills the main's slot
- Read `dropped` in the record, which names each selector an outside element reached or an outside theme or hover gated. Fix the main for each by hand.
- Capture the frame in both themes and look at each image, since a dropped rule changes the copy's look

## Remove a component only when asked

`component remove <name>` refuses `component-in-use` while any frame or main holds a copy, naming each holder. Replace those copies first, and pass `--force` only when the developer asks, since every remaining copy then draws its text alone.
