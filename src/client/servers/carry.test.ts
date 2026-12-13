import { beforeEach, describe, expect, it } from 'vitest'

import { setCharacterKeys } from '@/client/actions/character-keys'
import { railStore } from '@/client/home/rail/collapse'
import { recentStore } from '@/client/home/rail/recent'
import { BOARDS_MAX_LENGTH } from '@/shared/switch-carry'

import { carryFor, landCarry, takeCarriedBoards } from './carry'
import type { RecentBoard } from './servers'

const HERE: RecentBoard = {
  root: '/home/ada/alpha',
  name: 'alpha',
  folder: '~',
  running: true,
  self: true,
  missing: false,
}
const THERE: RecentBoard = {
  root: '/home/ada/beta',
  name: 'beta',
  folder: '~',
  running: false,
  self: false,
  missing: false,
}

/** The carry for a switch to `target`, as the landing page reads it. */
function landed(target: string) {
  const query = new URLSearchParams(carryFor(target))
  return { query, boards: takeCarriedBoards(query.get('boards')) }
}

describe('carryFor', () => {
  beforeEach(() => {
    localStorage.clear()
    railStore.setState({ collapsed: false })
    recentStore.setState({ boards: [HERE, THERE] })
    setCharacterKeys(true)
  })

  it('carries the rail list with the target marked open and running', () => {
    expect(landed(THERE.root).boards).toEqual([
      { ...HERE, self: false },
      { ...THERE, self: true, running: true },
    ])
  })

  it('carries the rail or strip, the home layout, and the single-key switch', () => {
    railStore.setState({ collapsed: true })
    localStorage.setItem('frameboard.home.layout', 'list')
    setCharacterKeys(false)

    const { query } = landed(THERE.root)

    expect([query.get('rail'), query.get('layout'), query.get('keys')]).toEqual(
      ['strip', 'list', 'off'],
    )
  })

  it('carries no list before the rail has read one', () => {
    recentStore.setState({ boards: null })

    expect(landed(THERE.root).query.has('boards')).toBe(false)
  })

  it('carries no list past the bound a landing accepts', () => {
    const many = Array.from({ length: 200 }, (_, at) => ({
      ...THERE,
      root: `/home/ada/${'deep/'.repeat(20)}board-${at}`,
    }))
    recentStore.setState({ boards: many })

    expect(JSON.stringify(many).length).toBeGreaterThan(BOARDS_MAX_LENGTH)
    expect(landed(THERE.root).query.has('boards')).toBe(false)
  })
})

describe('takeCarriedBoards', () => {
  it('reads nothing from a link with no list', () => {
    expect(takeCarriedBoards(null)).toBeNull()
  })

  it.each([
    ['not JSON', '{'],
    ['not a list', '{"root":"/a"}'],
    [
      'a row missing its root',
      '[{"name":"a","folder":"~","running":true,"self":false,"missing":false}]',
    ],
    [
      'a row with an unknown field',
      `[${JSON.stringify({ ...THERE, port: 1 })}]`,
    ],
  ])('drops a list that is %s', (_, raw) => {
    expect(takeCarriedBoards(raw)).toBeNull()
  })
})

describe('landCarry', () => {
  beforeEach(() => recentStore.setState({ boards: null }))

  it('seeds the rail with the carried list and drops the carry from the address', () => {
    const href = `http://127.0.0.1:4174/?landing=home&theme=dark&rail=strip&boards=${encodeURIComponent(JSON.stringify([THERE]))}`

    expect(landCarry(href)).toBe(
      'http://127.0.0.1:4174/?landing=home&theme=dark',
    )
    expect(recentStore.getState().boards).toEqual([THERE])
  })

  it('leaves an address with no carry alone', () => {
    expect(landCarry('http://127.0.0.1:4174/?landing=home')).toBeNull()
    expect(recentStore.getState().boards).toBeNull()
  })

  it('drops an unreadable list without seeding the rail', () => {
    expect(landCarry('http://127.0.0.1:4174/?boards=%7B')).toBe(
      'http://127.0.0.1:4174/',
    )
    expect(recentStore.getState().boards).toBeNull()
  })
})
