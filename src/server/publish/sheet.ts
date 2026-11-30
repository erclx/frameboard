import { readFile, stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

/** A token sheet ready for a static host, and each import it had to leave out. */
export interface InlinedSheet {
  css: string
  /** Each `@import` target dropped, as the sheet spelled it, in the order met. */
  dropped: string[]
}

/** A comment, kept as it stands, or an `@import` with its target and conditions. */
const IMPORT =
  /\/\*[\s\S]*?\*\/|@import\s+(?:url\(\s*(['"]?)([^'")]*)\1\s*\)|(['"])([^'"]*)\3)\s*([^;]*);/g

/** A target a browser fetches as it stands, so the host needs nothing of it. */
const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

/**
 * Inlines each `@import` of the sheet at `from` that resolves to a file beside
 * it, and drops each it cannot resolve, such as a bare package name a bundler
 * reads, since a static host answers it 404. A remote import is kept, moved
 * to the top, where a browser reads an `@import` alone. An import of a file
 * `served` names stays as written, since the copy serves it beside the sheet.
 */
export async function inlineSheet(
  css: string,
  from: string,
  served: (file: string) => boolean = () => false,
): Promise<InlinedSheet> {
  const dropped: string[] = []
  const kept: string[] = []
  const body = await inlineInto(css, from, new Set([resolve(from)]), {
    dropped,
    kept,
    served,
  })
  return {
    css: kept.length === 0 ? body : `${kept.join('\n')}\n${body}`,
    dropped,
  }
}

async function inlineInto(
  css: string,
  from: string,
  seen: ReadonlySet<string>,
  found: {
    dropped: string[]
    kept: string[]
    served: (file: string) => boolean
  },
): Promise<string> {
  const parts: (string | Promise<string>)[] = []
  let last = 0
  for (const match of css.matchAll(IMPORT)) {
    parts.push(css.slice(last, match.index))
    last = match.index + match[0].length
    if (match[0].startsWith('/*')) {
      parts.push(match[0])
      continue
    }
    const target = match[2] ?? match[4] ?? ''
    if (REMOTE.test(target)) {
      found.kept.push(match[0])
      continue
    }
    const file = resolve(dirname(from), target.replace(/[?#].*$/, ''))
    if (seen.has(file)) continue
    const text = await readSheet(file)
    if (text === null) {
      found.dropped.push(target)
      continue
    }
    if (found.served(file)) {
      parts.push(match[0])
      continue
    }
    const inner = await inlineInto(text, file, new Set([...seen, file]), found)
    parts.push(wrapped(inner, match[5]?.trim() ?? ''))
  }
  parts.push(css.slice(last))
  return (await Promise.all(parts)).join('')
}

/** An imported sheet's text inside the layer, support, and media its import named. */
function wrapped(css: string, conditions: string): string {
  let rest = conditions
  let layer: string | null = null
  const named = /^layer(?:\(([^)]*)\))?\s*/.exec(rest)
  if (named) {
    layer = named[1]?.trim() ?? ''
    rest = rest.slice(named[0].length)
  }
  let supports: string | null = null
  const supported = /^supports\(([^)]*)\)\s*/.exec(rest)
  if (supported) {
    supports = supported[1]?.trim() ?? ''
    rest = rest.slice(supported[0].length)
  }
  let out = css
  if (rest !== '') out = `@media ${rest} {\n${out}\n}`
  if (supports !== null) out = `@supports (${supports}) {\n${out}\n}`
  if (layer !== null) out = `@layer${layer ? ` ${layer}` : ''} {\n${out}\n}`
  return out
}

async function readSheet(file: string): Promise<string | null> {
  try {
    if (!(await stat(file)).isFile()) return null
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}
