import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { lockPath, release, slotPath, tryAcquire } from './lib/machine-lock.ts'

const WRAPPER = join(import.meta.dirname, 'test-locked.ts')
const WINDOWS = process.platform === 'win32'
// Resolved once, so a case can hand the wrapper a PATH that finds nothing.
// Git Bash's `which` answers a path only its own shell reads, so Windows asks `where`.
const BUN = process.versions.bun
  ? process.execPath
  : (execFileSync(WINDOWS ? 'where' : 'which', ['bun'], { encoding: 'utf8' })
      .split(/\r?\n/)[0]
      ?.trim() ?? 'bun')
// Under the time limit cases' own 20 s. A process the wrapper leaves alive
// holds the pipe `spawnSync` reads, and a blocked worker trips no test timeout.
const WRAP_TIMEOUT_MS = 15_000

interface Run {
  code: number | null
  stderr: string
}

let home: string
let lock: string
let stubs: string[]

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'test-locked-run-'))
  // Moved, so the lock never queues behind the machine's real runs.
  lock = lockPath(process.platform, { XDG_CACHE_HOME: home }, home)
  stubs = []
})

afterEach(() => {
  // A stub a case leaked would hold the next case's pipe, and outlive the run.
  for (const stub of stubs) stopMatching(stub)
  rmSync(home, { recursive: true, force: true })
})

function wrap(settings: Record<string, string>, command: string[]): Run {
  const run = spawnSync(BUN, [WRAPPER, ...command], {
    encoding: 'utf8',
    env: wrapperEnv(settings),
    timeout: WRAP_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  })
  if (run.error) {
    throw new Error(
      `the wrapper run did not end within ${WRAP_TIMEOUT_MS} ms (${run.error.message}), so a process it started still holds its output`,
    )
  }
  return { code: run.status, stderr: run.stderr }
}

function wrapAsync(
  settings: Record<string, string>,
  command: string[],
  onStderr: (text: string) => void = () => {},
): Promise<Run> {
  const child = spawn(BUN, [WRAPPER, ...command], {
    env: wrapperEnv(settings),
  })
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString()
    onStderr(stderr)
  })
  return new Promise((resolve) => {
    child.on('exit', (code) => resolve({ code, stderr }))
  })
}

function wrapperEnv(settings: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    HOME: home,
    XDG_CACHE_HOME: home,
    FRAMEBOARD_TEST_SLOTS: '',
    FRAMEBOARD_TEST_LIMIT: '',
    ...settings,
  }
}

/**
 * A sleep no other process on the machine runs, so a search finds only it.
 * It ends on its own in about two minutes, so a leak cannot outlive the run.
 */
function marker(): string {
  const stub = `120.${process.pid}${Math.floor(Math.random() * 1e6)}`
  stubs.push(`sleep ${stub}`)
  return stub
}

function running(pattern: string): boolean {
  if (!WINDOWS) return spawnSync('pgrep', ['-f', pattern]).status === 0
  return windowsMatches(pattern, '$true').trim() !== ''
}

/** Kills every process whose command line holds `pattern`. */
function stopMatching(pattern: string): void {
  if (!WINDOWS) {
    spawnSync('pkill', ['-KILL', '-f', pattern])
    return
  }
  windowsMatches(pattern, 'Stop-Process -Id $_.ProcessId -Force')
}

// Windows has no pgrep or pkill, and taskkill cannot match a command line.
function windowsMatches(pattern: string, action: string): string {
  const query = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${pattern}*' -and $_.ProcessId -ne $PID } | ForEach-Object { ${action} }`
  return spawnSync('powershell.exe', ['-NoProfile', '-Command', query], {
    encoding: 'utf8',
  }).stdout
}

