import { describe, expect, it } from 'vitest'

import { folderKey } from './folders'

describe('folderKey', () => {
  it('reads two spellings differing in case and surrounding space as one folder', () => {
    expect(folderKey(' Client ')).toBe('client')
    expect(folderKey('CLIENT')).toBe('client')
  })
})
