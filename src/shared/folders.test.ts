import { describe, expect, it } from 'vitest'

import { folderKey, foldersOf } from './folders'

describe('folderKey', () => {
  it('reads two spellings differing in case and surrounding space as one folder', () => {
    expect(folderKey(' Client ')).toBe('client')
    expect(folderKey('CLIENT')).toBe('client')
  })
})

describe('foldersOf', () => {
  const filed = (group: string | null, createdAt: string | null = null) => ({
    group,
    createdAt,
    archived: false,
  })

  it('reads a folder no one recorded as made when its first project was', () => {
    expect(
      foldersOf(
        [],
        [
          filed('Client', '2026-09-03T08:00:00.000Z'),
          filed('client'),
          filed('Client', '2026-09-02T08:00:00.000Z'),
          filed(null, '2026-09-01T08:00:00.000Z'),
        ],
      ),
    ).toEqual([{ name: 'Client', createdAt: '2026-09-02T08:00:00.000Z' }])
  })

  it('keeps a recorded name and time over what its projects say', () => {
    const recorded = { name: 'Client', createdAt: '2026-12-01T08:00:00.000Z' }

    expect(
      foldersOf([recorded], [filed('CLIENT', '2026-09-02T08:00:00.000Z')]),
    ).toEqual([recorded])
  })

  it('names no folder only an archived project sits in', () => {
    expect(foldersOf([], [{ ...filed('Client'), archived: true }])).toEqual([])
  })
})
