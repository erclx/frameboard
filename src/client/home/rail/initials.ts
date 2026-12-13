/**
 * Two letters for a board: the first of its first two words, else its first
 * two letters. Its own module, importing nothing, so the static shell's
 * inline script draws the strip's initials as the strip does.
 */
export function initialsOf(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const letters =
    words.length >= 2
      ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`
      : (words[0] ?? name).slice(0, 2)
  return letters.toUpperCase()
}
