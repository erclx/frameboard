---
themes:
  - ':root'
  - ":root[data-theme='dark']"
---

# Design

Values live in `web/src/styles/global.css`. This record holds the landing page's visual intent alone, and `canon/DESIGN.md` at the repository root holds the board's.

## Overview

The page opens on a full-width photo in the theme's own light, day in light and late dusk in dark. The house leads the hero, and the page ends on the same cliff and sea without it. Copy says screen and never frame, and each line makes sense to someone who has never seen the product.

## Colors

- Set the dark ground darker than the board's canvas, so a capture lifts off the page.
- Show pictures made in dark on a dark page, never a light capture.
- Keep text over a photo to its own two colors, since the page's muted grey fails on the sky.

| Role       | Property            | Intent                                                 |
| ---------- | ------------------- | ------------------------------------------------------ |
| ground     | `--bg`              | the page under every section, and words on the command |
| text       | `--fg`              | headings, links, and the command's fill                |
| muted      | `--muted`           | supporting lines and captions on the ground            |
| quiet      | `--quiet`           | the walkthrough steps not being read                   |
| hero lead  | `--lead-over-photo` | the supporting line on the hero photo                  |
| over photo | `--over-photo`      | the supporting lines on the closing photo              |
| soft fill  | `--soft`            | a secondary button on the ground                       |
| soft photo | `--soft-over-photo` | a secondary button on a photo                          |
| line       | `--line`            | the scrolled bar's bottom edge                         |
| ring       | `--ring`            | the hairline around a picture                          |
| focus      | `--accent`          | the focus ring, the page's one use of the board's blue |

## Typography

- Set everything in Geist, the command included, with no mono face.
- Use weights 400, 550, and 600, and give headings of the same level one size.
- End a single short line with no full stop.

## Spacing

- Give sections more room above their heading than below their content, stepping down at each breakpoint.

## Layout

- Hold each photo in place on wide screens, the hero by its roofline and the ending by its horizon, so no text lands on either.
- Never bring the house back as a backdrop below the hero.

## Shapes

- Fade a section picture out at its bottom, never set it in a filled panel, and never let the fade dim what it shows.
- Fill the command and let it lead, with Download softer beside it.

| Role    | Property           | When used                                         |
| ------- | ------------------ | ------------------------------------------------- |
| small   | `--radius-small`   | Close, Pause clips, and the theme button          |
| control | `--radius-control` | the command, Download, the board window, the film |
| picture | `--radius-picture` | the walkthrough and gallery pictures              |

## Behavior

| Surface   | Behavior                                                                 |
| --------- | ------------------------------------------------------------------------ |
| `landing` | The bar sits clear over the photo and turns near-solid once scrolled     |
| `landing` | A press anywhere on the command copies it, and its icon shows the result |
| `landing` | The film opens at 16:9 in the board window's place, with Close above it  |
