import { ASSETS_FOLDER } from '@/shared/board-files'
import { COMPONENTS_FOLDER } from '@/shared/components'

import type { Main } from './mains'

/**
 * A project's `components.js`, a module defining each main's tag, served
 * beside its `assets/` so the mains' own links resolve from the script's URL
 * wherever the board, the phone link, or a published copy serves it.
 */
export function componentScript(mains: readonly Main[]): string {
  const definitions = Object.fromEntries(
    mains.map(({ name, definition }) => [name, definition]),
  )
  const folder = `${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/`
  return `(${defineMains.toString()})(${JSON.stringify(definitions)},new URL(${JSON.stringify(folder)},import.meta.url).href)\n`
}

/**
 * Runs in the frame, defining each tag with a shadow root cloned from its markup, its relative links pointed at `base` first, since a shadow root resolves them against the frame's page.
 * A tag the page already defined keeps its definition. Self-contained, as it ships as source.
 */
export function defineMains(mains: Record<string, string>, base: string): void {
  const relative = (url: string): boolean =>
    url !== '' && !/^(?:[a-z][a-z0-9+.-]*:|[#/?])/i.test(url)
  const rebase = (url: string): string =>
    relative(url.trim()) ? new URL(url.trim(), base).href : url
  const rebaseCss = (css: string): string =>
    css
      .replace(
        /url\(\s*(['"]?)(.*?)\1\s*\)/gi,
        (_, quote: string, url: string) =>
          `url(${quote}${rebase(url)}${quote})`,
      )
      .replace(
        /@import\s+(['"])(.*?)\1/gi,
        (_, quote: string, url: string) =>
          `@import ${quote}${rebase(url)}${quote}`,
      )
  for (const [name, markup] of Object.entries(mains)) {
    if (customElements.get(name) !== undefined) continue
    const template = document.createElement('template')
    template.innerHTML = markup
    for (const element of template.content.querySelectorAll('*')) {
      for (const attribute of ['src', 'href', 'poster', 'data', 'xlink:href']) {
        const value = element.getAttribute(attribute)
        if (value !== null) element.setAttribute(attribute, rebase(value))
      }
      const srcset = element.getAttribute('srcset')
      if (srcset !== null) {
        const candidates = srcset.split(',').map((candidate) => {
          const [url = '', ...descriptors] = candidate.trim().split(/\s+/)
          return [rebase(url), ...descriptors].join(' ')
        })
        element.setAttribute('srcset', candidates.join(', '))
      }
      const style = element.getAttribute('style')
      if (style !== null) element.setAttribute('style', rebaseCss(style))
      if (element.localName === 'style') {
        element.textContent = rebaseCss(element.textContent ?? '')
      }
    }
    customElements.define(
      name,
      class extends HTMLElement {
        constructor() {
          super()
          this.attachShadow({ mode: 'open' }).append(
            template.content.cloneNode(true),
          )
        }
      },
    )
  }
}
