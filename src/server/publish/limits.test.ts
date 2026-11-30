import { describe, expect, it } from 'vitest'

import { limitWarnings } from './limits'

const MIB = 1024 * 1024

function filesOf(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    path: `frames/studio/home/f${index}.html`,
    bytes: 10,
  }))
}

describe('limitWarnings', () => {
  it('passes a file of exactly 25 MiB', () => {
    expect(limitWarnings([{ path: 'a.mp4', bytes: 25 * MIB }])).toEqual([])
  })

  it('warns on a file one byte past 25 MiB, naming it', () => {
    expect(limitWarnings([{ path: 'a.mp4', bytes: 25 * MIB + 1 }])).toEqual([
      {
        code: 'file-too-large',
        path: 'a.mp4',
        message: expect.stringContaining('a.mp4') as string,
      },
    ])
  })

  it('passes a folder of exactly 20,000 files', () => {
    expect(limitWarnings(filesOf(20_000))).toEqual([])
  })

  it('warns once on a folder of 20,001 files', () => {
    expect(limitWarnings(filesOf(20_001))).toEqual([
      {
        code: 'too-many-files',
        path: '.',
        message: expect.stringContaining('20,001') as string,
      },
    ])
  })
})
