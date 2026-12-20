import '../styles.css'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { CHARACTER_KEYS_KEY } from '@/client/actions/character-keys'
import { LAYOUT_KEY } from '@/client/home/layout'
import { RAIL_KEY } from '@/client/home/rail/collapse'
import { noteArrival } from '@/client/home/rail/expect'
import { SORT_KEY } from '@/client/home/sort'
import { takeCarriedBoards } from '@/client/servers/carry'
import type { RecentBoard } from '@/client/servers/servers'
import { PUBLISHED_META } from '@/shared/publish'

import { carriedBoards, fillShell, SHELL_KEYS, type ShellPieces } from './fill'
import { shellPieces } from './render'

const ORIGIN = 'http://127.0.0.1:6200'

function board(overrides: Partial<RecentBoard> = {}): RecentBoard {
  return {
    root: '/home/ada/Documents/Frameboard',
    name: 'Frameboard',
    folder: '~/Documents/Frameboard',
    running: true,
    self: true,
    missing: false,
    ...overrides,
  }
}

const CLIENT = board({
  root: '/home/ada/repos/client-site',
  name: 'client-site',
  folder: '~/repos/client-site',
  self: false,
})

function landing(params: Record<string, string>, path = '/'): string {
  return `${ORIGIN}${path}?${new URLSearchParams(params).toString()}`
}

let page: HTMLElement
let pieces: ShellPieces

function root(): HTMLElement {
  const found = document.getElementById('root')
  if (!found) throw new Error('No root')
  return found
}

/** The navs that show at this width, since the rail draws its strip beside it. */
function shownNavs(): HTMLElement[] {
  return [...root().querySelectorAll<HTMLElement>('nav')].filter(
    (nav) => getComputedStyle(nav).display !== 'none',
  )
}

function placeholders(): NodeListOf<Element> {
  return root().querySelectorAll('[data-placeholder]')
}

beforeEach(() => {
  localStorage.clear()
  noteArrival('')
  page = document.createElement('div')
  pieces = shellPieces(document)
  page.innerHTML = '<div id="root"></div>'
  document.body.append(page)
})

afterEach(() => {
  page.remove()
  document.querySelector(`meta[name="${PUBLISHED_META}"]`)?.remove()
  localStorage.clear()
  noteArrival('')
})

