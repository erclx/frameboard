import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FrameboardError } from '@/shared/errors'
import { type LayoutFile, layoutFileSchema } from '@/shared/records/board'

import {
  readRecord,
  type RecordSpec,
  renameOver,
  renameOverSync,
  updateRecord,
  withLocks,
} from './json-record'

// Lets a test hold one writer between two steps of its lock handling, which
// is the only way to order two writers breaking one lock.
const race = vi.hoisted(() => ({
  onLockStat: [] as (() => Promise<void>)[],
  onLink: undefined as (() => Promise<void>) | undefined,
  onGuardRename: undefined as (() => Promise<void>) | undefined,
  onRecordRename: undefined as (() => Promise<void>) | undefined,
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...fs,
    stat: async (...args: Parameters<typeof fs.stat>) => {
      if (String(args[0]).endsWith('layout.json.lock'))
        await race.onLockStat.shift()?.()
      return fs.stat(...args)
    },
    rename: async (...args: Parameters<typeof fs.rename>) => {
      if (String(args[0]).endsWith('layout.json.break.lock')) {
        await race.onGuardRename?.()
      }
      if (String(args[0]).endsWith('.tmp')) await race.onRecordRename?.()
      return fs.rename(...args)
    },
    link: async (...args: Parameters<typeof fs.link>) => {
      await race.onLink?.()
      return fs.link(...args)
    },
  }
})

const layoutSpec: RecordSpec<LayoutFile> = {
  schema: layoutFileSchema,
  invalidCode: 'layout-invalid',
  empty: () => ({ version: 1, frames: {} }),
}

function box(x: number) {
  return { x, y: 0, width: 10, height: 10, order: 0 }
}

