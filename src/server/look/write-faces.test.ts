import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Face, FACES } from '@/shared/faces'

import { referencedFiles, writeFaces } from './write-faces'

// Lets a test fill the target in the window between the staging write and the
// rename, which is where a second process filling a cold cache lands.
// `refuseOccupied` stands in for Windows, whose rename onto a folder with files
// in it throws EPERM where POSIX throws ENOTEMPTY.
const race = vi.hoisted(() => ({
  beforeRename: undefined as ((to: string) => void) | undefined,
  refuseOccupied: false,
}))

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync: (...args: Parameters<typeof fs.renameSync>) => {
      if (typeof args[1] === 'string') race.beforeRename?.(args[1])
      if (race.refuseOccupied && fs.existsSync(args[1])) {
        throw Object.assign(new Error('EPERM: operation not permitted'), {
          code: 'EPERM',
        })
      }
      fs.renameSync(...args)
    },
  }
})

const CASES = FACES.map((face) => [face.family, face] as const)

describe('referencedFiles', () => {
  it('reads unquoted and quoted references', () => {
    const sheet = `src: url(./files/a.woff2) format('woff2');
src: url("./files/b.woff2");
src: url('./files/c.woff2');`

    expect(referencedFiles(sheet)).toEqual(['a.woff2', 'b.woff2', 'c.woff2'])
  })

  it('lists a file referenced twice once', () => {
    const sheet = 'a{src:url(./files/a.woff2)} b{src:url(./files/a.woff2)}'

    expect(referencedFiles(sheet)).toEqual(['a.woff2'])
  })

  it('ignores a reference outside the files folder', () => {
    expect(referencedFiles('src: url(https://x.test/a.woff2)')).toEqual([])
  })
})