describe('the static home shell', () => {
  it('draws the wordmark header and a first visit of placeholders with no rail', () => {
    fillShell(document, `${ORIGIN}/`, pieces)

    expect(root().querySelector('header')).toHaveTextContent('Frameboard')
    expect(root().querySelector('nav')).toBeNull()
    expect(placeholders()).toHaveLength(4)
  })

  it('draws the carried rows and the open board in the header on a switch landing', () => {
    fillShell(
      document,
      landing({ landing: 'home', boards: JSON.stringify([board(), CLIENT]) }),
      pieces,
    )

    const [rail] = shownNavs()
    expect(
      rail?.querySelector(
        '[aria-label="Frameboard, ~/Documents/Frameboard, open here"]',
      ),
    ).toHaveAttribute('aria-current', 'true')
    expect(
      rail?.querySelector(
        '[aria-label="client-site, ~/repos/client-site, running"]',
      ),
    ).toHaveTextContent('~/repos/client-site')
    expect(root().querySelector('header')).toHaveTextContent('Frameboard')
  })

  it('draws a stopped and a missing board as the rail reads them', () => {
    const stopped = board({
      root: '/a',
      name: 'a',
      folder: '~/a',
      self: false,
      running: false,
    })
    const gone = {
      ...stopped,
      root: '/b',
      name: 'b',
      folder: '~/b',
      missing: true,
    }

    fillShell(
      document,
      landing({ landing: 'home', boards: JSON.stringify([stopped, gone]) }),
      pieces,
    )

    expect(
      root().querySelector('[aria-label="a, ~/a, stopped"]'),
    ).not.toBeNull()
    expect(
      root().querySelector('[aria-label="b, folder not found, ~/b"]'),
    ).toHaveTextContent('Folder not found')
  })

  it('draws the strip of initials a switch carried', () => {
    fillShell(
      document,
      landing({
        landing: 'home',
        rail: 'strip',
        boards: JSON.stringify([board(), CLIENT]),
      }),
      pieces,
    )

    const [strip] = shownNavs()
    expect(shownNavs()).toHaveLength(1)
    expect(strip?.getBoundingClientRect().width).toBe(60)
    expect(
      strip?.querySelector('[aria-label^="client-site,"]'),
    ).toHaveTextContent('CS')
  })

  it('draws the stored strip on a landing that carried none', () => {
    localStorage.setItem(RAIL_KEY, 'strip')

    fillShell(document, landing({ landing: 'home' }), pieces)

    expect(shownNavs()[0]?.getBoundingClientRect().width).toBe(60)
  })

  it('says what fills the rail beside a lone carried board', () => {
    fillShell(
      document,
      landing({ landing: 'home', boards: JSON.stringify([board()]) }),
      pieces,
    )

    expect(shownNavs()[0]).toHaveTextContent('Boards you open show here')
  })

  it('draws the rail with no rows where this origin last wrote and nothing was carried', () => {
    localStorage.setItem('frameboard.home.wrote', 'true')

    fillShell(document, `${ORIGIN}/`, pieces)

    const [rail] = shownNavs()
    expect(rail?.querySelectorAll('li')).toHaveLength(0)
    expect(rail).not.toHaveTextContent('Boards you open show here')
  })

  it('keeps markup in a carried name and folder as text', () => {
    const name = '<img src=x onerror="window.hit=1">'
    fillShell(
      document,
      landing({
        landing: 'home',
        boards: JSON.stringify([
          board(),
          board({ root: '/x', name, folder: name, self: false }),
        ]),
      }),
      pieces,
    )

    expect(root().querySelector('img')).toBeNull()
    expect(
      root().querySelector(`[aria-label^="${CSS.escape(name)}"]`),
    ).not.toBeNull()
  })

  it('draws the carried list layout at the stored count', () => {
    localStorage.setItem('frameboard.home.count', '2')

    fillShell(document, landing({ layout: 'list' }), pieces)

    expect(placeholders()).toHaveLength(2)
    expect(root().querySelector('main')).toHaveTextContent('Name')
  })

  it('names the stored sort', () => {
    localStorage.setItem(SORT_KEY, 'name')

    fillShell(document, `${ORIGIN}/`, pieces)

    expect(root().querySelector('main button')).toHaveTextContent('Sort: Name')
  })

  it('draws nothing off home', () => {
    fillShell(document, `${ORIGIN}/p/drawings`, pieces)

    expect(root().childNodes).toHaveLength(0)
  })

  it('draws nothing in a published copy', () => {
    const meta = document.createElement('meta')
    meta.name = PUBLISHED_META
    document.head.append(meta)

    fillShell(document, `${ORIGIN}/`, pieces)

    expect(root().childNodes).toHaveLength(0)
  })

  it('draws into #root once the page inserts it, ahead of any frame', async () => {
    page.replaceChildren()

    fillShell(document, `${ORIGIN}/`, pieces)
    page.innerHTML = '<div id="root"></div>'
    await Promise.resolve()

    expect(placeholders()).toHaveLength(4)
  })

  it('draws over nothing React already drew', () => {
    root().textContent = 'drawn'

    fillShell(document, `${ORIGIN}/`, pieces)

    expect(root()).toHaveTextContent(/^drawn$/)
  })
})

describe('the carried choices', () => {
  it('stores each carried choice on any page, before any module reads it', () => {
    fillShell(
      document,
      landing({ rail: 'strip', layout: 'list', keys: 'off' }, '/p/drawings'),
      pieces,
    )

    expect(localStorage.getItem(RAIL_KEY)).toBe('strip')
    expect(localStorage.getItem(LAYOUT_KEY)).toBe('list')
    expect(localStorage.getItem(CHARACTER_KEYS_KEY)).toBe('off')
  })

  it('stores no choice outside its values', () => {
    localStorage.setItem(RAIL_KEY, 'rail')

    fillShell(document, landing({ rail: 'wide' }), pieces)

    expect(localStorage.getItem(RAIL_KEY)).toBe('rail')
  })

  it.each([
    ['rail', RAIL_KEY],
    ['layout', LAYOUT_KEY],
    ['keys', CHARACTER_KEYS_KEY],
    ['sort', SORT_KEY],
  ] as const)('reads %s under the key its store writes', (name, key) => {
    expect(SHELL_KEYS[name]).toBe(key)
  })
})

describe('carriedBoards', () => {
  it.each([
    ['a list of boards', JSON.stringify([board(), CLIENT])],
    ['an empty list', '[]'],
    [
      'a board with an unknown field',
      JSON.stringify([{ ...board(), port: 1 }]),
    ],
    ['a board with no root', JSON.stringify([board({ root: '' })])],
    ['a board missing a field', JSON.stringify([{ root: '/a', name: 'a' }])],
    ['an object', JSON.stringify(board())],
    ['text that is not JSON', '[{'],
  ])('reads %s as the rail does', (_, raw) => {
    expect(carriedBoards(raw)).toEqual(takeCarriedBoards(raw))
  })
})
