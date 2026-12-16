import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { findAction } from '@/client/actions/registry'
import type { TokenTable } from '@/shared/records/tokens'

import { nextTextSize, noteTextSize, SHAPES, usePlaceTools } from './tool'

describe('usePlaceTools', () => {
  it('names each shape row in the palette with the article its word takes', () => {
    const { unmount } = renderHook(() => usePlaceTools())

    const labels = SHAPES.map((row) => findAction(row.id)?.command?.label)

    expect(labels).toEqual([
      'Add a rectangle',
      'Add an ellipse',
      'Add a divider',
    ])
    unmount()
  })
})

describe('the size a new Text starts at', () => {
  afterEach(() => {
    noteTextSize('')
  })

  /** A project whose token table names these tokens. */
  const withTokens =
    (...names: string[]) =>
    async (): Promise<TokenTable> => ({
      sheets: [],
      tokens: names.map((name) => ({
        name,
        group: 'other',
        light: '20px',
        dark: null,
        sheet: 'tokens.css',
        overrides: false,
      })),
    })

  it('is 32 px in a new tab', async () => {
    expect(await nextTextSize('studio', withTokens())).toBe('32px')
  })

  it('is the size last set', async () => {
    noteTextSize('12px')
    noteTextSize('40px')

    expect(await nextTextSize('studio', withTokens())).toBe('40px')
  })

  it('keeps a token as the token where the project has it', async () => {
    noteTextSize('var(--text-lg)')

    expect(await nextTextSize('studio', withTokens('--text-lg'))).toBe(
      'var(--text-lg)',
    )
  })

  it('starts over in a project without that token, or one whose tokens do not read', async () => {
    noteTextSize('var(--text-lg)')

    expect(await nextTextSize('other', withTokens('--gap'))).toBe('32px')
    expect(await nextTextSize('other', async () => null)).toBe('32px')
  })

  it('starts over once the size is cleared', async () => {
    noteTextSize('40px')
    noteTextSize('')

    expect(await nextTextSize('studio', withTokens())).toBe('32px')
  })
})
