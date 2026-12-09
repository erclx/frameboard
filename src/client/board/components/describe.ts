import type { BoardComponent } from '@/shared/records/components'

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
