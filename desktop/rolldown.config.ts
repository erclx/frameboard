import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { defineConfig, type Plugin } from 'rolldown'

// The server's own modules, so `recent.json` and each address file have one reader.
const resolve = {
  alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
}

const external = ['electron']

/** The start card's page, mark, and face, each shipped beside its script, and the window's Linux icon beside `main.js`. */
const START_ASSETS = {
  'icon.png': './build/icon.png',
  'start/index.html': './src/start/index.html',
  'start/icon.svg': '../src/client/public/icon.svg',
  'start/geist.woff2':
    '../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
}

/** Ships the start card's files, which the window loads as a `file:` URL. */
function startPage(): Plugin {
  return {
    name: 'start-page',
    async buildStart() {
      for (const [fileName, source] of Object.entries(START_ASSETS)) {
        this.emitFile({
          type: 'asset',
          fileName,
          source: await readFile(new URL(source, import.meta.url)),
        })
      }
    },
  }
}

export default defineConfig([
  {
    input: 'src/index.ts',
    platform: 'node',
    resolve,
    external,
    output: { file: 'out/main.js', format: 'esm' },
  },
  // A sandboxed preload cannot load a module, so it ships as CommonJS.
  {
    input: 'src/start/preload.ts',
    platform: 'node',
    resolve,
    external,
    output: { file: 'out/start/preload.cjs', format: 'cjs' },
  },
  {
    input: 'src/start/start.ts',
    platform: 'browser',
    resolve,
    plugins: [startPage()],
    output: { dir: 'out', entryFileNames: 'start/start.js', format: 'iife' },
  },
])
