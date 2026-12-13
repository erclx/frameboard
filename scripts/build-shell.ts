// Writes the home loading shell into the built page after `vite build`, as one
// inline script holding the pieces `render.tsx` draws and the `fill.ts` that
// assembles them, so a board switch paints the rail in its first frame.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { JSDOM } from 'jsdom'
import { build, type Rolldown } from 'vite'

import type { ShellPieces } from '../src/client/shell/fill'

/** Where `src/client/index.html` asks for the shell, in the head ahead of the stylesheet Vite adds, so no sheet holds it. */
const SLOT = '<!-- frameboard:shell -->'

const repo = fileURLToPath(new URL('..', import.meta.url))
const configFile = join(repo, 'vite.config.ts')
const page = join(repo, 'dist/client/index.html')
// Inside the repository, so the render's bare imports resolve from its node_modules.
const scratch = join(repo, 'dist/.shell')

rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch, { recursive: true })
try {
  const html = readFileSync(page, 'utf8')
  if (!html.includes(SLOT)) {
    throw new Error(`${page} holds no ${SLOT} for the shell`)
  }
  const shell = `<script>${await fillScript(await renderPieces())}</script>`
  writeFileSync(page, html.replace(SLOT, shell))
  console.log(`Wrote the home shell into ${page}, ${shell.length} bytes`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

/** The pieces, from the components rendered through Vite's SSR build. */
async function renderPieces(): Promise<ShellPieces> {
  const outDir = join(scratch, 'render')
  await build({
    configFile,
    logLevel: 'warn',
    build: {
      ssr: join(repo, 'src/client/shell/render.tsx'),
      outDir,
      emptyOutDir: true,
      copyPublicDir: false,
    },
  })
  let shell: typeof import('../src/client/shell/render')
  try {
    shell = await import(pathToFileURL(join(outDir, 'render.js')).href)
  } catch (error) {
    throw new Error(
      'The shell render failed to load, likely a module it imports touching the browser at load',
      { cause: error },
    )
  }
  return shell.shellPieces(new JSDOM('').window.document)
}

/**
 * The fill and its pieces as one classic script, which runs as the page parses,
 * ahead of the module script.
 */
async function fillScript(pieces: ShellPieces): Promise<string> {
  const entry = join(scratch, 'fill.ts')
  const fill = join(repo, 'src/client/shell/fill.ts')
  const data = JSON.stringify(pieces)
  writeFileSync(
    entry,
    `import { fillShell } from ${JSON.stringify(fill)}\nfillShell(document, location.href, ${data})\n`,
  )
  const output = (await build({
    configFile,
    logLevel: 'warn',
    build: {
      lib: { entry, formats: ['iife'], name: 'frameboardShell' },
      outDir: join(scratch, 'fill'),
      write: false,
      copyPublicDir: false,
      minify: true,
    },
  })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[]
  const [chunk] = (Array.isArray(output) ? output : [output]).flatMap(
    (each) => each.output,
  )
  if (chunk?.type !== 'chunk') throw new Error('The fill built no script')
  // The minifier writes each escaped `<` back raw, so refuse what would end or nest the script.
  const breaks = /<\/script|<script|<!--/i.exec(chunk.code)
  if (breaks) {
    throw new Error(
      `The fill script holds ${breaks[0]}, which would break the page`,
    )
  }
  return chunk.code.trim()
}
