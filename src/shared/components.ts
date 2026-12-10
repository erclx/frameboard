/** The folder under a project's `assets/` holding each component's main file. */
export const COMPONENTS_FOLDER = 'components'

/** The script the server builds of a project's mains, beside its font sheet's address. */
export const COMPONENT_SCRIPT = 'components.js'

/**
 * A custom element's name as the HTML standard allows it, narrowed to ASCII:
 * a lowercase letter first, then at least one hyphen.
 */
const COMPONENT_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/

/**
 * Names a component may not take: the ones the HTML standard reserves, and
 * `model-viewer`, which the board copies into a project as its own element.
 */
const TAKEN_NAMES = new Set([
  'annotation-xml',
  'color-profile',
  'font-face',
  'font-face-src',
  'font-face-uri',
  'font-face-format',
  'font-face-name',
  'missing-glyph',
  'model-viewer',
])

const COMPONENT_NAME_MAX_LENGTH = 64

/** Whether a component may take `name`, which is also its tag. */
export function isComponentName(name: string): boolean {
  return (
    name.length <= COMPONENT_NAME_MAX_LENGTH &&
    COMPONENT_NAME.test(name) &&
    !TAKEN_NAMES.has(name)
  )
}

/** A CSS identifier with no escape, so a part's name reads the same in HTML and in `::part()`. */
const PART_NAME = /^-?[\p{L}_][\p{L}\p{N}_-]*$/u

/** Whether `name` is a part a `::part()` rule can name as written. */
export function isPartName(name: string): boolean {
  return name.length <= COMPONENT_NAME_MAX_LENGTH && PART_NAME.test(name)
}
