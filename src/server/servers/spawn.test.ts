import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import type { AddressFile } from '@/shared/records/address'

import { newAddress } from '../address'
import { spawnBoard } from './spawn'

const ROOT = '/home/ada/repos/compass/.frameboard'

/** A command standing in for the CLI, which ignores the serve arguments after the script. */
function node(script: string) {
  return [process.execPath, '-e', script] as const
}

describe('spawnBoard', () => {
  it('resolves the address once the started server answers', async () => {
    const address = newAddress({ root: ROOT, host: '127.0.0.1', port: 4174 })
    let polls = 0
    const find = async (): Promise<AddressFile | null> =>
      ++polls > 2 ? address : null

    const live = await spawnBoard(ROOT, {
      entry: node('setTimeout(() => {}, 500)'),
      env: process.env,
      cwd: process.cwd(),
      find,
    })

    expect(live).toBe(address)
  })

  it('starts in the nearest folder that exists when the board folder is still to be made', async () => {
    const address = newAddress({ root: ROOT, host: '127.0.0.1', port: 4174 })
    let polls = 0

    const live = await spawnBoard(ROOT, {
      entry: node('setTimeout(() => {}, 500)'),
      env: process.env,
      cwd: join(tmpdir(), 'frameboard-missing', 'Frameboard'),
      find: async () => (++polls > 1 ? address : null),
    })

    expect(live).toBe(address)
  })

  it('resolves null when the server exits before it answers', async () => {
    const live = await spawnBoard(ROOT, {
      entry: node('process.exit(16)'),
      env: process.env,
      cwd: process.cwd(),
      find: async () => null,
      timeoutMs: 5000,
    })

    expect(live).toBeNull()
  })

  it('resolves null when nothing answers before the deadline', async () => {
    const live = await spawnBoard(ROOT, {
      entry: node('setTimeout(() => {}, 1000)'),
      env: process.env,
      cwd: process.cwd(),
      find: async () => null,
      timeoutMs: 250,
    })

    expect(live).toBeNull()
  })

  it('resolves null when the command does not exist', async () => {
    const live = await spawnBoard(ROOT, {
      entry: ['/no/such/frameboard'],
      env: process.env,
      cwd: process.cwd(),
      find: async () => null,
      timeoutMs: 5000,
    })

    expect(live).toBeNull()
  })
})
