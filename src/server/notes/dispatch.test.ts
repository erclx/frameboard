import { existsSync, readFileSync } from 'node:fs'
import { EOL } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { createDispatcher } from './dispatch'

const NOTE = {
  session: '6f1c2a9e-0000-4000-8000-000000000001',
  id: 'n_0000abcd',
  line: 'frameboard note n_0000abcd on webapp/home/hero: Tighten the header',
}

// Dispatch runs `sh -c` on macOS and Linux and `cmd.exe` on Windows, so each
// command is written in the syntax its shell reads.
const WINDOWS = process.platform === 'win32'
const shell = (posix: string, windows: string) => (WINDOWS ? windows : posix)
// Reads the note from its environment, as cmd.exe expands %VAR% before parsing.
const node = (script: string) => `"${process.execPath}" -e "${script}"`
// Long enough for Node to start on Windows, and a command exiting 0 ends it early.
const WINDOW_MS = 5000

describe('createDispatcher', () => {
  let board: TempBoard

  beforeEach(() => {
    board = writeBoard({})
  })

  afterEach(() => {
    board.cleanup()
  })

  const dispatcher = (command: string, windowMs = WINDOW_MS) =>
    createDispatcher({
      command,
      cwd: board.root,
      root: board.root,
      env: { PATH: process.env.PATH },
      windowMs,
    })

  const read = (name: string) => readFileSync(join(board.root, name), 'utf8')

  /** Whether the board could be removed, which ends once no command runs in it. */
  const removed = () => {
    try {
      board.cleanup()
      return true
    } catch {
      return false
    }
  }

  it('hands the command the session, the note line, its id, and the root', async () => {
    const dispatch = dispatcher(
      shell(
        'printf "%s\\n%s\\n%s\\n%s" "$FRAMEBOARD_SESSION" "$FRAMEBOARD_NOTE" "$FRAMEBOARD_NOTE_ID" "$FRAMEBOARD_ROOT" > seen.txt',
        node(
          "const e = process.env; require('fs').writeFileSync('seen.txt', [e.FRAMEBOARD_SESSION, e.FRAMEBOARD_NOTE, e.FRAMEBOARD_NOTE_ID, e.FRAMEBOARD_ROOT].join('\\n'))",
        ),
      ),
    )

    await dispatch(NOTE)

    expect(read('seen.txt')).toBe(
      [NOTE.session, NOTE.line, NOTE.id, board.root].join('\n'),
    )
  })

  it('passes shell syntax in the note as data, never running it', async () => {
    const dispatch = dispatcher(
      shell(
        'printf "%s" "$FRAMEBOARD_NOTE" > seen.txt',
        node(
          "require('fs').writeFileSync('seen.txt', process.env.FRAMEBOARD_NOTE)",
        ),
      ),
    )
    const line = `frameboard note n_1 on a/b/c: $(touch pwned) \`touch pwned\` "quoted" 'single'`

    await dispatch({ ...NOTE, line })

    expect(read('seen.txt')).toBe(line)
    expect(existsSync(join(board.root, 'pwned'))).toBe(false)
  })

  it('runs the command in the folder it was given', async () => {
    const dispatch = dispatcher(shell('pwd > seen.txt', 'cd > seen.txt'))

    await dispatch(NOTE)

    expect(read('seen.txt').trim()).toBe(board.root)
  })

  it("appends the command's output to .run/dispatch.log", async () => {
    const dispatch = dispatcher(
      shell(
        'echo "started $FRAMEBOARD_NOTE_ID"',
        'echo started %FRAMEBOARD_NOTE_ID%',
      ),
    )

    await dispatch(NOTE)
    await dispatch({ ...NOTE, id: 'n_0000beef' })

    expect(read('.run/dispatch.log')).toBe(
      ['started n_0000abcd', 'started n_0000beef', ''].join(EOL),
    )
  })

  it('counts a command still running past the window as started', async () => {
    const dispatch = dispatcher(
      shell('sleep 1; exit 7', node('setTimeout(() => process.exit(7), 1000)')),
      50,
    )

    await expect(dispatch(NOTE)).resolves.toBeUndefined()
    // Windows refuses to remove a folder a started command still runs in.
    await expect.poll(removed, { timeout: 5000 }).toBe(true)
  })

  it('refuses a command exiting non-zero at once as dispatch-failed', async () => {
    const dispatch = dispatcher('exit 7')

    await expect(dispatch(NOTE)).rejects.toMatchObject({
      code: 'dispatch-failed',
      details: { code: 7 },
    })
  })

  it('refuses a command failing as late as claude --bg refusing a folder', async () => {
    const dispatch = createDispatcher({
      command: shell('sleep 0.7; exit 1', 'ping -n 2 127.0.0.1 > nul & exit 1'),
      cwd: board.root,
      root: board.root,
      env: { PATH: process.env.PATH },
      // The app's own window, which a cold Windows shell can outlast.
      windowMs: WINDOWS ? WINDOW_MS : undefined,
    })

    await expect(dispatch(NOTE)).rejects.toMatchObject({
      code: 'dispatch-failed',
    })
  })
})
