import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  forgetBoard,
  isScratchRoot,
  readRecentBoards,
  RECENT_CAP,
  recentPath,
  recordBoard,
  tempFolders,
} from './recent'

/** A temp folder no test's sandbox sits in, resolved so it carries the drive a Windows root does. */
const elsewhere = resolve(sep, 'elsewhere', 'tmp')
/** A temp list leaving out the OS temp folder each test's sandbox sits in. */
const temps = [elsewhere]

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
    await recordBoard(board('a'), env, {
      now: new Date('2026-12-09T10:00:00.000Z'),
      temps,
    })
    await recordBoard(board('b'), env, {
      now: new Date('2026-12-09T11:00:00.000Z'),
      temps,
    })

    expect(await readRecentBoards(env)).toEqual([
      { root: join(boards, 'b'), openedAt: '2026-12-09T11:00:00.000Z' },
      { root: join(boards, 'a'), openedAt: '2026-12-09T10:00:00.000Z' },
    ])
  })

  it('moves a root served again to the top rather than listing it twice', async () => {
    await recordBoard(board('a'), env, { temps })
    await recordBoard(board('b'), env, { temps })
    await recordBoard(join(boards, 'a'), env, { temps })

    expect(await roots()).toEqual([join(boards, 'a'), join(boards, 'b')])
  })

  it('matches a root by realpath, through a symlink or a trailing slash', async () => {
    await recordBoard(board('a'), env, { temps })
    symlinkSync(join(boards, 'a'), join(boards, 'link'), 'junction')
    await recordBoard(join(boards, 'link'), env, { temps })
    await recordBoard(`${join(boards, 'a')}${sep}`, env, { temps })

    expect(await roots()).toEqual([join(boards, 'a')])
  })

  it(`keeps the ${RECENT_CAP} newest`, async () => {
    for (let index = 0; index <= RECENT_CAP; index++) {
      await recordBoard(board(`b${index}`), env, { temps })
    }

    const listed = await roots()
    expect(listed).toHaveLength(RECENT_CAP)
    expect(listed[0]).toBe(join(boards, `b${RECENT_CAP}`))
    expect(listed).not.toContain(join(boards, 'b0'))
  })

  it('forgets a root and leaves its folder', async () => {
    await recordBoard(board('a'), env, { temps })
    await recordBoard(board('b'), env, { temps })

    expect(await forgetBoard(join(boards, 'a'), env, { temps })).toBe(true)
    expect(await forgetBoard(join(boards, 'gone'), env, { temps })).toBe(false)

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
    await recordBoard(board('a'), env, { temps })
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

    await recordBoard(board('b'), env, { temps })

    const written = JSON.parse(readFileSync(recentPath(env), 'utf8'))
    expect(written.pinned).toEqual(['x'])
    expect(written.boards[1]).toMatchObject({
      root: join(boards, 'a'),
      tag: 1,
    })
  })

  describe('the scratch prune', () => {
    const temp = join(sep, 'tmp')
    const scratchTemps = [temp]
    const kept = [
      join(sep, 'home', 'me', 'boards', 'site'),
      join(sep, 'home', 'me', 'app', '.canon', 'board'),
      join(sep, 'home', 'me', 'tmp', 'board'),
      join(sep, 'tmpfiles', 'board'),
      join(sep, 'home', 'me', '.claude', 'jobs', 'j1', 'notes', 'board'),
    ]
    const scratch = [
      join(sep, 'home', 'me', 'app', '.canon', 'tmp', 'pr', 'review-ui', 'b'),
      join(sep, 'home', 'me', 'app', '.claude', 'worktrees', 'wt', 'b'),
      join(temp, 'my-board'),
      join(temp, 'frameboard-e2e-Ab12', '.frameboard'),
      join(sep, 'home', 'me', '.claude', 'jobs', '11b45ba6', 'tmp', 'board'),
      join(
        sep,
        'home',
        'me',
        'repos',
        'app',
        'test',
        'fixtures',
        'boards',
        'basic',
      ),
    ]

    it.each(scratch)('reads %s as a scratch copy', (root) => {
      expect(isScratchRoot(root, scratchTemps)).toBe(true)
    })

    it.each(kept)('keeps %s', (root) => {
      expect(isScratchRoot(root, scratchTemps)).toBe(false)
    })

    it('matches a Windows temp folder whatever its case', () => {
      const windowsTemp = 'C:\\Users\\Me\\AppData\\Local\\Temp'

      expect(
        isScratchRoot('c:\\users\\me\\appdata\\local\\temp\\b', [windowsTemp]),
      ).toBe(true)
      expect(isScratchRoot('C:\\Users\\Me\\Boards\\b', [windowsTemp])).toBe(
        false,
      )
    })

    function seed(roots: string[], extra: object = {}) {
      mkdirSync(join(state, 'state', 'frameboard'), { recursive: true })
      writeFileSync(
        recentPath(env),
        JSON.stringify({
          version: 1,
          ...extra,
          boards: roots.map((root) => ({
            root,
            openedAt: '2026-12-01T00:00:00.000Z',
          })),
        }),
      )
    }

    it('records no scratch root a review, drive, test, or agent copy serves', async () => {
      const copy = join(sep, 'home', 'me', 'app', '.canon', 'tmp', 'pr', 'b')
      const throwaway = join(elsewhere, 'frameboard-e2e-1')

      await recordBoard(copy, env, { temps })
      await recordBoard(throwaway, env, { temps })
      await recordBoard(board('a'), env, { temps })

      expect(await roots()).toEqual([join(boards, 'a')])
    })

    it('drops a recorded scratch root on every write, a file marked pruned included', async () => {
      const project = join(sep, 'home', 'me', 'boards', 'site')
      const copy = join(sep, 'home', 'me', 'app', '.canon', 'tmp', 'b')
      const throwaway = join(elsewhere, 'frameboard-e2e-2')
      seed([copy, throwaway, project], { scratchPruned: true })

      await recordBoard(board('a'), env, { temps })

      expect(await roots()).toEqual([join(boards, 'a'), project])
    })

    it('drops a recorded scratch root when a forget writes', async () => {
      const project = join(sep, 'home', 'me', 'boards', 'site')
      const throwaway = join(elsewhere, 'frameboard-e2e-3')
      seed([throwaway, project, join(sep, 'home', 'me', 'boards', 'old')])

      await forgetBoard(join(sep, 'home', 'me', 'boards', 'old'), env, {
        temps,
      })

      expect(await roots()).toEqual([project])
    })
  })

  describe('the temp folders', () => {
    it('lists the env temp folder and the POSIX ones, each realpathed', async () => {
      const named = join(state, 'named-temp')
      mkdirSync(named)
      symlinkSync(named, join(state, 'temp-link'), 'junction')

      const listed = await tempFolders(
        { TMPDIR: join(state, 'temp-link') },
        'linux',
      )

      expect(listed[0]).toBe(named)
      // A Windows runner has no /tmp, which the list then holds resolved onto its drive.
      expect(listed).toContain(
        existsSync('/tmp') ? realpathSync('/tmp') : resolve('/tmp'),
      )
      expect(listed).toContain(resolve(sep, 'private', 'tmp'))
      expect(new Set(listed).size).toBe(listed.length)
    })

    it('reads TEMP, then TMP, when TMPDIR is unset', async () => {
      expect(await tempFolders({ TEMP: join(state, 'a') }, 'win32')).toEqual([
        join(state, 'a'),
      ])
      expect(await tempFolders({ TMP: join(state, 'b') }, 'win32')).toEqual([
        join(state, 'b'),
      ])
    })

    it('falls back to the OS temp folder when the env names none', async () => {
      expect(await tempFolders({}, 'win32')).toEqual([
        realpathSync.native(tmpdir()),
      ])
    })
  })
})
