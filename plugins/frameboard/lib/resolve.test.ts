import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { findInstall } from './resolve.mjs'

let root: string
let bin: string
let project: string

// Every lookup runs on a PATH of the fixture's folder alone, so a developer's
// own global frameboard can never answer for it.
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'plugin-resolve-')))
  bin = join(root, 'bin')
  project = join(root, 'project')
  mkdirSync(bin)
  mkdirSync(project)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function writeCli(dist: string) {
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, 'cli.js'), '')
}

function writeProjectManifest(name: string) {
  writeFileSync(join(project, 'package.json'), JSON.stringify({ name }))
}

describe('findInstall', () => {
  it("finds the project's own dependency first", () => {
    const dist = join(project, 'node_modules', 'frameboard', 'dist')
    writeCli(dist)
    writeProjectManifest('frameboard')
    writeCli(join(project, 'dist'))

    const install = findInstall({ CLAUDE_PROJECT_DIR: project, PATH: bin })

    expect(install).toEqual({ dist, from: 'dependency' })
  })

  it('finds the build of a project that is the frameboard checkout', () => {
    writeProjectManifest('frameboard')
    writeCli(join(project, 'dist'))

    const install = findInstall({ CLAUDE_PROJECT_DIR: project, PATH: bin })

    expect(install).toEqual({ dist: join(project, 'dist'), from: 'checkout' })
  })

  it('skips the build of a project that is not frameboard', () => {
    writeProjectManifest('some-app')
    writeCli(join(project, 'dist'))

    const install = findInstall({ CLAUDE_PROJECT_DIR: project, PATH: bin })

    expect(install).toBeUndefined()
  })

  it('finds a global install linked onto PATH', () => {
    const dist = join(root, 'global', 'dist')
    writeCli(dist)
    symlinkSync(join(dist, 'cli.js'), join(bin, 'frameboard'))

    const install = findInstall({ PATH: bin })

    expect(install).toEqual({ dist, from: 'global' })
  })

  it('finds a global install beside a Windows npm shim', () => {
    writeFileSync(join(bin, 'frameboard.cmd'), '')
    const dist = join(bin, 'node_modules', 'frameboard', 'dist')
    writeCli(dist)

    const install = findInstall({ PATH: bin })

    expect(install).toEqual({ dist, from: 'global' })
  })

  it('finds nothing when no install exists', () => {
    const install = findInstall({ CLAUDE_PROJECT_DIR: project, PATH: bin })

    expect(install).toBeUndefined()
  })

  it('finds nothing with no PATH and no project', () => {
    expect(findInstall({})).toBeUndefined()
  })
})