describe('writeFaces', () => {
  let out: string

  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'frameboard-faces-'))
  })

  afterEach(() => {
    race.beforeRename = undefined
    rmSync(out, { recursive: true, force: true })
  })

  it.each(CASES)('declares the plain family for %s', (_family, face) => {
    writeFaces(out)

    const sheet = readFileSync(join(out, face.folder, 'index.css'), 'utf8')
    expect(sheet).toContain(`font-family: '${face.family}'`)
    expect(sheet).not.toContain(face.packageFamily)
  })

  it.each(CASES)(
    'copies the woff2 files and licence for %s',
    (_family, face) => {
      writeFaces(out)

      const files = readdirSync(join(out, face.folder, 'files'))
      expect(files.length).toBeGreaterThan(0)
      expect(files.every((file) => file.endsWith('.woff2'))).toBe(true)
      expect(existsSync(join(out, face.folder, 'LICENSE'))).toBe(true)
    },
  )

  it.each(CASES)(
    'copies exactly the files the sheet references for %s',
    (_family, face) => {
      writeFaces(out)

      const sheet = readFileSync(join(out, face.folder, 'index.css'), 'utf8')
      const copied = readdirSync(join(out, face.folder, 'files')).sort()
      expect(copied).toEqual(referencedFiles(sheet).sort())
    },
  )

  it('throws on a referenced file the package lacks and leaves no folder', () => {
    const pkg = join(out, 'pkg')
    mkdirSync(join(pkg, 'files'), { recursive: true })
    writeFileSync(join(pkg, 'package.json'), '{}')
    writeFileSync(join(pkg, 'LICENSE'), 'x')
    writeFileSync(
      join(pkg, 'index.css'),
      "font-family: 'Fake Variable'; src: url(./files/gone.woff2);",
    )
    const fake: Face = {
      ...FACES[0]!,
      family: 'Fake',
      package: pkg,
      packageFamily: 'Fake Variable',
      folder: 'fake',
    }
    const target = join(out, 'faces')

    expect(() => writeFaces(target, { faces: [fake] })).toThrow(/gone\.woff2/)

    expect(readdirSync(out).sort()).toEqual(['pkg'])
  })

  it('leaves an unreferenced italic file out', () => {
    writeFaces(out)

    expect(readdirSync(join(out, 'geist', 'files'))).not.toContain(
      'geist-latin-wght-italic.woff2',
    )
  })

  it('replaces what the folder held', () => {
    writeFaces(out)
    const stray = join(out, 'geist', 'stray.txt')
    writeFileSync(stray, 'x')

    writeFaces(out)

    expect(existsSync(stray)).toBe(false)
  })

  it('leaves only the faces folder beside its parent', () => {
    const target = join(out, 'faces')

    writeFaces(target)

    expect(readdirSync(out)).toEqual(['faces'])
  })

  it('keeps a complete folder when asked to', () => {
    writeFaces(out)
    const marker = join(out, 'marker')
    writeFileSync(marker, 'x')

    writeFaces(out, { keepComplete: true })

    expect(existsSync(marker)).toBe(true)
  })

  it('replaces an incomplete folder even when asked to keep a complete one', () => {
    mkdirSync(join(out, 'geist'))
    writeFileSync(join(out, 'geist', 'index.css'), '')

    writeFaces(out, { keepComplete: true })

    expect(existsSync(join(out, 'caveat', 'index.css'))).toBe(true)
  })

  describe('with a rival filling the folder before the rename', () => {
    afterEach(() => {
      race.refuseOccupied = false
    })

    it('keeps a complete rival folder and throws nothing', () => {
      const rival = join(out, 'rival')
      writeFaces(rival)
      writeFileSync(join(rival, 'marker'), 'x')
      const target = join(out, 'faces')
      race.beforeRename = (to) => {
        race.beforeRename = undefined
        cpSync(rival, to, { recursive: true })
      }

      writeFaces(target, { keepComplete: true })

      expect(existsSync(join(target, 'marker'))).toBe(true)
    })

    it('leaves no staging folder when the rival wins', () => {
      const rival = join(out, 'rival')
      writeFaces(rival)
      const target = join(out, 'faces')
      race.beforeRename = (to) => {
        race.beforeRename = undefined
        cpSync(rival, to, { recursive: true })
      }

      writeFaces(target, { keepComplete: true })

      expect(readdirSync(out).sort()).toEqual(['faces', 'rival'])
    })

    it('replaces an incomplete rival folder with a complete one', () => {
      const target = join(out, 'faces')
      race.beforeRename = (to) => {
        race.beforeRename = undefined
        mkdirSync(join(to, 'geist'), { recursive: true })
        writeFileSync(join(to, 'geist', 'index.css'), '')
      }

      writeFaces(target, { keepComplete: true })

      expect(existsSync(join(target, 'caveat', 'index.css'))).toBe(true)
    })

    describe('on Windows, where the rename throws EPERM', () => {
      const platform = process.platform

      beforeEach(() => {
        Object.defineProperty(process, 'platform', { value: 'win32' })
        race.refuseOccupied = true
      })

      afterEach(() => {
        Object.defineProperty(process, 'platform', { value: platform })
      })

      it('keeps a complete rival folder and throws nothing', () => {
        const rival = join(out, 'rival')
        writeFaces(rival)
        writeFileSync(join(rival, 'marker'), 'x')
        const target = join(out, 'faces')
        race.beforeRename = (to) => {
          race.beforeRename = undefined
          cpSync(rival, to, { recursive: true })
        }

        writeFaces(target, { keepComplete: true })

        expect(existsSync(join(target, 'marker'))).toBe(true)
      })
    })

    it.skipIf(process.platform === 'win32')(
      'throws an EPERM rename off Windows, where it names no occupied folder',
      () => {
        const rival = join(out, 'rival')
        writeFaces(rival)
        const target = join(out, 'faces')
        race.refuseOccupied = true
        race.beforeRename = (to) => {
          race.beforeRename = undefined
          cpSync(rival, to, { recursive: true })
        }

        expect(() => writeFaces(target, { keepComplete: true })).toThrow(
          'EPERM',
        )
      },
    )

    it('stops retrying when an incomplete folder keeps coming back', () => {
      const target = join(out, 'faces')
      race.beforeRename = (to) => {
        mkdirSync(join(to, 'geist'), { recursive: true })
        writeFileSync(join(to, 'geist', 'index.css'), '')
      }

      expect(() => writeFaces(target, { keepComplete: true })).toThrow(target)
      expect(readdirSync(out).filter((name) => name.endsWith('.tmp'))).toEqual(
        [],
      )
    })
  })
})
