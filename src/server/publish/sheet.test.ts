import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { inlineSheet } from './sheet'

describe('inlineSheet', () => {
  let board: TempBoard | undefined

  afterEach(() => {
    board?.cleanup()
    board = undefined
  })

  function sheetIn(files: Record<string, string>): string {
    board = writeBoard(files)
    return join(board.root, 'tokens.css')
  }

  it('inlines an import that resolves to a file beside the sheet', async () => {
    const from = sheetIn({ 'parts/colors.css': ':root { --ink: #111; }' })

    const result = await inlineSheet(
      "@import './parts/colors.css';\nbody { color: var(--ink); }",
      from,
    )

    expect(result).toEqual({
      css: ':root { --ink: #111; }\nbody { color: var(--ink); }',
      dropped: [],
    })
  })

  it('drops a bare package import and keeps the rest of the sheet', async () => {
    const from = sheetIn({})

    const result = await inlineSheet(
      '@import "tailwindcss";\n@import url(tw-animate-css);\n:root { --ink: #111; }',
      from,
    )

    expect(result).toEqual({
      css: '\n\n:root { --ink: #111; }',
      dropped: ['tailwindcss', 'tw-animate-css'],
    })
  })

  it('keeps a remote import, moved ahead of the inlined rules', async () => {
    const from = sheetIn({ 'base.css': 'a { color: red; }' })

    const result = await inlineSheet(
      "@import './base.css';\n@import url('https://fonts.example/a.css');",
      from,
    )

    expect(result.css).toBe(
      "@import url('https://fonts.example/a.css');\na { color: red; }\n",
    )
  })

  it('wraps an inlined import in the layer and media it names', async () => {
    const from = sheetIn({ 'print.css': 'a { color: black; }' })

    const result = await inlineSheet(
      "@import './print.css' layer(base) print;",
      from,
    )

    expect(result.css).toBe(
      '@layer base {\n@media print {\na { color: black; }\n}\n}',
    )
  })

  it('leaves an import of a file the copy serves as written', async () => {
    const from = sheetIn({ 'assets/brand.css': 'a { color: red; }' })
    const served = join(board?.root ?? '', 'assets', 'brand.css')

    const result = await inlineSheet(
      "@import './assets/brand.css';",
      from,
      (file) => file === served,
    )

    expect(result).toEqual({
      css: "@import './assets/brand.css';",
      dropped: [],
    })
  })

  it('leaves an import inside a comment as written', async () => {
    const from = sheetIn({})

    const result = await inlineSheet("/* @import 'gone.css'; */", from)

    expect(result).toEqual({ css: "/* @import 'gone.css'; */", dropped: [] })
  })

  it('inlines a sheet that imports itself back only once', async () => {
    const from = sheetIn({ 'a.css': "@import './tokens.css';\na {}" })

    const result = await inlineSheet("@import './a.css';\nb {}", from)

    expect(result.css).toBe('\na {}\nb {}')
  })
})
