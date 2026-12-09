import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCli } from '../../src/cli/run'
import { EXIT_CODES } from '../../src/shared/errors'

export interface CliRun {
  exitCode: number
  stdout: string
  stderr: string
  /** stdout read as the one `--json` envelope it should hold. */
  json: () => {
    ok: boolean
    data?: unknown
    error?: { code: string; message: string; details: unknown }
  }
  opened: string[]
}

// A source run serves `dist/client`, which a checkout may not have built, so
// every in-process `serve` gets this stub in its place.
const STUB_CLIENT = mkdtempSync(join(tmpdir(), 'frameboard-stub-client-'))
writeFileSync(join(STUB_CLIENT, 'index.html'), '<title>Frameboard</title>')

// Every in-process `serve` records itself here, never in the developer's own state folder.
const STUB_STATE = mkdtempSync(join(tmpdir(), 'frameboard-stub-state-'))
const STUB_ENV = {
  ...process.env,
  XDG_STATE_HOME: STUB_STATE,
  LOCALAPPDATA: STUB_STATE,
}

/** Runs one command line in process, the way the bin does, collecting its output. */
export async function cli(
  argv: string[],
  {
    cwd,
    signal,
    clientDir = STUB_CLIENT,
    fetch,
    env = STUB_ENV,
  }: {
    cwd: string
    signal?: AbortSignal
    clientDir?: string
    fetch?: typeof globalThis.fetch
    env?: NodeJS.ProcessEnv
  },
): Promise<CliRun> {
  let stdout = ''
  let stderr = ''
  const opened: string[] = []
  const exitCode = await runCli(
    argv,
    {
      stdout: (text) => (stdout += text),
      stderr: (text) => (stderr += text),
      cwd,
      openUrl: (url) => opened.push(url),
      signal,
      fetch,
      env,
    },
    { clientDir },
  )
  // Logs an internal exit's output, since the exit code alone hides its cause.
  if (exitCode === EXIT_CODES.internal) {
    process.stderr.write(
      `frameboard ${argv.join(' ')} exited internal:\n${stdout}${stderr}`,
    )
  }
  return { exitCode, stdout, stderr, json: () => JSON.parse(stdout), opened }
}