// Each case waits out a limit plus up to the wrapper's 3 s grace before KILL.
describe('the time limit', { timeout: 20_000 }, () => {
  // A Git Bash sleep outlives the kill on Windows and holds the pipe, not yet solved.
  it.skipIf(WINDOWS)(
    'should kill a command past the limit, free its slot, report, and exit 124',
    () => {
      const stub = marker()

      const run = wrap({ FRAMEBOARD_TEST_LIMIT: '2' }, [
        'bash',
        '-c',
        `sleep ${stub} & wait`,
      ])

      expect(run.code).toBe(124)
      expect(run.stderr).toContain('after the 2 s limit')
      expect(existsSync(lock)).toBe(false)
      expect(running(`sleep ${stub}`)).toBe(false)
    },
  )

  // A Git Bash sleep outlives the kill on Windows and holds the pipe, not yet solved.
  it.skipIf(WINDOWS)('should KILL a command that ignores TERM', () => {
    const stub = marker()

    const run = wrap({ FRAMEBOARD_TEST_LIMIT: '1' }, [
      'bash',
      '-c',
      `trap '' TERM; sleep ${stub} & wait`,
    ])

    expect(run.code).toBe(124)
    expect(running(`sleep ${stub}`)).toBe(false)
  })

  // A Git Bash sleep outlives the kill on Windows and holds the pipe, not yet solved.
  it.skipIf(WINDOWS)(
    'should kill a process whose parent exited before the limit',
    () => {
      const orphan = marker()

      // The intermediate lives 6 s, so a poll a few seconds late still sees it.
      const run = wrap({ FRAMEBOARD_TEST_LIMIT: '8' }, [
        'bash',
        '-c',
        `(sleep ${orphan} & sleep 6) & exec sleep ${marker()}`,
      ])

      expect(run.code).toBe(124)
      expect(running(`sleep ${orphan}`)).toBe(false)
    },
  )

  // Windows reads its table through PowerShell and has no /bin/sleep.
  it.skipIf(WINDOWS)(
    'should kill the command itself when ps cannot run',
    () => {
      const stub = marker()

      const run = wrap({ FRAMEBOARD_TEST_LIMIT: '1', PATH: home }, [
        '/bin/sleep',
        stub,
      ])

      expect(run.code).toBe(124)
      expect(running(`sleep ${stub}`)).toBe(false)
    },
  )

  it("should exit with the command's own code when a limit of 0 turns it off", () => {
    const run = wrap({ FRAMEBOARD_TEST_LIMIT: '0' }, [
      'bash',
      '-c',
      'sleep 1.5; exit 3',
    ])

    expect(run.code).toBe(3)
    expect(run.stderr).toBe('')
  })

  it('should start the clock when the command starts, not while queued', async () => {
    const other = {
      pid: process.pid,
      cwd: '/repo/other',
      command: 'vitest run',
      startedAt: '2026-11-14T10:00:00.000Z',
    }
    tryAcquire(lock, other)
    // Counting the 4 s queue trips the 3 s limit, with room for a stall.
    setTimeout(() => release(lock, process.pid), 4000)

    const run = await wrapAsync(
      { FRAMEBOARD_TEST_SLOTS: '1', FRAMEBOARD_TEST_LIMIT: '3' },
      ['bash', '-c', 'sleep 0.5; exit 3'],
    )

    expect(run.stderr).toContain('waiting on pid')
    expect(run.code).toBe(3)
  })
})

describe('settings', () => {
  it('should run one at a time when no slot count is set', async () => {
    tryAcquire(lock, {
      pid: process.pid,
      cwd: '/repo/other',
      command: 'vitest run',
      startedAt: '2026-11-14T10:00:00.000Z',
    })
    // Freed only once the wrapper says it waits, so a slow start still meets it.
    const run = await wrapAsync({}, ['true'], (text) => {
      if (text.includes('waiting on pid')) release(lock, process.pid)
    })

    expect(run.stderr).toContain('waiting on pid')
    expect(run.code).toBe(0)
  })

  it('should run in slot two while slot one is held', () => {
    tryAcquire(lock, {
      pid: process.pid,
      cwd: '/repo/other',
      command: 'vitest run',
      startedAt: '2026-11-14T10:00:00.000Z',
    })

    const run = wrap({ FRAMEBOARD_TEST_SLOTS: '2' }, [
      'bash',
      '-c',
      `test -f '${slotPath(lock, 2)}'`,
    ])

    expect(run.code).toBe(0)
    expect(existsSync(slotPath(lock, 2))).toBe(false)
  })

  it.each([
    ['FRAMEBOARD_TEST_LIMIT', '-1'],
    ['FRAMEBOARD_TEST_LIMIT', 'soon'],
    ['FRAMEBOARD_TEST_SLOTS', '0'],
    ['FRAMEBOARD_TEST_SLOTS', '1.5'],
    ['FRAMEBOARD_TEST_SLOTS', 'two'],
  ])('should exit 2 before touching a lock when %s is %s', (name, value) => {
    const run = wrap({ [name]: value }, ['true'])

    expect(run.code).toBe(2)
    expect(run.stderr).toContain(name)
    expect(existsSync(join(lock, '..'))).toBe(false)
  })
})
