import { isComponentName } from '@/shared/components'
import type { BoardComponent } from '@/shared/records/components'

/** A tag's shape, a letter first and a hyphen between words, which a reserved name also takes. */
const TAG_SHAPE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/

/** The words of a suggested name past which the rest is dropped, so a sentence never becomes a tag. */
const SUGGESTED_WORDS = 3

/**
 * The name Create component offers for an element: its text or tag as
 * lowercase words joined by hyphens, `fb-` ahead where that leaves one word,
 * since every component tag holds a hyphen. A name already taken gains a
 * number.
 */
export function suggestName(label: string, taken: readonly string[]): string {
  const words = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((word) => word !== '')
    .slice(0, SUGGESTED_WORDS)
  // A tag opens on a letter.
  while (words[0] !== undefined && !/^[a-z]/.test(words[0])) words.shift()
  const stem =
    words.length === 0
      ? 'fb-component'
      : words.length === 1
        ? `fb-${words[0]}`
        : words.join('-')
  const held = new Set(taken)
  if (!held.has(stem)) return stem
  for (let n = 2; ; n++) {
    if (!held.has(`${stem}-${n}`)) return `${stem}-${n}`
  }
}

/**
 * Why Create component cannot take `name`, or null where it can. Every tag
 * is lowercase, so a name differing from a main's only in case is the same
 * element and taken.
 */
export function nameRefusal(
  name: string,
  taken: readonly string[],
): string | null {
  const typed = name.trim()
  if (typed === '') return 'Name the component.'
  if (taken.includes(typed.toLowerCase())) {
    return `assets/components/ already holds ${typed.toLowerCase()}. Pick another name.`
  }
  if (typed !== typed.toLowerCase()) {
    return `Use lowercase letters, as in ${typed.toLowerCase()}.`
  }
  if (!typed.includes('-')) {
    return 'Add a hyphen, as in fb-button, since every component tag holds one.'
  }
  if (!isComponentName(typed) && TAG_SHAPE.test(typed)) {
    return `${typed} is a name the browser or the board keeps. Pick another.`
  }
  if (!isComponentName(typed)) {
    return 'Use lowercase letters and digits with a hyphen between words, opening on a letter, as in fb-button.'
  }
  return null
}

/**
 * A tile's caption, as `2 variants · in 3 frames`, the variant count being
 * the main's combinations and the rest where its copies stand.
 */
export function tileCaption({
  variants,
  frames,
  components,
}: Pick<BoardComponent, 'variants' | 'frames' | 'components'>): string {
  const count = variants.reduce(
    (product, property) => product * Math.max(property.values.length, 1),
    1,
  )
  const variantPart = count === 1 ? '1 variant' : `${count} variants`
  return `${variantPart} · ${usedIn(frames.length, components.length)}`
}

/** Where a main's copies stand, as `in 2 frames, 1 component`, or `unused`. */
export function usedIn(frames: number, components: number): string {
  const parts = [
    frames === 0 ? null : frames === 1 ? '1 frame' : `${frames} frames`,
    components === 0
      ? null
      : components === 1
        ? '1 component'
        : `${components} components`,
  ].filter((part) => part !== null)
  return parts.length === 0 ? 'unused' : `in ${parts.join(', ')}`
}
