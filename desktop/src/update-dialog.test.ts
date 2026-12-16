import { describe, expect, it } from 'vitest'

import { updateDialog } from './update-dialog'

const URL = 'https://github.com/erclx/frameboard/releases/tag/v0.74.0'

describe('updateDialog', () => {
  it.each([
    ['current', { status: 'current' }, 'Frameboard is up to date', null],
    [
      'downloading',
      { status: 'downloading', version: '0.74.0' },
      'Frameboard 0.74.0 is downloading',
      null,
    ],
    [
      'ready',
      { status: 'ready', version: '0.74.0' },
      'Frameboard 0.74.0 is ready to install',
      { action: 'restart', version: '0.74.0' },
    ],
    [
      'available',
      { status: 'available', version: '0.74.0', url: URL },
      'Frameboard 0.74.0 is out',
      { action: 'download', version: '0.74.0', url: URL },
    ],
    ['failed', { status: 'failed' }, 'Could not check for updates', 'retry'],
    ['off', { status: 'off' }, 'Updates are turned off', null],
  ] as const)('answers %s', (_status, answer, message, first) => {
    const { options, press } = updateDialog(answer, '0.73.0')

    expect(options.message).toBe(message)
    expect(press).toEqual(first)
  })

  it('closes on Escape without taking what its first button offers', () => {
    const { options } = updateDialog({ status: 'failed' }, '0.73.0')

    expect(options.buttons).toEqual(['Try again', 'Close'])
    expect([options.defaultId, options.cancelId]).toEqual([0, 1])
  })

  it('names the version a current copy runs', () => {
    const { options } = updateDialog({ status: 'current' }, '0.73.0')

    expect(options.detail).toBe('You have 0.73.0, the latest version.')
    expect(options.buttons).toEqual(['OK'])
  })
})
