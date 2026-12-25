import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'check-release-installers.sh')
const stub = join(import.meta.dirname, 'fixtures', 'gh-release-stub.sh')

const COMPLETE = [
  'Frameboard-win-x64.exe',
  'Frameboard-mac-arm64.dmg',
  'Frameboard-mac-x64.dmg',
  'Frameboard-linux-x86_64.AppImage',
  'Frameboard-linux-amd64.deb',
  'latest.yml',
  'latest-linux.yml',
]
const NO_MAC = COMPLETE.filter((name) => !name.includes('-mac-'))

describe('check-release-installers.sh', () => {
  let github: string

  beforeEach(() => {
    github = mkdtempSync(join(tmpdir(), 'release-installers-'))
    write('gh', readFileSync(stub, 'utf8'))
    write('issues', '')
  })

  afterEach(() => {
    rmSync(github, { recursive: true, force: true })
  })

  function write(file: string, text: string): void {
    writeFileSync(join(github, file), text, { mode: 0o755 })
  }

  function read(file: string): string {
    return readFileSync(join(github, file), 'utf8').trim()
  }

  function attach(names: string[], state = 'uploaded'): void {
    write('assets', names.map((name) => `${state} ${name}\n`).join(''))
  }

  function run(tag: string) {
    const path = `${github}${delimiter}${process.env.PATH ?? ''}`
    return spawnSync('bash', [script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        // Both spellings, since Windows names it Path and a spread env keeps that key.
        PATH: path,
        Path: path,
        GH_STUB: github,
        TAG: tag,
        GITHUB_RUN_ID: '4242',
      },
    })
  }

  describe('a release holding every file', () => {
    it('becomes the latest when its version is newer', () => {
      attach(COMPLETE)
      write('latest', 'v0.9.0\n')

      expect(run('v0.10.0').status).toBe(0)
      expect(read('latest')).toBe('v0.10.0')
    })

    it('leaves the mark on a newer release when an old tag reruns', () => {
      attach(COMPLETE)
      write('latest', 'v0.10.0\n')

      expect(run('v0.9.0').status).toBe(0)
      expect(read('latest')).toBe('v0.10.0')
    })

    it("closes its own issue and leaves another release's open", () => {
      attach(COMPLETE)
      write('latest', 'v0.9.0\n')
      write(
        'issues',
        '7\tFrameboard v0.10.0 is missing installers\n8\tFrameboard v0.1.0 is missing installers\n',
      )

      expect(run('v0.10.0').status).toBe(0)
      expect(read('issues')).toBe('8\tFrameboard v0.1.0 is missing installers')
    })
  })

  describe('a release missing a file', () => {
    it('fails and leaves the mark where it is', () => {
      attach(NO_MAC)
      write('latest', 'v0.9.0\n')

      expect(run('v0.10.0').status).toBe(1)
      expect(read('latest')).toBe('v0.9.0')
    })

    it('opens an issue naming each missing file and the rerun', () => {
      attach(NO_MAC)
      write('latest', 'v0.9.0\n')

      run('v0.10.0')

      expect(read('issues')).toBe('1\tFrameboard v0.10.0 is missing installers')
      const body = read('body-1')
      expect(body).toContain('Frameboard-mac-arm64.dmg')
      expect(body).toContain('Frameboard-mac-x64.dmg')
      expect(body).not.toContain('Frameboard-win-x64.exe')
      expect(body).toContain('gh run rerun 4242 --failed')
      expect(read('labels-1').split('\n')).toEqual(['bug', 'desktop'])
    })

    it('comments on the open issue the second time', () => {
      attach(NO_MAC)
      write('latest', 'v0.9.0\n')

      run('v0.10.0')
      expect(run('v0.10.0').status).toBe(1)

      expect(read('issues')).toBe('1\tFrameboard v0.10.0 is missing installers')
      expect(read('comments-1')).toContain('Frameboard-mac-arm64.dmg')
    })

    it('counts an upload that never finished as missing', () => {
      attach(COMPLETE, 'starter')
      write('latest', 'v0.9.0\n')

      expect(run('v0.10.0').status).toBe(1)
      expect(read('latest')).toBe('v0.9.0')
    })
  })

  describe('a read GitHub refuses', () => {
    it('fails on the release without opening an issue', () => {
      write('latest', 'v0.9.0\n')

      const result = run('v0.10.0')

      expect(result.status).toBe(1)
      expect(result.stdout).toContain('::error::')
      expect(read('latest')).toBe('v0.9.0')
      expect(read('issues')).toBe('')
    })

    it('fails on the latest release without moving the mark', () => {
      attach(COMPLETE)

      const result = run('v0.10.0')

      expect(result.status).toBe(1)
      expect(result.stdout).toContain('::error::')
      expect(existsSync(join(github, 'latest'))).toBe(false)
    })

    it('fails on the issue list without opening a second issue', () => {
      attach(NO_MAC)
      write('latest', 'v0.9.0\n')
      rmSync(join(github, 'issues'))

      expect(run('v0.10.0').status).toBe(1)
      expect(existsSync(join(github, 'issues'))).toBe(false)
    })
  })
})
