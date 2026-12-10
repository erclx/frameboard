# Design

Values live in `src/client/styles.css`, light on `:root` and `.light` and dark on `.dark`. This record holds the intent behind the board chrome, not frames, which take their own project's tokens. Foundation frames live in `canon/design/foundations/`, shipped surfaces in `e2e/evidence/`.

## Overview

The chrome is a quiet grey workbench that steps back so the frames carry the color. Panels sit one step off a deeper canvas, so their edge holds on a dim screen. Each hue means one thing and appears only for it. An operator should feel the board is a tool they work in, never a page they read.

## Colors

- `--primary` is the blue and `--accent` is the hover grey. shadcn's naming invites the reverse, so never reach for `--accent` as a brand color.
- Give every hue one meaning. A second use, such as a blue guide or a red badge, blurs what the operator reads at a glance.
- Set dark with the `.dark` class on the chrome root. Frames switch on their own `data-theme`, and one toggle sets both.

| Role       | Property             | Intent                                                                              |
| ---------- | -------------------- | ----------------------------------------------------------------------------------- |
| canvas     | `--background`       | the ground behind frames and the home view                                          |
| text       | `--foreground`       | primary text                                                                        |
| panel      | `--sidebar`          | both side panels                                                                    |
| floating   | `--card`             | toolbar pill, home cards, menus, the palette                                        |
| field      | `--input`            | number fields and color rows, which carry no outline                                |
| hover      | `--accent`           | hover fill on buttons, menu items, and rows                                         |
| line       | `--border`           | dividers, panel edges, pill and popover outlines                                    |
| quiet text | `--muted-foreground` | labels, captions, chevrons, field key letters                                       |
| faint      | `--faint`            | inactive marks and decoration, never text to be read                                |
| selected   | `--primary`          | selection outline and handles, focus                                                |
| fill       | `--primary-fill`     | white text on blue, the active tool, darker on hover, and a picked section's ribbon |
| agent      | `--claim`            | an agent's dashed outline and session tag                                           |
| note       | `--note`             | note pins and anything flagged for a look                                           |
| guide      | `--guide`            | snapping guides and gap tags while a frame drags                                    |
| delete     | `--destructive`      | Delete, and error findings                                                          |
| done       | `--success`          | a finished action's toast                                                           |

## Typography

- Set the chrome in Geist, the face already bundled for frames, and no second family.
- Use the five role steps, `--text-title`, `--text-panel`, `--text-body`, `--text-label`, and `--text-caption` for captions, each carrying its own weight. Vendored components keep Tailwind's steps.
- Build hierarchy from weight and the quiet text color before reaching for a larger step.

## Spacing

- Use Tailwind's default spacing scale with no custom steps.
- A growing dialog, such as the palette or Find, rests at 15vh clamped to 48px to 160px, and a fixed one rests at the optical center, 45% of the free space above it.
- A tall dialog's bottom clears the floating toolbar, its body scrolling in the height left.
- A dialog never moves as its content grows, and its body scrolls under a fixed header and actions.

## Layout

- A board under 1024px wide keeps the canvas full width and opens one panel at a time as a sheet over it.
- The toolbar folds by its column's width, keeping every control in the bar or under More down to a 68px column.
- The inspector groups its sections by job under Design, Slides, and Export tabs, drawn like the left panel's tabs.

## Shapes

- Pin the field and pill radii rather than deriving them, so every component added later inherits the same three corners.

| Role    | Property      | When used                           |
| ------- | ------------- | ----------------------------------- |
| field   | `--radius-md` | fields and small controls           |
| default | `--radius-lg` | buttons, menus, cards               |
| pill    | `--radius-xl` | the floating toolbar and its pieces |

## Motion

- Two motions loop, the claim pulse on a claimed frame's outline, tag tint, and initial, and the loading pulse on frame, home, and kit placeholders.
- Neither pulse dims text or the initial, and under reduced motion both hold still at full strength.
- No marching ants, animated guides, or panel entrance motion, and under reduced motion kit popups open and close unanimated.

## Iconography

- Outline icons from lucide at one stroke weight, with no custom icons beside the mark.

## Mark

- Mark 5c: a large rounded board in the selection blue, with a small ink frame overlapping its top-right corner, cut out by a canvas-colored stroke.
- `src/client/public/icon.svg` is the source and swaps fills on the system theme. `favicon.ico`, `apple-touch-icon.png`, and `.github/social-card.png` are rendered from it.
- Judge the mark at tab size first. A change that loses the frame there fails, whatever it looks like large.
