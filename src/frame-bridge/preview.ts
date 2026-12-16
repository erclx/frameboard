import { elementAt } from '@/shared/frame-bridge/elements'
import type { PreviewDeclaration } from '@/shared/frame-bridge/messages'
import { LOOK_MARKER, RENDERED_HASH } from '@/shared/theme'

import type { Handlers } from './handler'
import { shownMeasure } from './measure'
import { drawTogether } from './shared-paint'

/** An inline declaration a preview replaced, kept so it can be put back. */
interface Replaced {
  element: HTMLElement
  value: string
  priority: string
  /**
   * The whole `style` attribute before the preview. A longhand of a shorthand
   * holding `var()` reads as empty, so removing it would strip the shorthand.
   */
  attribute: string | null
}

/**
 * Each previewed declaration by element index and property, until it is put
 * back or written. Keyed with no hash, so a put-back after a restamp still
 * reaches the node it previewed.
 */
const previews = new Map<string, Replaced>()

/**
 * Previews one inline declaration on the node at `index`, or puts the
 * replaced one back on null. A written step needs no putting back, since the
 * page reloads with the written bytes.
 */
function previewStyle(
  index: number,
  property: string,
  value: string | null,
): void {
  const at = `${index}:${property}`
  const target = elementAt(document, index)
  const node = target instanceof HTMLElement ? target : null
  const replaced = previews.get(at)
  if (value === null) {
    previews.delete(at)
    if (!replaced || replaced.element !== node || !node) return
    if (replaced.value !== '') {
      node.style.setProperty(property, replaced.value, replaced.priority)
    } else if (replaced.attribute === null) {
      node.removeAttribute('style')
    } else {
      node.setAttribute('style', replaced.attribute)
    }
    if (node.getAttribute('style') === '') node.removeAttribute('style')
    return
  }
  if (!node) return
  if (replaced?.element !== node) {
    previews.set(at, {
      element: node,
      value: node.style.getPropertyValue(property),
      priority: node.style.getPropertyPriority(property),
      attribute: node.getAttribute('style'),
    })
  }
  node.style.setProperty(property, value, 'important')
}

/** The properties the last step previewed on each element, by its index, in the order set. */
const steps = new Map<number, readonly string[]>()

/**
 * Previews one drag step on the node at `index` in the last step's place, all
 * in the one task, so nothing paints between. Puts back newest first, since a
 * put-back may restore a `style` holding earlier previews.
 */
function previewStep(
  index: number,
  declarations: readonly PreviewDeclaration[],
): void {
  for (const property of (steps.get(index) ?? []).toReversed()) {
    previewStyle(index, property, null)
  }
  for (const { property, value } of declarations) {
    previewStyle(index, property, value)
  }
  if (declarations.length === 0) steps.delete(index)
  else {
    steps.set(
      index,
      declarations.map(({ property }) => property),
    )
  }
}

/** The ops that change the live page with nothing written, `announce` telling the board a restamp's hash. */
export function previewHandlers(announce: () => void): Handlers {
  return {
    'preview-style': ({ index, property, value }) => {
      previewStyle(index, property, value)
      return null
    },
    'preview-styles': ({ index, declarations }) => {
      const element = elementAt(document, index)
      const step = () => {
        previewStep(index, declarations)
        return shownMeasure(index)
      }
      if (!(element instanceof HTMLElement)) return step()
      const { value, at } = drawTogether(element, step)
      return value && { ...value, at }
    },
    // A write of exactly what the previews show landed with no reload, so a later cancel restores the written value.
    'keep-previews': () => {
      previews.clear()
      steps.clear()
      return null
    },
    // Moves the frame route's stamp to a hash whose bytes the page already shows.
    restamp: ({ hash }) => {
      const stamp = document.querySelector(`style[${LOOK_MARKER}]`)
      if (!stamp) return false
      stamp.setAttribute(RENDERED_HASH, hash)
      announce()
      return true
    },
  }
}