describe('json-record', () => {
  let dir: string
  let path: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'frameboard-record-'))
    path = join(dir, 'layout.json')
  })

  afterEach(() => {
    race.onLockStat = []
    race.onLink = undefined
    race.onGuardRename = undefined
    race.onRecordRename = undefined
    rmSync(dir, { recursive: true, force: true })
  })

  describe('readRecord', () => {
    it('reads a missing file as the empty record', async () => {
      expect(await readRecord(path, layoutSpec)).toEqual({
        version: 1,
        frames: {},
      })
    })

    it.each([
      ['does not parse', '{'],
      ['carries another version', '{ "version": 2, "frames": {} }'],
    ])('throws the spec code on a file that %s', async (_label, text) => {
      writeFileSync(path, text)

      await expect(readRecord(path, layoutSpec)).rejects.toMatchObject({
        code: 'layout-invalid',
        details: { path },
      })
    })
  })

  describe('updateRecord', () => {
    it('writes two-space JSON with a trailing newline', async () => {
      await updateRecord(path, layoutSpec, (layout) => ({
        ...layout,
        frames: { hero: box(0) },
      }))

      expect(readFileSync(path, 'utf8')).toBe(
        '{\n  "version": 1,\n  "frames": {\n    "hero": {\n      "x": 0,\n      "y": 0,\n      "width": 10,\n      "height": 10,\n      "order": 0\n    }\n  }\n}\n',
      )
    })

    it('keeps unknown keys and key order through a write', async () => {
      writeFileSync(
        path,
        '{"frames":{"hero":{"order":0,"x":0,"y":0,"width":10,"height":10,"tint":"red"}},"version":1,"grid":8}',
      )

      await updateRecord(path, layoutSpec, (layout) => layout)

      expect(Object.keys(JSON.parse(readFileSync(path, 'utf8')))).toEqual([
        'frames',
        'version',
        'grid',
      ])
      expect(readFileSync(path, 'utf8')).toContain('"tint": "red"')
    })

    it('leaves an invalid file byte-identical', async () => {
      writeFileSync(path, '{')

      await expect(
        updateRecord(path, layoutSpec, (layout) => layout),
      ).rejects.toBeInstanceOf(FrameboardError)
      expect(readFileSync(path, 'utf8')).toBe('{')
    })

    it('lands both of two racing writers and leaves no lock or temp file', async () => {
      await Promise.all(
        ['hero', 'about'].map((name, index) =>
          updateRecord(path, layoutSpec, (layout) => ({
            ...layout,
            frames: { ...layout.frames, [name]: box(index) },
          })),
        ),
      )

      expect(
        Object.keys(JSON.parse(readFileSync(path, 'utf8')).frames).sort(),
      ).toEqual(['about', 'hero'])
      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('breaks a lock held by a dead pid', async () => {
      const deadPid = spawnSync('true').pid
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid }))

      await updateRecord(path, layoutSpec, (layout) => layout, {
        timeoutMs: 200,
      })

      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('lands both of two writers breaking one dead lock at once', async () => {
      const deadPid = spawnSync('true').pid
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid }))

      await Promise.all(
        ['hero', 'about'].map((name, index) =>
          updateRecord(path, layoutSpec, (layout) => ({
            ...layout,
            frames: { ...layout.frames, [name]: box(index) },
          })),
        ),
      )

      expect(
        Object.keys(JSON.parse(readFileSync(path, 'utf8')).frames).sort(),
      ).toEqual(['about', 'hero'])
      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('lands a writer that judged a dead lock stale after another broke and released it', async () => {
      const deadPid = spawnSync('true').pid
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid }))
      let reachedStat = () => {}
      const atStat = new Promise<void>((resolve) => {
        reachedStat = resolve
      })
      let resumeLate = () => {}
      const lateHeld = new Promise<void>((resolve) => {
        resumeLate = resolve
      })
      race.onLockStat.push(() => {
        reachedStat()
        return lateHeld
      })
      // The late writer has read the dead lock and waits to judge it.
      const late = withLocks([path], async () => {}, { timeoutMs: 500 })
      await atStat

      let holding = () => {}
      const held = new Promise<void>((resolve) => {
        holding = resolve
      })
      let finish = () => {}
      const finished = new Promise<void>((resolve) => {
        finish = resolve
      })
      // The first writer breaks the dead lock and takes its own in its place.
      const first = withLocks([path], async () => {
        holding()
        await finished
      })
      await held
      // Releases while the late writer handles the lock it judged.
      const release = async () => {
        finish()
        await first
      }
      race.onLink = release
      race.onLockStat.push(release)
      resumeLate()

      await late
      expect(readdirSync(dir)).toEqual([])
    })

    it('breaks a dead lock past a break guard older than 10 s', async () => {
      const deadPid = spawnSync('true').pid
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid }))
      writeFileSync(`${path}.break.lock`, '')
      const old = new Date(Date.now() - 11_000)
      utimesSync(`${path}.break.lock`, old, old)

      await updateRecord(path, layoutSpec, (layout) => layout, {
        timeoutMs: 200,
      })

      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('keeps a fresh break guard that replaced an aged one it judged', async () => {
      const deadPid = spawnSync('true').pid
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid }))
      writeFileSync(`${path}.break.lock`, '')
      const old = new Date(Date.now() - 11_000)
      utimesSync(`${path}.break.lock`, old, old)
      // Another breaker takes its own guard just before this one retires the aged one.
      race.onGuardRename = async () => {
        race.onGuardRename = undefined
        writeFileSync(`${path}.break.lock`, 'theirs')
      }

      await expect(
        updateRecord(path, layoutSpec, (layout) => layout, { timeoutMs: 100 }),
      ).rejects.toMatchObject({ code: 'lock-timeout' })
      expect(readFileSync(`${path}.break.lock`, 'utf8')).toBe('theirs')
    })

    it('waits out a dead lock while a fresh break guard is held', async () => {
      const deadPid = spawnSync('true').pid
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid }))
      writeFileSync(`${path}.break.lock`, '')

      await expect(
        updateRecord(path, layoutSpec, (layout) => layout, { timeoutMs: 100 }),
      ).rejects.toMatchObject({ code: 'lock-timeout' })
    })

    it('leaves a lock another writer took in its place on release', async () => {
      const theirs = JSON.stringify({ pid: process.pid, nonce: 'theirs' })

      await updateRecord(path, layoutSpec, (layout) => {
        writeFileSync(`${path}.lock`, theirs)
        return layout
      })

      expect(readFileSync(`${path}.lock`, 'utf8')).toBe(theirs)
    })

    it('breaks a lock older than 10 s whatever its pid', async () => {
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: process.pid }))
      const old = new Date(Date.now() - 11_000)
      utimesSync(`${path}.lock`, old, old)

      await updateRecord(path, layoutSpec, (layout) => layout, {
        timeoutMs: 200,
      })

      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('times out on a live holder and writes nothing', async () => {
      writeFileSync(`${path}.lock`, JSON.stringify({ pid: process.pid }))

      await expect(
        updateRecord(path, layoutSpec, (layout) => layout, { timeoutMs: 100 }),
      ).rejects.toMatchObject({ code: 'lock-timeout', exitCode: 6 })
      expect(readdirSync(dir)).toEqual(['layout.json.lock'])
    })
  })

  describe('writeRecord on win32', () => {
    const platform = process.platform

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: 'win32' })
    })

    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: platform })
    })

    it('lands a write once a held layout clears', async () => {
      let refusals = 2
      race.onRecordRename = async () => {
        if (refusals-- > 0)
          throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
      }

      await updateRecord(path, layoutSpec, (layout) => ({
        ...layout,
        frames: { hero: box(0) },
      }))

      expect(JSON.parse(readFileSync(path, 'utf8')).frames).toHaveProperty(
        'hero',
      )
      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('fails on a layout held past the budget and leaves no temp file', async () => {
      race.onRecordRename = async () => {
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
      }

      await expect(
        updateRecord(path, layoutSpec, (layout) => layout),
      ).rejects.toMatchObject({ code: 'EPERM' })
      expect(readdirSync(dir)).toEqual([])
    })
  })

  describe('renameOver', () => {
    function errno(code: string): NodeJS.ErrnoException {
      return Object.assign(new Error(`${code}: rename`), { code })
    }

    // A rename refusing with `code` for its first `times` calls, then renaming.
    function heldFor(times: number, code = 'EPERM') {
      const calls: number[] = []
      return {
        calls,
        rename: async (from: string, to: string) => {
          calls.push(Date.now())
          if (calls.length <= times) throw errno(code)
          await rename(from, to)
        },
        renameSync: (from: string, to: string) => {
          calls.push(Date.now())
          if (calls.length <= times) throw errno(code)
          renameSync(from, to)
        },
      }
    }

    // `heldFor` on a machine where every attempt takes longer than the budget.
    function stalledFor(times: number) {
      vi.useFakeTimers({ toFake: ['Date'] })
      const held = heldFor(times)
      return {
        rename: (from: string, to: string) => {
          vi.setSystemTime(Date.now() + 1500)
          return held.rename(from, to)
        },
        renameSync: (from: string, to: string) => {
          vi.setSystemTime(Date.now() + 1500)
          held.renameSync(from, to)
        },
      }
    }

    afterEach(() => {
      vi.useRealTimers()
    })

    beforeEach(() => {
      writeFileSync(path, 'old')
      writeFileSync(`${path}.tmp`, 'new')
    })

    it('lands a write on win32 once a refusal clears on the third attempt', async () => {
      const held = heldFor(2)

      const replaced = await renameOver(`${path}.tmp`, path, {
        platform: 'win32',
        rename: held.rename,
      })

      expect(replaced).toBe(true)
      expect(held.calls).toHaveLength(3)
      expect(readFileSync(path, 'utf8')).toBe('new')
      expect(readdirSync(dir)).toEqual(['layout.json'])
    })

    it('lands a write once two refusals clear inside a stall longer than the budget', async () => {
      const held = stalledFor(2)

      await renameOver(`${path}.tmp`, path, {
        platform: 'win32',
        rename: held.rename,
      })

      expect(readFileSync(path, 'utf8')).toBe('new')
    })

    it('lands a write out of the same stall in its sync form', () => {
      const held = stalledFor(2)

      renameOverSync(`${path}.tmp`, path, {
        platform: 'win32',
        rename: held.renameSync,
      })

      expect(readFileSync(path, 'utf8')).toBe('new')
    })

    it.each(['EACCES', 'EBUSY'])('retries %s on win32', async (code) => {
      const held = heldFor(1, code)

      await renameOver(`${path}.tmp`, path, {
        platform: 'win32',
        rename: held.rename,
      })

      expect(readFileSync(path, 'utf8')).toBe('new')
    })

    it('throws the original refusal after about one second when it never clears', async () => {
      const held = heldFor(Number.POSITIVE_INFINITY)
      const started = Date.now()

      await expect(
        renameOver(`${path}.tmp`, path, {
          platform: 'win32',
          rename: held.rename,
        }),
      ).rejects.toMatchObject({ code: 'EPERM' })

      const elapsed = Date.now() - started
      expect(elapsed).toBeGreaterThanOrEqual(800)
      expect(elapsed).toBeLessThan(1500)
      expect(readFileSync(path, 'utf8')).toBe('old')
    })

    it('throws a code it does not retry on the first attempt', async () => {
      const held = heldFor(1, 'ENOENT')

      await expect(
        renameOver(`${path}.tmp`, path, {
          platform: 'win32',
          rename: held.rename,
        }),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      expect(held.calls).toHaveLength(1)
    })

    it.each(['linux', 'darwin'] as const)(
      'takes one attempt on %s',
      async (platform) => {
        const held = heldFor(1)

        await expect(
          renameOver(`${path}.tmp`, path, { platform, rename: held.rename }),
        ).rejects.toMatchObject({ code: 'EPERM' })
        expect(held.calls).toHaveLength(1)
      },
    )

    it('answers false without renaming once the check before a retry fails', async () => {
      const held = heldFor(1)

      const replaced = await renameOver(`${path}.tmp`, path, {
        platform: 'win32',
        rename: held.rename,
        beforeRetry: () => false,
      })

      expect(replaced).toBe(false)
      expect(held.calls).toHaveLength(1)
      expect(readFileSync(path, 'utf8')).toBe('old')
    })

    it('waits between attempts in its sync form', () => {
      const held = heldFor(2)

      const replaced = renameOverSync(`${path}.tmp`, path, {
        platform: 'win32',
        rename: held.renameSync,
      })

      expect(replaced).toBe(true)
      expect(
        (held.calls[2] ?? 0) - (held.calls[0] ?? Infinity),
      ).toBeGreaterThanOrEqual(25)
      expect(readFileSync(path, 'utf8')).toBe('new')
    })

    it('throws the original refusal in its sync form when it never clears', () => {
      const held = heldFor(Number.POSITIVE_INFINITY, 'EBUSY')

      expect(() =>
        renameOverSync(`${path}.tmp`, path, {
          platform: 'win32',
          rename: held.renameSync,
        }),
      ).toThrow(expect.objectContaining({ code: 'EBUSY' }))
    })
  })
})
