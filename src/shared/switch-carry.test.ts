import { describe, expect, it } from 'vitest'

import { BOARDS_MAX_LENGTH, carriedPairs } from './switch-carry'

/** A query reader over `entries`, as the redeem route and the landing page read one. */
function query(entries: Record<string, string>) {
  return (name: string) => entries[name]
}

describe('carriedPairs', () => {
  it('keeps each carried choice holding one of its values, in a fixed order', () => {
    expect(
      carriedPairs(
        query({ keys: 'off', layout: 'list', rail: 'strip', boards: '[]' }),
      ),
    ).toEqual([
      ['rail', 'strip'],
      ['layout', 'list'],
      ['keys', 'off'],
      ['boards', '[]'],
    ])
  })

  it('drops a choice outside its values and anything it does not carry', () => {
    expect(
      carriedPairs(
        query({ rail: 'wide', layout: 'grid', keys: '', ticket: 't1' }),
      ),
    ).toEqual([['layout', 'grid']])
  })

  it('drops a board list past its length bound', () => {
    const long = `[${'"x",'.repeat(BOARDS_MAX_LENGTH)}"x"]`

    expect(carriedPairs(query({ boards: long }))).toEqual([])
  })

  it('carries nothing from a link with no carry', () => {
    expect(carriedPairs(query({}))).toEqual([])
  })
})
