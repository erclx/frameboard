import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'

import { type MenuActions, type MenuState, menuTemplate } from './menu'
import type { UpdateOffer } from './updates'

const READY: UpdateOffer = { action: 'restart', version: '0.74.0' }
const RELEASED: UpdateOffer = {
  action: 'download',
  version: '0.74.0',
  url: 'https://github.com/erclx/frameboard/releases/tag/v0.74.0',
}

function actions(): MenuActions {
  return {
    newBoard: vi.fn(),
    openFolder: vi.fn(),
    showStart: vi.fn(),
    openSheet: vi.fn(),
    openPage: vi.fn(),
    installCaptureBrowser: vi.fn(),
    checkForUpdates: vi.fn(),
    showAbout: vi.fn(),
    takeUpdate: vi.fn(),
  }
}

/** One of the bar's menus, found by its label or its role. */
function items(
  menu: string,
  state: Partial<MenuState> = {},
  run: MenuActions = actions(),
): MenuItemConstructorOptions[] {
  const bar = menuTemplate(
    {
      platform: 'win32',
      version: '0.73.0',
      offer: null,
      onBoard: true,
      ...state,
    },
    run,
  )
  const found = bar.find((item) => item.label === menu || item.role === menu)
  return found?.submenu as MenuItemConstructorOptions[]
}

const names = (listed: MenuItemConstructorOptions[]) =>
  listed.map((item) =>
    item.type === 'separator' ? '-' : (item.label ?? item.role),
  )

const named = (listed: MenuItemConstructorOptions[], label: string) =>
  listed.find((item) => item.label === label)!

describe.each(['win32', 'linux'] as const)('the menus on %s', (platform) => {
  it('holds the whole Help menu', () => {
    expect(names(items('help', { platform }))).toEqual([
      'Frameboard Help',
      'Keyboard Shortcuts',
      "What's New in 0.73.0",
      '-',
      'Report a Bug…',
      'Request a Feature…',
      'Frameboard on GitHub',
      '-',
      'Install Capture Browser',
      'Check for Updates…',
      'About Frameboard',
    ])
  })

  it('leads Help with the restart in place of a check once an update is downloaded', () => {
    const help = names(items('help', { platform, offer: READY }))

    expect(help.slice(0, 2)).toEqual(['Restart to Update to 0.74.0', '-'])
    expect(help).not.toContain('Check for Updates…')
  })

  it('leads Help with the download and keeps the check for a release', () => {
    const help = names(items('help', { platform, offer: RELEASED }))

    expect(help.slice(0, 2)).toEqual(['Download Frameboard 0.74.0', '-'])
    expect(help).toContain('Check for Updates…')
  })

  it('holds Settings in File on Ctrl and the comma key', () => {
    const file = items('File', { platform })

    expect(names(file)).toEqual([
      'New Board…',
      'Open Folder…',
      'Recent Boards',
      '-',
      'Settings…',
      '-',
      'quit',
    ])
    expect(named(file, 'Settings…').accelerator).toBe('CmdOrCtrl+,')
  })
})

describe('the menus on macOS', () => {
  it('keeps About, the check, and Settings in the app menu', () => {
    const app = names(items('Frameboard', { platform: 'darwin' }))

    expect(app.slice(0, 5)).toEqual([
      'About Frameboard',
      'Check for Updates…',
      '-',
      'Settings…',
      '-',
    ])
    expect(app.at(-1)).toBe('quit')
  })

  it('leaves them out of Help and File', () => {
    const help = names(items('help', { platform: 'darwin' }))
    const file = names(items('File', { platform: 'darwin' }))

    expect(help.at(-1)).toBe('Install Capture Browser')
    expect(file).not.toContain('Settings…')
  })
})

describe('the items that need a board page', () => {
  it.each(['win32', 'darwin'] as const)(
    'are disabled on the start card on %s',
    (platform) => {
      const card = { platform, onBoard: false }
      const settings = named(
        items(platform === 'darwin' ? 'Frameboard' : 'File', card),
        'Settings…',
      )
      const shortcuts = named(items('help', card), 'Keyboard Shortcuts')

      expect([settings.enabled, shortcuts.enabled]).toEqual([false, false])
    },
  )

  it('leaves the check for updates enabled on the start card', () => {
    const check = named(items('help', { onBoard: false }), 'Check for Updates…')

    expect(check.enabled ?? true).toBe(true)
  })

  it.each([
    ['the key', true],
    ['a click', false],
  ])('open Settings by %s', (_how, byKey) => {
    const run = actions()
    const settings = named(items('File', {}, run), 'Settings…')

    settings.click?.({} as never, undefined, { triggeredByAccelerator: byKey })

    expect(run.openSheet).toHaveBeenCalledWith('settings', byKey, undefined)
  })

  it.each([
    ['File', 'Settings…', 'settings'],
    ['help', 'Keyboard Shortcuts', 'shortcuts'],
  ])(
    'opens from %s, %s in the window it was picked in',
    (menu, label, sheet) => {
      const run = actions()
      const picked = { id: 2 } as never

      named(items(menu, {}, run), label).click?.({} as never, picked, {})

      expect(run.openSheet).toHaveBeenCalledWith(sheet, false, picked)
    },
  )
})

describe('the pages Help opens', () => {
  it.each([
    [
      'Frameboard Help',
      'https://github.com/erclx/frameboard/blob/main/docs/index.md',
    ],
    [
      "What's New in 0.73.0",
      'https://github.com/erclx/frameboard/releases/tag/v0.73.0',
    ],
    [
      'Report a Bug…',
      'https://github.com/erclx/frameboard/issues/new?template=bug.yml',
    ],
    [
      'Request a Feature…',
      'https://github.com/erclx/frameboard/issues/new?template=feature.yml',
    ],
    ['Frameboard on GitHub', 'https://github.com/erclx/frameboard'],
  ])('%s', (label, url) => {
    const run = actions()

    named(items('help', {}, run), label).click?.({} as never, undefined, {})

    expect(run.openPage).toHaveBeenCalledWith(url)
  })
})
