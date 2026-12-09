import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  forgetBoard,
  readRecentBoards,
  RECENT_CAP,
  recentPath,
  recordBoard,
} from './recent'

describe('recent boards', () => {
  let state: string
  let boards: string
  let env: NodeJS.ProcessEnv

  beforeEach(() => {
    state = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'frameboard-recent-')),
    )
    boards = join(state, 'boards')
    env = {
      XDG_STATE_HOME: join(state, 'state'),
      LOCALAPPDATA: join(state, 'state'),
    }
  })

  afterEach(() => {
    rmSync(state, { recursive: true, force: true })
  })

  function board(name: string): string {
    const path = join(boards, name)
    mkdirSync(path, { recursive: true })
    return path
  }

  const roots = async () =>
    (await readRecentBoards(env)).map((entry) => entry.root)

  it('sits beside the servers folder under the state folder', () => {
    expect(recentPath(env)).toBe(
      join(state, 'state', 'frameboard', 'recent.json'),
    )
  })

  it('records each served root, newest first', async () => {
    await recordBoard(board('a'), env, new Date('2026-12-09T10:00:00.000Z'))
    await recordBoard(board('b'), env, new Date('2026-12-09T11:00:00.000Z'))

    expect(await readRecentBoards(env)).toEqual([
      { root: join(boards, 'b'), openedAt: '2026-12-09T11:00:00.000Z' },
      { root: join(boards, 'a'), openedAt: '2026-12-09T10:00:00.000Z' },
    ])
  })

  it('moves a root served again to the top rather than listing it twice', async () => {
    await recordBoard(board('a'), env)
    await recordBoard(board('b'), env)
    await recordBoard(join(boards, 'a'), env)

    expect(await roots()).toEqual([join(boards, 'a'), join(boards, 'b')])
  })

  it('matches a root by realpath, through a symlink or a trailing slash', async () => {
    await recordBoard(board('a'), env)
    symlinkSync(join(boards, 'a'), join(boards, 'link'), 'junction')
    await recordBoard(join(boards, 'link'), env)
    await recordBoard(`${join(boards, 'a')}${sep}`, env)

    expect(await roots()).toEqual([join(boards, 'a')])
  })

  it(`keeps the ${RECENT_CAP} newest`, async () => {
    for (let index = 0; index <= RECENT_CAP; index++) {
      await recordBoard(board(`b${index}`), env)
    }

    const listed = await roots()
    expect(listed).toHaveLength(RECENT_CAP)
    expect(listed[0]).toBe(join(boards, `b${RECENT_CAP}`))
    expect(listed).not.toContain(join(boards, 'b0'))
  })

  it('forgets a root and leaves its folder', async () => {
    await recordBoard(board('a'), env)
    await recordBoard(board('b'), env)

    expect(await forgetBoard(join(boards, 'a'), env)).toBe(true)
    expect(await forgetBoard(join(boards, 'gone'), env)).toBe(false)

    expect(await roots()).toEqual([join(boards, 'b')])
    expect(realpathSync(join(boards, 'a'))).toBe(join(boards, 'a'))
  })

  it('reads a missing file as empty', async () => {
    expect(await readRecentBoards(env)).toEqual([])
  })

  it('reads an unparsable file as empty and records over it', async () => {
    mkdirSync(join(state, 'state', 'frameboard'), { recursive: true })
    writeFileSync(recentPath(env), '{ not json')

    expect(await readRecentBoards(env)).toEqual([])
    await recordBoard(board('a'), env)
    expect(await roots()).toEqual([join(boards, 'a')])
  })

  it('keeps keys it does not know through a write', async () => {
    mkdirSync(join(state, 'state', 'frameboard'), { recursive: true })
    writeFileSync(
      recentPath(env),
      JSON.stringify({
        version: 1,
        pinned: ['x'],
        boards: [
          { root: board('a'), openedAt: '2026-12-01T00:00:00.000Z', tag: 1 },
        ],
      }),
    )

    await recordBoard(board('b'), env)

    const written = JSON.parse(readFileSync(recentPath(env), 'utf8'))
    expect(written.pinned).toEqual(['x'])
    expect(written.boards[1]).toMatchObject({ root: join(boards, 'a'), tag: 1 })
  })
})
