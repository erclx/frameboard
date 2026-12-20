import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AddressFile } from '@/shared/records/address'

import { newAddress } from '../address'
import {
  listServers,
  removeServerEntry,
  serversDir,
  writeServerEntry,
} from './registry'

// A read-only folder refuses an unlink as Windows refuses a locked file, and
// Windows itself ignores the mode.
const WINDOWS = process.platform === 'win32'

describe('server registry', () => {
  let state: string
  let env: NodeJS.ProcessEnv

  beforeEach(() => {
    state = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'frameboard-servers-')),
    )
    // Each platform reads its own variable, so the fixture sets both.
    env = { XDG_STATE_HOME: state, LOCALAPPDATA: state }
  })

  afterEach(() => {
    const folder = join(state, 'frameboard/servers')
    if (existsSync(folder)) chmodSync(folder, 0o700)
    rmSync(state, { recursive: true, force: true })
  })

  function addressFor(
    root: string,
    pid: number,
    startedAt: string,
  ): AddressFile {
    return newAddress({
      root,
      host: '127.0.0.1',
      port: 4000 + pid,
      pid,
      now: new Date(startedAt),
    })
  }

  /** Answers for the given addresses alone, as `findLiveServer` would for live boards. */
  function liveOnly(...addresses: AddressFile[]) {
    return async (root: string) =>
      addresses.find((address) => address.root === root) ?? null
  }

  function refuseUnlinks(): void {
    chmodSync(join(state, 'frameboard/servers'), 0o500)
  }

  describe('serversDir', () => {
    it('falls back to ~/.local/state when XDG_STATE_HOME is unset or relative', () => {
      const expected = join(
        '/home/ada',
        '.local',
        'state',
        'frameboard',
        'servers',
      )

      expect(serversDir({ HOME: '/home/ada' }, 'linux')).toBe(expected)
      expect(
        serversDir({ HOME: '/home/ada', XDG_STATE_HOME: 'relative' }, 'linux'),
      ).toBe(expected)
    })

    it('reads LOCALAPPDATA on Windows', () => {
      const env = {
        LOCALAPPDATA: 'C:\\Users\\ada\\AppData\\Local',
        XDG_STATE_HOME: '/state',
      }

      expect(serversDir(env, 'win32')).toBe(
        'C:\\Users\\ada\\AppData\\Local\\frameboard\\servers',
      )
    })

    it('falls back to the profile on Windows when LOCALAPPDATA is unset or relative', () => {
      const profile = 'C:\\Users\\ada'
      const expected = 'C:\\Users\\ada\\AppData\\Local\\frameboard\\servers'

      expect(serversDir({ USERPROFILE: profile }, 'win32')).toBe(expected)
      expect(
        serversDir({ USERPROFILE: profile, LOCALAPPDATA: 'relative' }, 'win32'),
      ).toBe(expected)
    })
  })

  describe('writeServerEntry', () => {
    it('writes <pid>-<port>.json with no token under XDG_STATE_HOME', async () => {
      const address = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')

      await writeServerEntry(address, env)

      const text = readFileSync(
        join(state, 'frameboard/servers/101-4101.json'),
        'utf8',
      )
      expect(text).not.toContain(address.token)
      expect(JSON.parse(text)).toEqual({
        version: 1,
        url: 'http://127.0.0.1:4101',
        root: '/boards/a',
        pid: 101,
        startedAt: '2026-11-30T10:00:00.000Z',
        frameboard: address.frameboard,
      })
    })
  })

  describe('removeServerEntry', () => {
    it('removes the entry, and passes over one already gone', async () => {
      const address = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')
      await writeServerEntry(address, env)

      await removeServerEntry(address, env)
      await removeServerEntry(address, env)

      expect(readdirSync(join(state, 'frameboard/servers'))).toEqual([])
    })

    it.skipIf(WINDOWS)('leaves an entry it cannot unlink', async () => {
      const address = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')
      await writeServerEntry(address, env)
      refuseUnlinks()

      await removeServerEntry(address, env)

      expect(readdirSync(join(state, 'frameboard/servers'))).toEqual([
        '101-4101.json',
      ])
    })
  })

  describe('listServers', () => {
    it('lists live servers oldest first', async () => {
      const later = addressFor('/boards/b', 202, '2026-11-30T11:00:00.000Z')
      const earlier = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')
      await writeServerEntry(later, env)
      await writeServerEntry(earlier, env)

      const listed = await listServers({ env, find: liveOnly(earlier, later) })

      expect(listed.map((entry) => entry.root)).toEqual([
        '/boards/a',
        '/boards/b',
      ])
    })

    it('prunes an entry whose board no longer answers', async () => {
      const live = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')
      const dead = addressFor('/boards/b', 202, '2026-11-30T11:00:00.000Z')
      await writeServerEntry(live, env)
      await writeServerEntry(dead, env)

      const listed = await listServers({ env, find: liveOnly(live) })

      expect(listed.map((entry) => entry.pid)).toEqual([101])
      expect(readdirSync(join(state, 'frameboard/servers'))).toEqual([
        '101-4101.json',
      ])
    })

    it.skipIf(WINDOWS)(
      'lists the rest past a stale entry it cannot unlink',
      async () => {
        const live = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')
        const dead = addressFor('/boards/b', 202, '2026-11-30T11:00:00.000Z')
        await writeServerEntry(live, env)
        await writeServerEntry(dead, env)
        refuseUnlinks()

        const listed = await listServers({ env, find: liveOnly(live) })

        expect(listed.map((entry) => entry.pid)).toEqual([101])
        expect(readdirSync(join(state, 'frameboard/servers'))).toContain(
          '202-4202.json',
        )
      },
    )

    it('prunes an entry whose board answers with another pid', async () => {
      const stale = addressFor('/boards/a', 101, '2026-11-30T10:00:00.000Z')
      const current = addressFor('/boards/a', 303, '2026-11-30T12:00:00.000Z')
      await writeServerEntry(stale, env)

      const listed = await listServers({ env, find: liveOnly(current) })

      expect(listed).toEqual([])
      expect(readdirSync(join(state, 'frameboard/servers'))).toEqual([])
    })

    it('prunes an entry that does not parse', async () => {
      mkdirSync(join(state, 'frameboard/servers'), { recursive: true })
      writeFileSync(join(state, 'frameboard/servers/404-4404.json'), '{')

      const listed = await listServers({ env, find: liveOnly() })

      expect(listed).toEqual([])
      expect(readdirSync(join(state, 'frameboard/servers'))).toEqual([])
    })

    it('lists nothing when the folder does not exist', async () => {
      expect(await listServers({ env, find: liveOnly() })).toEqual([])
    })
  })
})
