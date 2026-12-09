import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'platform-changes.sh')

describe('platform-changes.sh', () => {
  let bin: string

  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), 'platform-changes-'))
  })

  afterEach(() => {
    rmSync(bin, { recursive: true, force: true })
  })

  /** A `gh` on PATH that prints `paths`, one a line, or fails when null. */
  function ghAnswering(paths: string[] | null): void {
    const body =
      paths === null
        ? 'exit 1'
        : `printf '%s\\n' ${paths.map((path) => `'${path}'`).join(' ')}`
    writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash\n${body}\n`, {
      mode: 0o755,
    })
  }

  function run(event: string): string {
    const path = `${bin}${delimiter}${process.env.PATH ?? ''}`
    return spawnSync('bash', [script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        // Both spellings, since Windows names it Path and a spread env keeps that key.
        PATH: path,
        Path: path,
        EVENT: event,
        REPO: 'owner/repo',
        PR: '7',
        BEFORE: 'a',
        SHA: 'b',
      },
    }).stdout.trim()
  }

  it('reads a pull request changing markdown alone as no code', () => {
    ghAnswering(['README.md', 'canon/context/development/ci.md'])

    expect(run('pull_request')).toBe('code=false')
  })

  it('reads a push changing one source file beside markdown as code', () => {
    ghAnswering(['README.md', 'src/server/start.ts'])

    expect(run('push')).toBe('code=true')
  })

  it('reads a list it cannot fetch as code', () => {
    ghAnswering(null)

    expect(run('pull_request')).toBe('code=true')
  })

  it('reads a manual run as code', () => {
    ghAnswering(['README.md'])

    expect(run('workflow_dispatch')).toBe('code=true')
  })
})
